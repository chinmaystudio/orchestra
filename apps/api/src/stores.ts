import pg, { type PoolClient } from "pg";
import { createClient } from "redis";
import { Fault, digest, unavailable } from "./common.js";
export type DB = pg.Pool;
export type Client = PoolClient;
export async function tx<T>(
  pool: DB,
  fn: (c: Client) => Promise<T>,
): Promise<T> {
  const c = await pool.connect();
  let bad = false;
  try {
    await c.query("BEGIN");
    const x = await fn(c);
    await c.query("COMMIT");
    return x;
  } catch (e) {
    try {
      await c.query("ROLLBACK");
    } catch {
      bad = true;
    }
    throw e;
  } finally {
    c.release(bad);
  }
}
export function database(
  uri: string | undefined,
  env: NodeJS.ProcessEnv = process.env,
) {
  if (!uri) return unavailable();
  const u = new URL(uri);
  if (!["postgres:", "postgresql:"].includes(u.protocol)) return unavailable();
  const hosted =
    env.NODE_ENV === "production" || !!env.VERCEL || !!env.VERCEL_ENV;
  if (hosted) {
    const ref = env.ORCHESTRA_SUPABASE_PROJECT_REF;
    const login = decodeURIComponent(u.username);
    const role = login.split(".")[0] || "";
    if (
      !ref ||
      !/^[a-z0-9]{20}$/.test(ref) ||
      !/^[-a-z0-9]+(?:[.][-a-z0-9]+)*[.]pooler[.]supabase[.]com$/.test(
        u.hostname,
      ) ||
      u.port !== "6543" ||
      !u.password ||
      login !== role + "." + ref ||
      !/^orchestra_[a-z][a-z0-9_]*$/.test(role) ||
      ["orchestra_gate", "orchestra_bootstrap", "orchestra_migrator"].includes(
        role,
      ) ||
      u.pathname !== "/postgres" ||
      u.searchParams.get("sslmode") !== "verify-full"
    )
      return unavailable();
  }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
  const dev =
    env.NODE_ENV !== "production" && !env.VERCEL && !env.VERCEL_ENV && local;
  const ca = env.ORCHESTRA_DB_CA_PEM?.replaceAll("\\n", "\n");
  if (
    ca &&
    (ca.length > 65536 ||
      !ca.includes("-----BEGIN CERTIFICATE-----") ||
      ca.includes("PRIVATE KEY"))
  )
    return unavailable();
  if (
    !dev &&
    ["disable", "allow", "prefer", "no-verify"].includes(
      u.searchParams.get("sslmode") || "",
    )
  )
    return unavailable();
  for (const k of ["sslmode", "sslrootcert", "sslcert", "sslkey"])
    u.searchParams.delete(k);
  const pool = new pg.Pool({
    connectionString: u.href,
    ssl: dev
      ? false
      : {
          rejectUnauthorized: true,
          minVersion: "TLSv1.2",
          ...(ca ? { ca } : {}),
        },
    max: 3,
    connectionTimeoutMillis: 4000,
    idleTimeoutMillis: 15000,
    statement_timeout: 7000,
    query_timeout: 8000,
  });
  pool.on("error", () => {
    console.warn("Orchestra database connection interrupted");
  });
  return pool;
}
export const MAXES = {
  login: [10, 600],
  login_account: [10, 600],
  read: [120, 60],
  search: [30, 60],
  mutate: [30, 60],
  invite: [5, 3600],
  export: [5, 3600],
  run: [5, 60],
} as const;
export function redisClient(env: NodeJS.ProcessEnv) {
  const base = env.UPSTASH_REDIS_REST_URL,
    token = env.UPSTASH_REDIS_REST_TOKEN;
  let local: ReturnType<typeof createClient> | undefined;
  let connecting: Promise<unknown> | undefined;
  let restOrigin = "";
  if (base && token) {
    const u = new URL(base);
    if (
      u.protocol !== "https:" ||
      u.username ||
      u.password ||
      u.search ||
      u.hash
    )
      return unavailable();
    restOrigin = u.origin;
  } else if (
    env.REDIS_URL &&
    env.NODE_ENV !== "production" &&
    !env.VERCEL &&
    !env.VERCEL_ENV
  ) {
    const u = new URL(env.REDIS_URL);
    if (
      u.protocol !== "redis:" ||
      !["127.0.0.1", "[::1]", "localhost"].includes(u.hostname)
    )
      return unavailable();
    local = createClient({
      url: u.href,
      socket: { connectTimeout: 2500, reconnectStrategy: false },
      disableOfflineQueue: true,
    });
    local.on("error", () => {});
  } else return unavailable();
  const command = async (a: (string | number)[]) => {
    try {
      if (local) {
        if (!local.isOpen) {
          connecting ??= local.connect().finally(() => {
            connecting = undefined;
          });
          await connecting;
        }
        return await local.sendCommand(a.map(String));
      }
      const r = await fetch(restOrigin, {
        method: "POST",
        headers: {
          authorization: "Bearer " + token,
          "content-type": "application/json",
        },
        body: JSON.stringify(a),
        redirect: "error",
        signal: AbortSignal.timeout(3000),
      });
      if (!r.ok) return unavailable();
      const j = (await r.json()) as { result?: unknown; error?: string };
      if (j.error || !("result" in j)) return unavailable();
      return j.result;
    } catch {
      return unavailable();
    }
  };
  return {
    async close() {
      if (connecting) await connecting.catch(() => {});
      if (local?.isOpen) local.destroy();
    },
    async claimNonce(key: string, seconds: number) {
      return (
        (await command([
          "SET",
          "orchestra:v1:nonce:" + digest(key),
          "1",
          "EX",
          seconds,
          "NX",
        ])) === "OK"
      );
    },
    async limit(route: keyof typeof MAXES, principal: string) {
      const [max, secs] = MAXES[route];
      const val = await command([
        "EVAL",
        "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],ARGV[1]) end; return {n,redis.call('TTL',KEYS[1])}",
        1,
        "orchestra:v1:limit:" + route + ":" + digest(principal),
        secs,
      ]);
      if (
        !Array.isArray(val) ||
        !Number.isInteger(Number(val[0])) ||
        Number(val[1]) < 0
      )
        return unavailable();
      if (Number(val[0]) > max)
        throw new Fault(
          429,
          "RATE_LIMITED",
          "Too many requests. Try again later.",
          Math.max(1, Number(val[1])),
        );
    },
  };
}
export type Limits = ReturnType<typeof redisClient>;
/** Validate each configured runtime pool before trusting it. Secrets never surface in errors. */
export function principalGuard(
  pool: DB,
  role: "orchestra_auth" | "orchestra_worker",
) {
  let ready: Promise<void> | undefined;
  return () =>
    (ready ??= (async () => {
      const r = await pool.query(
        `SELECT 1 FROM pg_roles p WHERE p.rolname=current_user AND NOT p.rolsuper AND NOT p.rolbypassrls AND NOT p.rolcreaterole AND pg_has_role(current_user,$1::name,'USAGE') AND NOT pg_has_role(current_user,'orchestra_gate','MEMBER') AND NOT pg_has_role(current_user,'orchestra_app','MEMBER') AND NOT pg_has_role(current_user,$2::name,'MEMBER') AND NOT EXISTS(SELECT 1 FROM pg_class c WHERE c.oid IN ('public.users'::regclass,'public.tasks'::regclass) AND pg_has_role(current_user,c.relowner,'MEMBER'))`,
        [
          role,
          role === "orchestra_auth" ? "orchestra_worker" : "orchestra_auth",
        ],
      );
      if (!r.rowCount) return unavailable();
    })().catch((e) => {
      ready = undefined;
      throw e;
    }));
}
