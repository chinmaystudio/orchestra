import { test } from "node:test";
import assert from "node:assert/strict";
import { supabasePasswordProvider } from "../src/auth.js";
import { Fault } from "../src/common.js";

const ref = "a".repeat(20),
  key = "sb_publishable_" + "A".repeat(30),
  email = "qa@example.invalid",
  password = "synthetic-only-fixture",
  id = "00000000-0000-4000-8000-000000000001",
  issuer = "https://" + ref + ".supabase.co/auth/v1";
const env = { ORCHESTRA_SUPABASE_PROJECT_REF: ref, SUPABASE_AUTH_PUBLISHABLE_KEY: key };
const token = "header.payload.signature"; // fixture, not an actual JWT
const profile = {
  id,
  email,
  aud: "authenticated",
  role: "authenticated",
  email_confirmed_at: "2026-01-01T00:00:00Z",
  user_metadata: { display_name: "QA Tester" },
};
const response = () => Response.json({ access_token: token, token_type: "bearer", refresh_token: "discarded" });
function mock(profileResponse: unknown, tokenResponse: unknown = { access_token: token, token_type: "bearer" }) {
  let calls = 0;
  const provider = supabasePasswordProvider(env, (async () => Response.json(++calls === 1 ? tokenResponse : profileResponse)) as typeof fetch);
  return provider;
}
const status = (n: number) => (e: unknown) => e instanceof Fault && e.status === n;

test("password grant sends credentials only to exact project and authenticates token with /user", async () => {
  let calls = 0;
  const provider = supabasePasswordProvider(env, (async (input, init) => {
    calls++;
    assert.equal(init?.redirect, "error");
    assert.ok(init?.signal);
    assert.equal(init?.cache, "no-store");
    const h = new Headers(init?.headers);
    assert.equal(h.get("apikey"), key);
    if (calls === 1) {
      assert.equal(input, issuer + "/token?grant_type=password");
      assert.equal(init?.method, "POST");
      assert.deepEqual(JSON.parse(String(init?.body)), { email, password });
      assert.equal(h.get("authorization"), null);
      return response();
    }
    assert.equal(input, issuer + "/user");
    assert.equal(init?.method, "GET");
    assert.equal(h.get("authorization"), "Bearer " + token);
    assert.equal(init?.body, undefined);
    return Response.json(profile);
  }) as typeof fetch);
  assert.deepEqual(await provider.signIn(email, password), { issuer, subject: id, email, name: "QA Tester" });
  assert.equal(calls, 2);
});

test("missing, secret, legacy JWT or unsafe project configuration fails without calls", () => {
  for (const x of [
    {},
    { ...env, ORCHESTRA_SUPABASE_PROJECT_REF: "https://other.example" },
    { ...env, SUPABASE_AUTH_PUBLISHABLE_KEY: "sb_secret_" + "A".repeat(30) },
    { ...env, SUPABASE_AUTH_PUBLISHABLE_KEY: "header.payload.signature" },
  ]) assert.throws(() => supabasePasswordProvider(x), status(503));
});

test("wrong, unverified, malformed, mismatched, anonymous and banned identities rejected", async () => {
  for (const user of [
    { ...profile, email: "wrong@example.invalid" }, { ...profile, email_confirmed_at: null },
    { ...profile, email_confirmed_at: "invalid" }, { ...profile, email_confirmed_at: "2999-01-01T00:00:00Z" },
    { ...profile, id: "invalid" }, { ...profile, aud: "anon" }, { ...profile, role: "service_role" },
    { ...profile, is_anonymous: true }, { ...profile, deleted_at: "2025-01-01T00:00:00Z" },
    { ...profile, banned_until: "2999-01-01T00:00:00Z" }, null,
  ]) await assert.rejects(mock(user).signIn(email, password), status(401));
  for (const tokenResponse of [
    { access_token: "malformed", token_type: "bearer" },
    { access_token: token, token_type: "other" },
    { access_token: null, token_type: "bearer" },
  ]) await assert.rejects(mock(profile, tokenResponse).signIn(email, password), status(401));
});

test("provider failures are generic; unavailable upstream or redirect cannot expose errors", async () => {
  for (const [code, expected] of [[400,401],[401,401],[403,401],[429,429],[500,503],[302,503]]) {
    const provider = supabasePasswordProvider(env, (async () => Response.json({ message: password }, { status: code! })) as typeof fetch);
    await assert.rejects(provider.signIn(email,password),(e: unknown) => e instanceof Fault && e.status === expected && !e.message.includes(password));
  }
  const provider = supabasePasswordProvider(env, (async () => { throw Error(password); }) as typeof fetch);
  await assert.rejects(provider.signIn(email,password),(e: unknown) => e instanceof Fault && e.status === 503 && !e.message.includes(password));
});
