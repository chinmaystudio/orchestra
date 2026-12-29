import { conflict, digest, invalid, uuid } from "./common.js";
import type { Ctx } from "./access.js";
/** Call only within the same database transaction and AFTER fresh object permission checks.
 * Scope keys to user/workspace/operation. Serialize exactly one writer and its stored response.
 * Deliberately unused for credentials, invitation secrets, downloads or security recovery. */
export async function once<T>(
  x: Ctx,
  req: Request,
  route: string,
  validated: unknown,
  fn: () => Promise<T>,
): Promise<T> {
  const key = req.headers.get("idempotency-key");
  if (!key) return fn();
  if (!uuid.safeParse(key).success) return invalid();
  const hash = digest(JSON.stringify(validated));
  await x.c.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
    x.w + ":" + x.u + ":" + route + ":" + key,
  ]);
  const prev = (
    await x.c.query(
      "SELECT request_hash,response FROM idempotency_keys WHERE workspace_id=$1 AND user_id=$2 AND route=$3 AND key=$4",
      [x.w, x.u, route, key],
    )
  ).rows[0];
  if (prev) {
    if (prev.request_hash !== hash) return conflict();
    return prev.response as T;
  }
  const value = await fn();
  await x.c.query(
    "INSERT INTO idempotency_keys(workspace_id,user_id,route,key,request_hash,response,expires_at) VALUES($1,$2,$3,$4,$5,$6::jsonb,now()+interval '7 days')",
    [x.w, x.u, route, key, hash, JSON.stringify(value)],
  );
  return value;
}
