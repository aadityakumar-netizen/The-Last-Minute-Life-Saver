import { Router, type Request, type Response, type NextFunction } from "express";
import { MongoClient, ObjectId, type Db } from "mongodb";
import { randomBytes, scrypt, timingSafeEqual, createHash } from "node:crypto";
import { promisify } from "node:util";
import { readWorkspace, writeWorkspace } from "./workspace.js";

const derive = promisify(scrypt);
const DAY = 86400000;
const COOKIE = "vibe_session";
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const task = (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) => { void fn(req, res, next).catch(next); };

type DatabaseConfigReason = "MISSING_URI" | "MISSING_DATABASE_NAME" | "DATABASE_NAME_MISMATCH" | "INVALID_URI" | "URI_DATABASE_MISMATCH";
class DatabaseConfigError extends Error {
  constructor(public readonly reason: DatabaseConfigReason) { super("Database configuration rejected"); }
}

export function databaseConfig(env = process.env) {
  const required = env.VERCEL_ENV === "production" ? "vibe2ship" :
    env.VERCEL_ENV === "preview" ? "vibe2ship_preview" : env.NODE_ENV === "test" ? "vibe2ship_test" : "vibe2ship_dev";
  if (!env.MONGODB_URI) throw new DatabaseConfigError("MISSING_URI");
  if (!env.MONGODB_DB) throw new DatabaseConfigError("MISSING_DATABASE_NAME");
  if (env.MONGODB_DB !== required) throw new DatabaseConfigError("DATABASE_NAME_MISMATCH");
  // MongoDB's parser supports both SRV and standard replica-set URIs. Generic
  // URL parsers reject the comma-separated host:port list in the latter.
  let uriDatabase: string | undefined;
  try {
    uriDatabase = new MongoClient(env.MONGODB_URI).options.dbName;
  } catch { throw new DatabaseConfigError("INVALID_URI"); }
  if (uriDatabase !== required) throw new DatabaseConfigError("URI_DATABASE_MISMATCH");
  return { uri: env.MONGODB_URI, name: required };
}

// Never log error.message, the URI, or raw error objects: these can contain credentials.
export function databaseFailureReason(error: unknown): string {
  if (error instanceof DatabaseConfigError) return error.reason;
  const e = error as { name?: unknown; code?: unknown } | null;
  if (e?.name === "MongoParseError" || e?.name === "MongoInvalidArgumentError") return "INVALID_URI";
  if (e?.code === 18) return "AUTHENTICATION_FAILED";
  if (e?.code === 13) return "DATABASE_PERMISSION_DENIED";
  if (e?.code === 8000) return "ATLAS_REJECTED_CONNECTION";
  if (e?.code === 11000 || e?.code === 85 || e?.code === 86) return "INDEX_CONFLICT";
  if (e?.code === "ENOTFOUND" || e?.code === "ENODATA" || e?.code === "EAI_AGAIN") return "DNS_LOOKUP_FAILED";
  if (e?.name === "MongoServerSelectionError" || e?.name === "MongoNetworkError" || e?.name === "MongoNetworkTimeoutError") return "NETWORK_OR_SERVER_UNAVAILABLE";
  return "DATABASE_OPERATION_FAILED";
}

function logDatabaseFailure(stage: "config" | "connect" | "indexes" | "ping", error: unknown) {
  const raw = process.env.VERCEL_ENV;
  const environment = raw === "production" || raw === "preview" || raw === "development" ? raw : "unavailable";
  console.warn("DATABASE_HEALTH_FAILURE", { stage, reason: databaseFailureReason(error), environment });
}

