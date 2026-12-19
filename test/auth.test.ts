/** Runs the real auth configuration against an in-memory store. */
import assert from "node:assert/strict";
import { test } from "node:test";

process.env.CLIENT_URL = "http://localhost:3000";
process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/unused";
process.env.BETTER_AUTH_SECRET = "k3P9x-test-only-secret-7Qm2Zr8Lw4Nv6Bt1Yh5";

const { betterAuth } = await import("better-auth");
const { memoryAdapter } = await import("better-auth/adapters/memory");
const { createLocalJWKSet, jwtVerify } = await import("jose");
const { auth: real } = await import("../src/auth.js");

const tables: Record<string, any[]> = { user: [], session: [], account: [], verification: [], jwks: [] };
const auth = betterAuth({ ...real.options, database: memoryAdapter(tables), databaseHooks: {} });
const signUp = (body: Record<string, unknown>) =>
  auth.api.signUpEmail({ body: body as never, returnHeaders: true });

test("new accounts are customers", async () => {
  await signUp({ name: "Test Person", email: "a@example.com", password: "Passw0rdOk" });
  assert.equal(tables.user[0].role, "customer");
  assert.equal(tables.user[0].active, true);
});

test("nobody can register themselves as admin or manager", async () => {
  await signUp({ name: "Sneaky", email: "b@example.com", password: "Passw0rdOk", role: "admin" }).catch(() => undefined);
  assert.equal(tables.user.filter((u) => u.role !== "customer").length, 0);
});

test("weak passwords and duplicate emails are refused", async () => {
  await assert.rejects(signUp({ name: "Weak", email: "c@example.com", password: "password" }), /uppercase/);
  await assert.rejects(signUp({ name: "Again", email: "a@example.com", password: "Passw0rdOk" }));
});

test("a session yields a JWT the API can verify", async () => {
  const { headers } = await signUp({ name: "Token User", email: "d@example.com", password: "Passw0rdOk" });
  const cookie = headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  const { token } = await auth.api.getToken({ headers: new Headers({ cookie }) });
  const { payload } = await jwtVerify(token, createLocalJWKSet((await auth.api.getJwks()) as never), {
    issuer: "http://localhost:3000", audience: "http://localhost:3000",
  });
  assert.equal(payload.email, "d@example.com");
  assert.equal(payload.role, "customer");
});
