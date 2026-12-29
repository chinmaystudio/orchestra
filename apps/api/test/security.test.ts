import { test } from "node:test";
import assert from "node:assert/strict";
import { createApp, createConfiguredApp, type AppDeps } from "../src/app.js";
import {
  Fault,
  cookie,
  csrf,
  digest,
  readJson,
  getCookie,
  sid,
  uuid,
  ymd,
} from "../src/common.js";
import { z } from "zod";
import { database, redisClient } from "../src/stores.js";
const origin = "https://orchestra.example",
  id = "00000000-0000-4000-8000-000000000001",
  p = "/api/v1",
  s = {
    userId: id,
    id,
    email: "example@example.test",
    displayName: "Test",
    theme: "system",
    token: "fixture",
    csrfToken: "test-csrf",
  };
function deps(override: Partial<AppDeps> = {}): AppDeps {
  return {
    origin,
    verify: async () => ({ requestId: id, clientIp: "127.0.0.1" }),
    limits: { limit: async () => {} },
    auth: {
      getSession: async () => s,
      login: async () => Response.json({ data: { signedIn: true } }),
      handle: async () => undefined,
    },
    tenant: async () => Response.json({ data: [] }),
    wake: async () => null,
    ...override,
  };
}
const req = (
  path: string,
  m = "GET",
  headers: Record<string, string> = {},
  body?: string,
) => new Request("https://api.example" + path, { method: m, headers, body });
test("verification failure never calls authentication or SQL", async () => {
  let called = false;
  const app = createApp(
    deps({
      verify: async () => {
        throw new Fault(401, "INVALID_GATEWAY", "Rejected");
      },
      tenant: async () => {
        called = true;
        return new Response();
      },
    }),
  );
  const r = await app(req(p + "/workspaces/" + id + "/tasks"));
  assert.equal(r.status, 401);
  assert.equal(called, false);
  assert.ok((await r.json()).error.requestId);
  assert.equal(r.headers.get("cache-control"), "private, no-store");
});
test("modifying tenant request demands same origin and synchronizer token", async () => {
  for (const h of [
    { origin: "https://other.example", "x-csrf-token": "test-csrf" },
    { origin },
    { origin, "x-csrf-token": "mismatch" },
  ]) {
    let calls = 0;
    const app = createApp(
      deps({
        tenant: async () => {
          calls++;
          return new Response();
        },
      }),
    );
    assert.equal(
      (
        await app(
          req(
            p + "/workspaces/" + id + "/projects",
            "POST",
            h as Record<string, string>,
          ),
        )
      ).status,
      403,
    );
    assert.equal(calls, 0);
  }
});
test("protected read rejects expired session", async () => {
  const d = deps();
  d.auth.getSession = async () => {
    throw new Fault(401, "UNAUTHENTICATED", "Please sign in.");
  };
  assert.equal(
    (await createApp(d)(req(p + "/workspaces/" + id + "/projects"))).status,
    401,
  );
});
test("mutation reaches tenant for authenticated principal only", async () => {
  let call = "";
  const app = createApp(
    deps({
      tenant: async (_, w, session, parts) => {
        call = [w, session.userId, parts.join("/")].join(":");
        return Response.json({ data: [] });
      },
    }),
  );
  const res = await app(
    req(p + "/workspaces/" + id + "/projects", "POST", {
      origin,
      "x-csrf-token": s.csrfToken,
    }),
  );
  assert.equal(res.status, 200);
  assert.equal(call, id + ":" + id + ":projects");
});
test("rate limit response preserves retry-after and redacted error", async () => {
  const app = createApp(
    deps({
      limits: {
        limit: async () => {
          throw new Fault(429, "RATE_LIMITED", "Try later.", 19);
        },
      },
    }),
  );
  const r = await app(req(p + "/workspaces/" + id + "/calendar"));
  assert.equal(r.status, 429);
  assert.equal(r.headers.get("retry-after"), "19");
  assert.equal((await r.json()).error.code, "RATE_LIMITED");
});
test("critical service failure returns 503, no secret error or stack", async () => {
  const app = createApp(
    deps({
      verify: async () => {
        throw Error("sensitive-fixture");
      },
    }),
  );
  const r = await app(req(p + "/session"));
  assert.equal(r.status, 503);
  assert.ok(!(await r.text()).includes("sensitive-fixture"));
});
test("scheduler does not accept arbitrary job selection", async () => {
  let calls = 0;
  const app = createApp(deps({ wake: async () => ++calls }));
  const r = await app(
    req("/internal/jobs/wake", "POST", {}, JSON.stringify({ job: id })),
  );
  assert.equal(r.status, 400);
  assert.equal(calls, 0);
  assert.equal((await app(req("/internal/jobs/wake", "POST"))).status, 200);
  assert.equal(calls, 1);
});
test("trusted public origin required before login initiation", async () => {
  assert.equal(
    (
      await createApp(deps())(
        req(p + "/auth/login", "POST", {
          origin: "https://spoofed.example",
        }),
      )
    ).status,
    403,
  );
});
test("rejects duplicate cookies; uses opaque host-only cookie and derived CSRF", () => {
  const r = req(p + "/session", "GET", {
    cookie: sid + "=one; " + sid + "=two",
  });
  assert.equal(getCookie(r, sid), "");
  assert.match(
    cookie(sid, "abc", 300),
    /Path=\/; Secure; HttpOnly; SameSite=Lax/,
  );
  assert.notEqual(csrf("a"), csrf("b"));
  assert.notEqual(csrf("a"), digest("a"));
});
test("reject invalid dates and additional write fields", async () => {
  assert.equal(ymd.safeParse("2026-02-30").success, false);
  await assert.rejects(
    readJson(
      req("/", "POST", { "content-type": "text/plain" }, "{}"),
      z.object({}).strict(),
    ),
    (e: Fault) => e.status === 415,
  );
  await assert.rejects(
    readJson(
      req(
        "/",
        "POST",
        { "content-type": "application/json" },
        '{"role":"owner"}',
      ),
      z.object({}).strict(),
    ),
    (e: Fault) => e.status === 400,
  );
});
test("test identity injection cannot be configured for remote/hosted environment", () => {
  const override = {
    signIn: async () => ({ issuer: "", subject: "", email: "", name: "" }),
  };
  for (const env of [
    { NODE_ENV: "production", PUBLIC_ORIGIN: origin },
    { NODE_ENV: "test", PUBLIC_ORIGIN: origin },
    {
      NODE_ENV: "test",
      VERCEL_ENV: "preview",
      PUBLIC_ORIGIN: "https://localhost",
    },
  ])
    assert.throws(() => createConfiguredApp(env, override), Fault);
});
test("hosted runtimes require the designated TLS Supabase transaction pool and split roles", async () => {
  const ref = "a".repeat(20),
    env = { NODE_ENV: "production", ORCHESTRA_SUPABASE_PROJECT_REF: ref };
  const base =
    "postgres://orchestra_web." +
    ref +
    ":synthetic@aws-0-region.pooler.supabase.com:6543/postgres?sslmode=verify-full";
  for (const unsafe of [
    base.replace(ref, "b".repeat(20)),
    base.replace("6543", "5432"),
    base.replace("verify-full", "no-verify"),
    base.replace("orchestra_web", "postgres"),
    base.replace(".pooler.supabase.com", ".other.example"),
    base.replace(":synthetic@", "@"),
  ])
    assert.throws(() => database(unsafe, env), Fault);
  const pg = database(base, env);
  await pg.end(); // construction check only: no hosted network call.
});
test("plaintext Redis cannot be configured for production or arbitrary host", () => {
  assert.throws(
    () =>
      redisClient({
        NODE_ENV: "production",
        REDIS_URL: "redis://localhost:6379",
      }),
    Fault,
  );
  assert.throws(
    () =>
      redisClient({
        NODE_ENV: "development",
        REDIS_URL: "redis://remote.test:6379",
      }),
    Fault,
  );
});