let pending: Promise<Db> | undefined;
let client: MongoClient | undefined;
export async function database() {
  if (!pending) {
    let stage: "config" | "connect" | "indexes" = "config";
    pending = (async () => {
      const { uri, name } = databaseConfig();
      stage = "connect";
      client = new MongoClient(uri, { maxPoolSize: 5, serverSelectionTimeoutMS: 5000 });
      await client.connect();
      const db = client.db(name);
      stage = "indexes";
      await Promise.all([
        db.collection("users").createIndex({ email: 1 }, { unique: true }),
        db.collection("sessions").createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
        db.collection("rateLimits").createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
      ]);
      return db;
    })().catch(async (error) => {
      logDatabaseFailure(stage, error);
      await client?.close().catch(() => {});
      pending = undefined;
      throw new Error("Database unavailable");
    });
  }
  return pending;
}
export async function closeDatabase() { await client?.close(); pending = undefined; }
export async function checkDatabase() {
  let db: Db;
  try { db = await database(); } catch { return false; } // connection failure was already safely logged
  try { await db.command({ ping: 1 }); return true; } catch (error) { logDatabaseFailure("ping", error); return false; }
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  const key = await derive(password, salt, 64) as Buffer;
  return `${salt}:${key.toString("hex")}`;
}
export async function verifyPassword(password: string, stored: string) {
  const [salt, encoded] = stored.split(":");
  if (!salt || !/^[0-9a-f]{128}$/.test(encoded || "")) return false;
  const key = await derive(password, salt, 64) as Buffer;
  return timingSafeEqual(key, Buffer.from(encoded, "hex"));
}

