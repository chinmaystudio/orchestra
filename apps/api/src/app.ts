import { randomUUID } from "node:crypto";
import {
  GatewayError,
  verifyGatewayRequest,
  type Purpose,
} from "@orchestra/contracts/gateway";
import { withTenant } from "@orchestra/db";
import { EmailLogin } from "@orchestra/contracts";
import {
  runOneClaim,
  createConfiguredAdapter,
  type ClaimRow,
} from "@orchestra/agents";
import { waitUntil } from "@vercel/functions";
import {
  authService,
  supabasePasswordProvider,
  type Auth,
  type Provider,
} from "./auth.js";
import {
  database,
  principalGuard,
  redisClient,
  type Limits,
} from "./stores.js";
import {
  deny,
  digest,
  errorResponse,
  fail,
  Fault,
  finish,
  invalid,
  missing,
  ok,
  readJson,
  safeEq,
  trustedOrigin,
  unavailable,
  uuid,
  type Session,
} from "./common.js";
import { directory } from "./directory.js";
import { work } from "./work.js";
import { runs } from "./runs.js";
import { reviews } from "./reviews.js";
import type { Ctx } from "./access.js";
import { logGatewayFailure } from "./transport.js";
export interface AppDeps {
  origin: string;
  verify(
    req: Request,
    purpose: Purpose,
  ): Promise<{ clientIp: string; requestId: string }>;
  limits: Pick<Limits, "limit">;
  auth: Auth;
  tenant(
    req: Request,
    w: string,
    s: Session,
    parts: string[],
  ): Promise<Response>;
  wake(): Promise<unknown>;
  defer?(f: () => Promise<unknown>): void;
}
function normalize(e: unknown) {
  if (e instanceof GatewayError)
    return new Fault(
      e.status,
      e.status === 503 ? "SERVICE_UNAVAILABLE" : "INVALID_GATEWAY",
      "Request could not be verified.",
    );
  const code = (e as { code?: string })?.code;
  if (code === "23503" || code === "42501")
    return new Fault(404, "NOT_FOUND", "Resource not found.");
  if (
    code === "23514" ||
    code === "22007" ||
    code === "22008" ||
    code === "22023"
  )
    return new Fault(400, "INVALID_INPUT", "Invalid request.");
  if (code === "54000")
    return new Fault(
      429,
      "QUOTA_EXHAUSTED",
      "Usage limit reached. Check your workspace budget or try after the daily reset.",
    );
  if (
    code === "23505" ||
    code === "23P01" ||
    code === "40001" ||
    code === "40P01"
  )
    return new Fault(409, "CONFLICT", "The record changed or already exists.");
  return e;
}
export function createApp(d: AppDeps) {
  return async (req: Request): Promise<Response> => {
    let requestId: string = randomUUID();
    try {
      const url = new URL(req.url),
        path = url.pathname,
        jobs = path === "/internal/jobs/wake";
      const meta = await d.verify(req, jobs ? "jobs" : "browser");
      requestId = meta.requestId;
      if (jobs) {
        if (req.method !== "POST" || url.search || (await req.text()) !== "")
          return invalid();
        const result = await d.wake();
        return finish(ok({ processed: !!result }), requestId);
      }
      if (!path.startsWith("/api/v1/")) return missing();
      const rel = path.slice(7);
      const mod = req.method !== "GET" && req.method !== "HEAD";
      if (mod) trustedOrigin(req, d.origin);
      if (rel === "/auth/login" && req.method === "POST") {
        await d.limits.limit("login", "ip:" + meta.clientIp);
        const credentials = await readJson(req, EmailLogin);
        if (Buffer.byteLength(credentials.password, "utf8") > 1024) return invalid();
        await d.limits.limit("login_account", credentials.email);
        return finish(await d.auth.login(req, credentials), requestId);
      }
      const sess = await d.auth.getSession(req);
      if (mod && !safeEq(req.headers.get("x-csrf-token") || "", sess.csrfToken))
        return deny();
      const route = rel.split("/").filter(Boolean),
        wid =
          route[0] === "workspaces" && route[1]
            ? uuid.parse(route[1])
            : undefined;
      const key = wid ? wid + ":" + sess.userId : sess.userId;
      await d.limits.limit(mod ? "mutate" : "read", key);
      if (wid)
        await d.limits.limit(mod ? "mutate" : "read", "user:" + sess.userId);
      if (route.at(-1) === "search") await d.limits.limit("search", key);
      if (mod && route.includes("invitations"))
        await d.limits.limit("invite", key);
      if (mod && route.includes("exports")) await d.limits.limit("export", key);
      if (mod && route.includes("runs")) await d.limits.limit("run", key);
      const authResult = await d.auth.handle(req, rel, sess);
      if (authResult) return finish(authResult, requestId);
      if (!wid) return missing();
      const response = await d.tenant(req, wid, sess, route.slice(2));
      if (response.status === 202 && route.includes("runs") && d.defer)
        d.defer(d.wake);
      return finish(response, requestId);
    } catch (e) {
      return errorResponse(normalize(e), requestId);
    }
  };
}
export function createConfiguredApp(
  env: NodeJS.ProcessEnv = process.env,
  override?: Provider,
) {
  const isHosted =
    !!env.VERCEL || !!env.VERCEL_ENV || env.NODE_ENV === "production";
  const publicUrl = new URL(
    env.PUBLIC_ORIGIN || "https://configuration.invalid",
  );
  if (
    !env.PUBLIC_ORIGIN ||
    publicUrl.origin !== env.PUBLIC_ORIGIN ||
    publicUrl.username ||
    publicUrl.password
  )
    return unavailable();
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(
    publicUrl.hostname,
  );
  if (
    publicUrl.protocol !== "https:" &&
    !(publicUrl.protocol === "http:" && loopback && !isHosted)
  )
    return unavailable();
  if (override && (isHosted || env.NODE_ENV !== "test" || !loopback))
    return unavailable();
  if (isHosted && env.ORCHESTRA_TEST_MODE) return unavailable();
  const appPool = database(env.DATABASE_URL, env),
    authPool = database(env.AUTH_DATABASE_URL, env);
  if (!env.AUTH_DATABASE_URL || env.AUTH_DATABASE_URL === env.DATABASE_URL)
    return unavailable();
  const verifyKeys = (raw?: string): Record<string, JsonWebKey> => {
    if (!raw) return unavailable();
    const k = JSON.parse(raw);
    if (
      !k ||
      typeof k !== "object" ||
      Array.isArray(k) ||
      Object.keys(k).length === 0 ||
      Object.values(k).some(
        (v) => typeof v !== "object" || v === null || "d" in v,
      )
    )
      return unavailable();
    return k;
  };
  const limits = redisClient(env);
  const checkAuth = principalGuard(authPool, "orchestra_auth");
  let checkWorker: (() => Promise<void>) | undefined;
  let workerPool: ReturnType<typeof database> | undefined;
  const wake = async () => {
    const ceiling = Number(env.ORCHESTRA_DAILY_TOKEN_CEILING || "0");
    if (
      !Number.isSafeInteger(ceiling) ||
      ceiling < 1 ||
      !env.WORKER_DATABASE_URL ||
      env.WORKER_DATABASE_URL === env.DATABASE_URL ||
      env.WORKER_DATABASE_URL === env.AUTH_DATABASE_URL
    )
      return unavailable();
    if (
      env.ORCHESTRA_MODEL_PROVIDER === "ollama" &&
      isHosted &&
      !env.ORCHESTRA_OLLAMA_GATEWAY
    )
      return unavailable();
    workerPool ??= database(env.WORKER_DATABASE_URL, env);
    checkWorker ??= principalGuard(workerPool, "orchestra_worker");
    await checkWorker();
    return runOneClaim({
      claim: async () => {
        const r = await workerPool!.query<ClaimRow>(
          "SELECT * FROM public.claim_job()",
        );
        return r.rows[0]?.job_id ? r.rows[0] : null;
      },
      transaction: async (ctx, fn) =>
        withTenant(appPool, ctx, async (c) => fn(c)),
      adapterFor: (model) => createConfiguredAdapter(model, env),
      dailyTokenCeiling: ceiling,
      signal: AbortSignal.timeout(20_000),
    });
  };
  const app = createApp({
    origin: publicUrl.origin,
    limits,
    auth: authService(
      authPool,
      publicUrl.origin,
      override ?? supabasePasswordProvider(env),
    ),
    verify: async (r, purpose) => {
      const verified = await verifyGatewayRequest(r, {
        purpose,
        publicKeys: verifyKeys(
          purpose === "browser"
            ? env.GATEWAY_PUBLIC_KEYS_JSON
            : env.JOBS_PUBLIC_KEYS_JSON,
        ),
        claimNonce: limits.claimNonce,
      }).catch((e:unknown)=>{logGatewayFailure(e,r,isHosted&&env.ORCHESTRA_GATEWAY_DIAGNOSTICS==="1");throw e;});
      if (purpose === "browser") await checkAuth();
      return verified;
    },
    wake,
    defer: (fn) => {
      if (
        env.ORCHESTRA_MODEL_PROVIDER &&
        Number(env.ORCHESTRA_DAILY_TOKEN_CEILING) > 0
      ) {
        const job = fn().catch(() => undefined);
        if (isHosted) waitUntil(job);
        else void job;
      }
    },
    tenant: async (req, w, s, parts) =>
      withTenant(appPool, { workspaceId: w, userId: s.userId }, async (c) => {
        const v = await c.query(
          "SELECT role,hr_access FROM memberships WHERE workspace_id=$1 AND user_id=$2 AND status='active'",
          [w, s.userId],
        );
        const mem = v.rows[0];
        if (!mem) return missing();
        const x: Ctx = {
          c,
          w,
          u: s.userId,
          role: mem.role,
          hr: mem.hr_access,
          stepUp: async () => {
            if (
              !(
                await authPool.query(
                  "SELECT 1 FROM sessions WHERE id=$1 AND user_id=$2 AND revoked_at IS NULL AND expires_at>now() AND passkey_verified_at BETWEEN now()-interval '5 minutes' AND now()",
                  [s.id, s.userId],
                )
              ).rowCount
            )
              return deny();
          },
        };
        const resp =
          (await directory(req, parts, x)) ??
          (await work(req, parts, x)) ??
          (await runs(req, parts, x)) ??
          (await reviews(req, parts, x));
        if (!resp) return missing();
        if (req.method !== "GET")
          await c.query(
            "INSERT INTO audit_events(workspace_id,actor_user_id,event_type,details) VALUES($1,$2,$3,$4::jsonb)",
            [
              w,
              s.userId,
              "api.mutation",
              JSON.stringify({ method: req.method, resource: parts[0] }),
            ],
          );
        return resp;
      }),
  });
  return Object.assign(app, {
    async close() {
      await Promise.allSettled([
        appPool.end(),
        authPool.end(),
        ...(workerPool ? [workerPool.end()] : []),
        limits.close(),
      ]);
    },
  });
}
let runtime: ReturnType<typeof createConfiguredApp> | undefined;
export default async function handler(req: Request) {
  try {
    runtime ??= createConfiguredApp();
    return await runtime(req);
  } catch (e) {
    return errorResponse(normalize(e));
  }
}