test("email login validates shape and throttles both IP and normalized account before the provider", async () => {
  const keys: string[] = [];
  const d = deps({ limits: { limit: async (k, principal) => { keys.push(k + ":" + principal); } } });
  let calls = 0;
  d.auth.login = async (_, credentials) => {
    calls++;
    assert.deepEqual(credentials, { email: "example@example.test", password: "fixture-password" });
    return Response.json({ data: { signedIn: true } });
  };
  const app = createApp(d), headers = { origin, "content-type": "application/json" };
  for (const credentials of [{ email: "bad", password: "fixture-password" }, { email: s.email, password: "" },
    { email: s.email, password: "a".repeat(1025) }, { email: s.email, password: "\u00e9".repeat(600) },
    { email: s.email, password: "fixture-password", role: "owner" }])
    assert.equal((await app(req(p + "/auth/login", "POST", headers, JSON.stringify(credentials)))).status, 400);
  assert.equal(calls, 0);
  keys.length = 0;
  const r = await app(req(p + "/auth/login", "POST", headers, JSON.stringify({ email: " Example@Example.Test ", password: "fixture-password" })));
  assert.equal(r.status, 200);
  assert.deepEqual(keys, ["login:ip:127.0.0.1", "login_account:example@example.test"]);
  assert.equal(calls, 1);
  assert.equal(r.headers.get("cache-control"), "private, no-store");
  d.limits.limit = async (route) => {
    if (route === "login_account") throw new Fault(429, "RATE_LIMITED", "Try later.");
  };
  assert.equal((await app(req(p + "/auth/login", "POST", headers, JSON.stringify({ email: s.email, password: "fixture-password" })))).status, 429);
  assert.equal(calls, 1);
});
