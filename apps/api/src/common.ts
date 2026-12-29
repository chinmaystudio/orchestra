import {
  createHash,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import { z } from "zod";
export class Fault extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly retry?: number,
  ) {
    super(message);
  }
}
export const fail = (status: number, code: string, message: string): never => {
  throw new Fault(status, code, message);
};
export const deny = (): never =>
  fail(403, "FORBIDDEN", "This action is not permitted.");
export const missing = (): never =>
  fail(404, "NOT_FOUND", "Resource not found.");
export const invalid = (): never =>
  fail(400, "INVALID_INPUT", "Invalid request.");
export const unavailable = (): never =>
  fail(503, "SERVICE_UNAVAILABLE", "Service temporarily unavailable.");
export const conflict = (): never =>
  fail(409, "VERSION_CONFLICT", "The resource changed. Refresh and try again.");
export function digest(s: string) {
  return createHash("sha256").update(s).digest("hex");
}
export function token() {
  return randomBytes(32).toString("base64url");
}
export function safeEq(a: string, b: string) {
  const A = Buffer.from(a);
  const B = Buffer.from(b);
  return A.length === B.length && timingSafeEqual(A, B);
}
export const uuid = z.string().uuid();
export const email = z
  .string()
  .trim()
  .email()
  .max(254)
  .transform((v) => v.toLowerCase());
export const short = z.string().trim().min(1).max(160);
export const bodyText = z.string().trim().min(1).max(10000);
export const ymd = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((v) => {
    const d = new Date(v + "T00:00:00Z");
    return !Number.isNaN(+d) && d.toISOString().slice(0, 10) === v;
  });
export function getCookie(req: Request, name: string) {
  const parts = (req.headers.get("cookie") || "")
    .split(";")
    .map((x) => x.trim())
    .filter((x) => x.startsWith(name + "="));
  return parts.length === 1 ? parts[0]!.slice(name.length + 1) : "";
}
export function cookie(name: string, value: string, sec: number) {
  return (
    name +
    "=" +
    value +
    "; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=" +
    sec
  );
}
export const sid = "__Host-orchestra-session",
  flow = "__Host-orchestra-flow";
export const csrf = (raw: string) => digest("orchestra/csrf/v1:" + raw);
export async function readJson<T>(
  r: Request,
  schema: z.ZodType<T>,
): Promise<T> {
  if (
    (r.headers.get("content-type") || "")
      .split(";")[0]
      ?.trim()
      .toLowerCase() !== "application/json"
  )
    throw new Fault(415, "JSON_REQUIRED", "Use application/json.");
  const raw = await r.text();
  if (Buffer.byteLength(raw) > 270_336)
    throw new Fault(413, "BODY_TOO_LARGE", "Request too large.");
  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    return invalid();
  }
  const p = schema.safeParse(body);
  if (!p.success) return invalid();
  return p.data;
}
export function ok(
  data: unknown,
  status = 200,
  options: Record<string, unknown> = {},
) {
  return Response.json({ data, ...options }, { status });
}
export function trustedOrigin(r: Request, origin: string) {
  if (r.headers.get("origin") !== origin) return deny();
}
export function finish(res: Response, id: string) {
  res.headers.set("cache-control", "private, no-store");
  res.headers.set("referrer-policy", "no-referrer");
  res.headers.set("x-content-type-options", "nosniff");
  res.headers.set("x-request-id", id);
  return res;
}
export function errorResponse(e: unknown, requestId = randomUUID() as string) {
  const x =
    e instanceof Fault
      ? e
      : e instanceof z.ZodError
        ? new Fault(400, "INVALID_INPUT", "Invalid request.")
        : new Fault(
            503,
            "SERVICE_UNAVAILABLE",
            "Service temporarily unavailable.",
          );
  const res = Response.json(
    { error: { code: x.code, message: x.message, requestId } },
    { status: x.status },
  );
  if (x.retry) res.headers.set("retry-after", String(x.retry));
  return finish(res, requestId);
}
export type Session = {
  userId: string;
  id: string;
  email: string;
  displayName: string;
  theme: string;
  token: string;
  csrfToken: string;
};
export type MemberRole = "owner" | "admin" | "manager" | "employee";
