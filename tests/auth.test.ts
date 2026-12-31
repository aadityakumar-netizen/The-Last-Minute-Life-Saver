import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { database, databaseConfig, databaseFailureReason, closeDatabase, hashPassword, verifyPassword } from "../backend/auth.js";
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
test("database diagnostics categorize failures without echoing secrets", () => {
  const reason = (env: NodeJS.ProcessEnv) => {
    try { databaseConfig(env); assert.fail("expected rejection"); }
    catch (error) { return databaseFailureReason(error); }
  };
  const env = { VERCEL_ENV: "production", MONGODB_DB: "vibe2ship" };
  assert.equal(reason(env), "MISSING_URI");
  assert.equal(reason({ ...env, MONGODB_URI: "not a uri" }), "INVALID_URI");
  assert.equal(reason({ ...env, MONGODB_URI: "mongodb://localhost/wrong" }), "URI_DATABASE_MISMATCH");
  assert.equal(reason({ ...env, MONGODB_DB: "vibe2ship_preview", MONGODB_URI: "mongodb://localhost/vibe2ship_preview" }), "DATABASE_NAME_MISMATCH");
  assert.equal(databaseFailureReason({ code: 18, message: "secret" }), "AUTHENTICATION_FAILED");
  assert.equal(databaseFailureReason({ code: 13, message: "secret" }), "DATABASE_PERMISSION_DENIED");
  assert.equal(databaseFailureReason({ name: "MongoServerSelectionError", message: "secret" }), "NETWORK_OR_SERVER_UNAVAILABLE");
  assert.equal(databaseFailureReason(new Error("mongodb://fake:fake@host/db")), "DATABASE_OPERATION_FAILED");
  assert.equal(databaseConfig({ ...env, MONGODB_URI: "mongodb+srv://fake:fake@cluster.example.net/vibe2ship?authSource=admin" }).name, "vibe2ship");
});
test("standard replica-set URIs preserve environment isolation", () => {
  const env = { VERCEL_ENV: "production", MONGODB_DB: "vibe2ship" };
  const hosts = "mongodb://fake:fake@node1.example.net:27017,node2.example.net:27017,node3.example.net:27017/";
  const options = "?tls=true&replicaSet=example&authSource=admin&retryWrites=true&w=majority";
  assert.equal(databaseConfig({ ...env, MONGODB_URI: hosts + "vibe2ship" + options }).name, "vibe2ship");
  assert.throws(() => databaseConfig({ ...env, MONGODB_URI: hosts + "vibe2ship_preview" + options }));
  assert.throws(() => databaseConfig({ ...env, MONGODB_URI: hosts + options }));
  assert.throws(() => databaseConfig({ ...env, MONGODB_URI: hosts + "vibe2ship_preview" + options + "&dbName=vibe2ship" }));
  assert.throws(() => databaseConfig({ ...env, VERCEL_ENV: "preview", MONGODB_DB: "vibe2ship_preview", MONGODB_URI: hosts + "vibe2ship" + options }));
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
  await Promise.all(["users","sessions","rateLimits","workspace"].map(name => db.collection(name).deleteMany({})));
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
  await t.test("Planning API validates inputs and all offline features", async () => {
    const task={id:"long",title:"Practice DSA",dueDate:"2027-01-02T17:00",importance:"high",estimatedTime:135};
    assert.equal((await api("/api/gemini/prioritize",{tasks:[null]})).status,400);
    assert.equal((await api("/api/gemini/auto-schedule",{tasks:[task],startHour:20,endHour:8})).status,400);
    const schedule=await (await api("/api/gemini/auto-schedule",{tasks:[task],startHour:8,endHour:12})).json();
    assert.equal(schedule.isFallback,true);
    assert.equal(schedule.timeBlocks.filter(b=>b.taskId==="long").reduce((n,b)=>n+b.duration,0),135);
    assert.equal((await api("/api/gemini/study-blueprint",{studySubject:"DSA",availableHours:999999})).status,400);
    const single=await (await api("/api/gemini/study-blueprint",{studySubject:"DSA",availableHours:1,planType:"single"})).json();
    assert.equal(single.planType,"single");
    assert.equal(single.sessions.reduce((n,b)=>n+b.duration,0),60);
    const multi=await (await api("/api/gemini/study-blueprint",{studySubject:"DSA in 10 days",planType:"multi",targetDays:2})).json();
    assert.equal(multi.multiDayPlan.length,2);
    const chat=await (await api("/api/gemini/chat",{message:"Add task study arrays for 30 minutes"})).json();
    assert.equal(chat.action,"add_task");
    assert.equal(chat.taskData.estimatedTime,30);
    assert.equal((await api("/api/gemini/chat",{message:123})).status,400);
  });
  await t.test("Rescue Mode rewrite returns a usable bounded plan and protects the AI endpoint", async () => {
    const task = { id: "rescue", title: "Finish homework", estimatedTime: 4, dueDate: new Date().toISOString(), category: "assignment" };
    assert.equal((await api("/api/gemini/rescue-plan", {task}, "")).status, 401);
    assert.equal((await api("/api/gemini/rescue-plan", {task}, cookie, "https://evil.example")).status, 403);
    assert.equal((await api("/api/gemini/rescue-plan", {task: {...task, estimatedTime: 0}})).status, 400);
    const res = await api("/api/index?route=/api/gemini/rescue-plan", {task});
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("cache-control"), "no-store");
    const plan = await res.json();
    assert.equal(plan.source, "local");
    assert.ok(plan.steps.length > 0);
    assert.equal(plan.steps.reduce((sum: number, step: {duration: number}) => sum + step.duration, 0), 4);
    const guest = await api("/api/auth/guest", {}, "");
    const guestCookie = guest.headers.get("set-cookie")!.split(";")[0];
    assert.equal((await api("/api/gemini/rescue-plan", {task}, guestCookie)).status, 200);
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
  await t.test("workspace authentication, origin and payload validation", async () => {
    const accountId = (await (await api("/api/auth/me")).json()).user.id;
    const payload = { accountId, section: "tasks", items: [], expectedRevision: 0 };
    assert.equal((await api("/api/auth/workspace", undefined, "")).status, 401);
    assert.equal((await api("/api/auth/workspace", payload, "")).status, 401);
    assert.equal((await api("/api/auth/workspace", payload, cookie, "https://evil.example")).status, 403);
    assert.equal((await api("/api/auth/workspace", { ...payload, accountId: "another-account" })).status, 403);
    assert.equal((await api("/api/auth/workspace", { ...payload, section: "users" })).status, 400);
    assert.equal((await api("/api/auth/workspace", { ...payload, expectedRevision: -1 })).status, 400);
    assert.equal((await api("/api/auth/workspace", { ...payload, items: [{ title: "invalid" }] })).status, 400);
    const guest = await api("/api/auth/guest", {}, "");
    const guestCookie = guest.headers.get("set-cookie")!.split(";")[0];
    assert.equal((await api("/api/auth/workspace", undefined, guestCookie)).status, 403);
    assert.equal((await api("/api/auth/workspace", payload, guestCookie)).status, 403);
  });
  await t.test("sync across authenticated sessions, conflicts, deletion and user isolation", async () => {
    const accountId = (await (await api("/api/auth/me")).json()).user.id;
    const task = { id: "planner-task", title: "Prepare exam", dueDate: "2027-01-01T10:00", importance: "high", estimatedTime: 45, completed: false, notes: "", category: "assignment" };
    const payload = { accountId, section: "tasks", items: [task], expectedRevision: 0 };
    assert.deepEqual((await (await api("/api/auth/workspace")).json()).sections, {});
    const save = await api("/api/index?route=/api/auth/workspace", payload);
    assert.equal(save.status, 200);
    assert.equal((await save.json()).revision, 1);
    const fresh = await api("/api/auth/login", credentials, "");
    const secondCookie = fresh.headers.get("set-cookie")!.split(";")[0];
    const read = await api("/api/auth/workspace", undefined, secondCookie);
    assert.equal(read.status, 200);
    assert.equal(read.headers.get("cache-control"), "no-store");
    assert.deepEqual((await read.json()).sections.tasks, { revision: 1, items: [task] });
    const changed = { ...task, completed: true };
    const race = await Promise.all([
      api("/api/auth/workspace", { ...payload, expectedRevision: 1, items: [changed] }),
      api("/api/auth/workspace", { ...payload, expectedRevision: 1, items: [] }, secondCookie),
    ]);
    assert.deepEqual(race.map(r => r.status).sort(), [200,409]);
    const conflict = await race.find(r => r.status === 409)!.json();
    assert.equal(conflict.current.revision, 2);
    const remove = await api("/api/auth/workspace", { ...payload, expectedRevision: 2, items: [] }, secondCookie);
    assert.equal(remove.status, 200);
    assert.deepEqual((await (await api("/api/auth/workspace")).json()).sections.tasks, { revision: 3, items: [] });
    const habits = [{ id: "habit", title: "Study", frequency: "daily", completedDates: ["2027-01-01"], streak: 1, category: "study" }];
    const blocks = [{ time: "09:00", duration: 45, taskId: "rest", activityName: "Break", type: "rest" }];
    const reminders = [{ id: "rem-1", title: "Reminder", message: "Study later", type: "nudge", timestamp: "Just now", isRead: false }];
    for (const [section, items] of [["habits",habits],["timeBlocks",blocks],["reminders",reminders]]) {
      assert.equal((await api("/api/auth/workspace", { accountId, section, items, expectedRevision: 0 })).status, 200);
    }
    const synced = (await (await api("/api/auth/workspace", undefined, secondCookie)).json()).sections;
    assert.deepEqual(synced.habits.items, habits);
    assert.deepEqual(synced.timeBlocks.items, blocks);
    assert.deepEqual(synced.reminders.items, reminders);
    // Independent user cannot read or modify another account's planner.
    const other = await api("/api/auth/register", { name: "Other", email: "other@example.test", password: "different-strong-password" }, "");
    const otherCookie = other.headers.get("set-cookie")!.split(";")[0];
    assert.deepEqual((await (await api("/api/auth/workspace", undefined, otherCookie)).json()).sections, {});
    assert.equal((await api("/api/auth/workspace", { ...payload, expectedRevision: 3 }, otherCookie)).status, 403);
    assert.deepEqual((await (await api("/api/auth/workspace")).json()).sections.tasks, { revision: 3, items: [] });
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