const cookieOptions = () => ({ httpOnly: true, secure: Boolean(process.env.VERCEL) || process.env.NODE_ENV === "production", sameSite: "lax" as const, path: "/" });
function token(req: Request) {
  const match = (req.headers.cookie || "").match(/(?:^|;\s*)vibe_session=([a-f0-9]{64})(?:;|$)/);
  return match?.[1];
}
function publicUser(user: any) {
  return { id: user._id.toString(), email: user.email, name: user.name, createdAt: user.createdAt, guest: false };
}
async function sessionUser(req: Request, db: Db) {
  const value = token(req);
  if (!value) return null;
  const session = await db.collection("sessions").findOne({ _id: hash(value) as any, expiresAt: { $gt: new Date() } });
  if (!session) return null;
  if (session.guest) return { id: session.guest, email: "guest@local.invalid", name: "Guest", createdAt: session.createdAt, guest: true };
  const user = await db.collection("users").findOne({ _id: session.userId });
  return user ? publicUser(user) : null;
}
async function establish(req: Request, res: Response, db: Db, user: any) {
  const old = token(req);
  if (old) await db.collection("sessions").deleteOne({ _id: hash(old) as any });
  const value = randomBytes(32).toString("hex");
  const maxAge = user.guest ? DAY : 7 * DAY;
  await db.collection("sessions").insertOne({
    _id: hash(value) as any, userId: user.guest ? null : new ObjectId(user.id), guest: user.guest ? user.id : null,
    createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + maxAge),
  });
  res.cookie(COOKIE, value, { ...cookieOptions(), maxAge });
  res.json({ user });
}
function sameOrigin(req: Request) {
  const origin = req.get("origin");
  if (!origin) return false;
  const host = req.get("host");
  try {
    const parsed = new URL(origin);
    return parsed.host === host && (parsed.protocol === "https:" || (!process.env.VERCEL && parsed.protocol === "http:"));
  } catch { return false; }
}
function ipAddress(req: Request) {
  return (process.env.VERCEL ? req.get("x-vercel-forwarded-for")?.split(",")[0]?.trim() : req.socket.remoteAddress) || "unknown";
}
// Shared across serverless instances, with automatically expiring windows.
async function quota(db: Db, key: string, max: number, ms: number) {
  const window = Math.floor(Date.now() / ms);
  const id = hash(`${key}:${window}`);
  const count = await db.collection("rateLimits").findOneAndUpdate(
    { _id: id as any }, { $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date((window + 1) * ms + ms) } },
    { upsert: true, returnDocument: "after" }
  );
  return (count?.count ?? Infinity) <= max;
}
export const authRouter = Router();
authRouter.use(task(async (req, res, next) => {
  if (req.method !== "GET" && !sameOrigin(req)) return res.status(403).json({ error: "Request origin is not allowed." });
  try { res.locals.db = await database(); } catch { return res.status(503).json({ error: "Account service is not configured or temporarily unavailable." }); }
  next();
}));
authRouter.get("/me", task(async (req, res) => {
  const user = await sessionUser(req, res.locals.db);
  if (!user) return res.status(401).json({ error: "Sign in to continue." });
  res.json({ user });
}));
// Only registered accounts sync cloud data; identity comes from the opaque session.
authRouter.get("/workspace", task(async (req, res) => {
  const db: Db = res.locals.db;
  const user = await sessionUser(req, db);
  if (!user) return res.status(401).json({ error: "Sign in to continue." });
  if (user.guest) return res.status(403).json({ error: "Guest workspaces stay on this device." });
  if (!await quota(db, "workspace-read:" + user.id, 120, 15 * 60000)) return res.status(429).json({ error: "Workspace request limit reached." });
  res.json({ accountId: user.id, sections: await readWorkspace(db, user.id) });
}));
authRouter.post("/workspace", task(async (req, res) => {
  const db: Db = res.locals.db;
  const user = await sessionUser(req, db);
  if (!user) return res.status(401).json({ error: "Sign in to continue." });
  if (user.guest) return res.status(403).json({ error: "Guest workspaces stay on this device." });
  if (!await quota(db, "workspace-write:" + user.id, 240, 15 * 60000)) return res.status(429).json({ error: "Workspace request limit reached." });
  const { status, data } = await writeWorkspace(db, user.id, req.body);
  res.status(status).json(data);
}));
authRouter.post("/logout", task(async (req, res) => {
  const value = token(req);
  if (value) await res.locals.db.collection("sessions").deleteOne({ _id: hash(value) });
  res.clearCookie(COOKIE, cookieOptions()); res.json({ ok: true });
}));
authRouter.post("/guest", task(async (req, res) => {
  const db: Db = res.locals.db;
  if (!await quota(db, "guest:" + ipAddress(req), 12, 15 * 60000)) return res.status(429).json({ error: "Too many attempts. Try again later." });
  await establish(req, res, db, { id: randomBytes(16).toString("hex"), email: "guest@local.invalid", name: "Guest", createdAt: new Date().toISOString(), guest: true });
}));
authRouter.post(["/register", "/login"], task(async (req, res) => {
  const db: Db = res.locals.db;
  const { email: rawEmail, password, name: rawName } = req.body || {};
  const email = typeof rawEmail === "string" ? rawEmail.trim().toLowerCase() : "";
  const name = typeof rawName === "string" ? rawName.trim() : "";
  const register = req.path === "/register";
  if (!await quota(db, "auth-ip:" + ipAddress(req), 25, 15 * 60000)) return res.status(429).json({ error: "Too many attempts. Try again later." });
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || typeof password !== "string" || password.length > 128 || password.length < (register ? 10 : 1) || (register && (!name || name.length > 80))) return res.status(400).json({ error: "Enter a valid email, name and password (at least 10 characters to register)." });
  if (!await quota(db, "auth-email:" + email, 10, 15 * 60000)) return res.status(429).json({ error: "Too many attempts. Try again later." });
  if (register) {
    const user = { _id: new ObjectId(), name, email, passwordHash: await hashPassword(password), createdAt: new Date().toISOString() };
    try { await db.collection("users").insertOne(user); }
    catch (err: any) { if (err?.code === 11000) return res.status(409).json({ error: "Account already exists. Please sign in." }); throw err; }
    return establish(req, res, db, publicUser(user));
  }
  const user = await db.collection("users").findOne({ email });
  // Run the same expensive operation even when the account is missing.
  const valid = await verifyPassword(password, user?.passwordHash ?? "00000000000000000000000000000000:" + "0".repeat(128));
  if (!user || !valid) return res.status(401).json({ error: "Invalid email or password." });
  await establish(req, res, db, publicUser(user));
}));
export const requireAiSession = task(async (req, res, next) => {
  if (!sameOrigin(req)) return res.status(403).json({ error: "Request origin is not allowed." });
  let db: Db;
  try { db = await database(); } catch { return res.status(503).json({ error: "Account service unavailable." }); }
  const user = await sessionUser(req, db);
  if (!user) return res.status(401).json({ error: "Sign in or start guest mode to continue." });
  if (!await quota(db, "ai:" + user.id, user.guest ? 12 : 40, 15 * 60000)) return res.status(429).json({ error: "AI request limit reached. Try again later." });
  next();
});
