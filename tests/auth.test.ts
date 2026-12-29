import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { database, databaseConfig, closeDatabase, hashPassword, verifyPassword } from "../backend/auth.js";
import handler from "../api/index.js";
const uri = process.env.TEST_MONGODB_URI;
let origin = "";
let server: ReturnType<typeof createServer>;
let cookie = "";
const credentials = { name: "Example", email: "example@example.test", password: "strong-test-password" };
const api = (path: string, body?: any, sid = cookie, requestOrigin = origin) =>
  fetch(origin + path, {
    headers: { ...(sid ? { Cookie: sid } : {}), ...(body !== undefined ? { "Content-Type": "application/json", Origin: requestOrigin } : {}) },
    ...(body !== undefined ? { method: "POST", body: JSON.stringify(body) } : {}),
  });

test("environment isolation fails closed", () => {
  assert.throws(() => databaseConfig({ VERCEL_ENV: "preview", MONGODB_DB: "vibe2ship", MONGODB_URI: "mongodb://localhost/vibe2ship" }));
  assert.throws(() => databaseConfig({ VERCEL_ENV: "preview", MONGODB_DB: "vibe2ship_preview", MONGODB_URI: "mongodb://localhost/vibe2ship" }));
  assert.throws(() => databaseConfig({ VERCEL_ENV: "preview" }));
  assert.equal(databaseConfig({ VERCEL_ENV: "preview", MONGODB_DB: "vibe2ship_preview", MONGODB_URI: "mongodb://localhost/vibe2ship_preview" }).name, "vibe2ship_preview");
});
test("salted passwords and timing-safe verification", async () => {
  const a = await hashPassword(credentials.password), b = await hashPassword(credentials.password);
  assert.notEqual(a, b);
  assert.equal(await verifyPassword(credentials.password, a), true);
  assert.equal(await verifyPassword("wrong", a), false);
});
test("database integration and API gateway", { skip: !uri }, async (t) => {
  // A destructive test must only ever point at an explicit local test DB.
  assert.match(uri!, /^mongodb:\/\/(127\.0\.0\.1|localhost):\d+\/vibe2ship_test$/);
  process.env.NODE_ENV = "test";
  delete process.env.VERCEL;
  delete process.env.VERCEL_ENV;
  process.env.MONGODB_URI = uri;
  process.env.MONGODB_DB = "vibe2ship_test";
  delete process.env.GEMINI_API_KEY;
  const db = await database();
  await Promise.all(["users","sessions","rateLimits"].map(name => db.collection(name).deleteMany({})));
  server = createServer(handler);
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  origin = "http://127.0.0.1:" + (server.address() as any).port;
  await t.test("Vercel rewritten health and API allowlist", async () => {
    const res = await api("/api/index?route=/api/health");
    assert.equal(res.status, 200);
    assert.equal((await res.json()).databaseReady, true);
    assert.equal((await api("/api/index?route=/unknown")).status, 404);
    assert.equal((await api("/api/auth/me")).status, 401);
  });
  await t.test("reject missing or forged origin", async () => {
    assert.equal((await api("/api/auth/register", credentials, "", "https://evil.example")).status, 403);
  });
  await t.test("register and persist hashed credentials, never return hash", async () => {
    const res = await api("/api/auth/register", credentials);
    assert.equal(res.status, 200);
    const session = res.headers.get("set-cookie")!;
    assert.match(session, /HttpOnly/i);
    assert.match(session, /SameSite=Lax/i);
    cookie = session.split(";")[0];
    const { user } = await res.json();
    assert.equal(user.email, credentials.email);
    assert.equal(user.passwordHash, undefined);
    const record = await db.collection("users").findOne({ email: credentials.email });
    assert.ok(record?.passwordHash);
    assert.equal(record?.password, undefined);
    assert.notEqual(record?.passwordHash, credentials.password);
    assert.equal((await api("/api/auth/me")).status, 200);
    assert.equal((await api("/api/auth/register", credentials)).status, 409);
  });
  await t.test("AI routes require an authenticated or guest session", async () => {
    assert.equal((await api("/api/gemini/prioritize", { tasks: [] }, "")).status, 401);
    const res = await api("/api/gemini/prioritize", { tasks: [{ id: "1", title: "Test", dueDate: new Date().toISOString(), importance: "high", estimatedTime: 30, completed: false }] });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("cache-control"), "no-store");
  });
  await t.test("logout revokes session, wrong password fails, correct login rotates cookie", async () => {
    const old = cookie;
    assert.equal((await api("/api/auth/logout", {})).status, 200);
    assert.equal((await api("/api/auth/me", undefined, old)).status, 401);
    assert.equal((await api("/api/auth/login", { ...credentials, password: "incorrect" }, "")).status, 401);
    const login = await api("/api/auth/login", credentials, "");
    assert.equal(login.status, 200);
    cookie = login.headers.get("set-cookie")!.split(";")[0];
    assert.notEqual(cookie, old);
    assert.equal((await api("/api/auth/me")).status, 200);
  });
  await t.test("guests are isolated, not registered accounts", async () => {
    const a = await api("/api/auth/guest", {}, "");
    const b = await api("/api/auth/guest", {}, "");
    assert.equal(a.status, 200); assert.equal(b.status, 200);
    const first = (await a.json()).user, second = (await b.json()).user;
    assert.equal(first.guest, true); assert.notEqual(first.id, second.id);
    assert.equal(await db.collection("users").countDocuments(), 1);
  });
  await t.test("OAuth redirect includes same-origin target and state, never wildcard", async () => {
    const res = await api("/api/index?route=/auth/callback");
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.match(html, /window\.location\.origin/);
    assert.match(html, /params\.get\('state'\)/);
    assert.doesNotMatch(html, /postMessage\([^\n]+, '\*'/);
  });
});
after(async () => {
  if (server) await new Promise<void>(resolve => server.close(() => resolve()));
  await closeDatabase();
});
