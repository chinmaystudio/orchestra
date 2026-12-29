import { z } from "zod";
import {
  cookie,
  csrf,
  deny,
  digest,
  email,
  fail,
  getCookie,
  invalid,
  ok,
  readJson,
  safeEq,
  sid,
  token,
  unavailable,
  uuid,
  type Session,
} from "./common.js";
import { tx, type DB } from "./stores.js";
import { passkeys } from "./passkeys.js";
const bad = (): never =>
  fail(401, "SIGN_IN_FAILED", "Sign-in could not be completed. Check your email and password.");
export type Identity = {
  issuer: string;
  subject: string;
  email: string;
  name: string;
};
export interface Provider {
  signIn(email: string, password: string): Promise<Identity>;
}

/** The provider validates the password and authenticates its own access token.
 *  No provider token, password, or provider error body is exposed to the client.
 *  The endpoint is derived from the same project ref used for the database.
 */
export function supabasePasswordProvider(
  env: NodeJS.ProcessEnv,
  transport: typeof fetch = fetch,
): Provider {
  const project = env.ORCHESTRA_SUPABASE_PROJECT_REF,
    key = env.SUPABASE_AUTH_PUBLISHABLE_KEY;
  if (
    !project ||
    !/^[a-z0-9]{20}$/.test(project) ||
    !key ||
    !/^sb_publishable_[A-Za-z0-9_-]{20,200}$/.test(key)
  )
    return unavailable();
  const issuer = "https://" + project + ".supabase.co/auth/v1";
  async function call(path: string, init: RequestInit) {
    let res: Response;
    try {
      res = await transport(issuer + path, {
        ...init,
        redirect: "error",
        cache: "no-store",
        signal: AbortSignal.timeout(5000),
      });
    } catch {
      return unavailable();
    }
    if ([400, 401, 403, 422].includes(res.status)) return bad();
    if (res.status === 429)
      return fail(429, "RATE_LIMITED", "Too many requests. Try again later.");
    if (!res.ok) return unavailable();
    try {
      return await res.json();
    } catch {
      return unavailable();
    }
  }
  return {
    async signIn(mail, password) {
      const tokenResponse = await call("/token?grant_type=password", {
        method: "POST",
        headers: { apikey: key, "content-type": "application/json" },
        body: JSON.stringify({ email: mail, password }),
      });
      const received = z
        .object({
          access_token: z.string().min(1).max(16000).regex(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/),
          token_type: z.string().transform((v) => v.toLowerCase()).pipe(z.literal("bearer")),
        })
        .safeParse(tokenResponse);
      if (!received.success) return bad();
      // Do not trust browser tokens or a locally decoded JWT. Ask the exact
      // managed auth issuer to authenticate the newly-issued access token.
      const profile = await call("/user", {
        method: "GET",
        headers: { apikey: key, authorization: "Bearer " + received.data.access_token },
      });
      const user = z
        .object({
          id: uuid,
          aud: z.literal("authenticated"),
          role: z.literal("authenticated"),
          email,
          email_confirmed_at: z.string().min(1),
          is_anonymous: z.boolean().optional(),
          deleted_at: z.string().nullish(),
          banned_until: z.string().nullish(),
          user_metadata: z.object({ display_name: z.unknown().optional(), full_name: z.unknown().optional() }).optional(),
        })
        .safeParse(profile);
      if (
        !user.success ||
        user.data.is_anonymous === true ||
        !!user.data.deleted_at ||
        (user.data.banned_until != null && (!Number.isFinite(Date.parse(user.data.banned_until)) || Date.parse(user.data.banned_until) > Date.now())) ||
        user.data.email !== mail ||
        !Number.isFinite(Date.parse(user.data.email_confirmed_at)) ||
        Date.parse(user.data.email_confirmed_at) > Date.now() + 300_000
      )
        return bad();
      const display = user.data.user_metadata?.display_name ?? user.data.user_metadata?.full_name;
      const name = typeof display === "string" ? display.trim().slice(0, 160) : "";
      return {
        issuer,
        subject: user.data.id,
        email: user.data.email,
        name: name || mail.split("@")[0]!,
      };
    },
  };
}
export function authService(pool: DB, origin: string, provider: Provider) {
  async function getSession(req: Request): Promise<Session> {
    const raw = getCookie(req, sid);
    if (!/^[A-Za-z0-9_-]{43}$/.test(raw))
      return fail(401, "UNAUTHENTICATED", "Please sign in.");
    const s = await pool.query(
      `UPDATE sessions s SET last_seen_at=now() FROM users u WHERE u.id=s.user_id AND s.token_hash=$1 AND s.revoked_at IS NULL AND s.expires_at>now() AND s.last_seen_at>now()-interval '30 minutes' RETURNING s.id,s.user_id,u.email,u.display_name,u.theme,s.csrf_hash`,
      [digest(raw)],
    );
    const x = s.rows[0];
    if (!x || !safeEq(digest(csrf(raw)), x.csrf_hash))
      return fail(401, "UNAUTHENTICATED", "Please sign in.");
    return {
      id: x.id,
      userId: x.user_id,
      email: x.email,
      displayName: x.display_name,
      theme: x.theme,
      token: raw,
      csrfToken: csrf(raw),
    };
  }
  async function login(req: Request, credentials: { email: string; password: string }) {
    const identity = await provider.signIn(credentials.email, credentials.password);
    // Identity linkage is by issuer/subject, not a potentially recycled email.
    if (
      identity.email !== credentials.email ||
      !uuid.safeParse(identity.subject).success ||
      !identity.issuer ||
      !identity.name
    ) return bad();
    const raw = token();
    await tx(pool, async (c) => {
      const linked = (
        await c.query(
          "SELECT i.user_id,u.email FROM oauth_identities i JOIN users u ON u.id=i.user_id WHERE i.issuer=$1 AND i.subject=$2",
          [identity.issuer, identity.subject],
        )
      ).rows[0];
      if (linked && linked.email !== identity.email) return bad();
      let uid = linked?.user_id;
      if (!uid) {
        if (
          !(
            await c.query("SELECT public.is_login_eligible($1) AS eligible", [
              identity.email,
            ])
          ).rows[0]?.eligible
        )
          return bad();
        const created = await c.query(
          "INSERT INTO users(email,display_name) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING id",
          [identity.email, identity.name],
        );
        uid = created.rows[0]?.id;
        if (!uid) return bad();
        await c.query(
          "INSERT INTO oauth_identities(user_id,issuer,subject) VALUES($1,$2,$3)",
          [uid, identity.issuer, identity.subject],
        );
      }
      await c.query("SELECT public.consume_owner_bootstrap($1::uuid)", [uid]);
      // Authenticated invitees may have zero memberships, but cannot access tenant data.
      const old = getCookie(req, sid);
      if (old)
        await c.query(
          "UPDATE sessions SET revoked_at=now() WHERE token_hash=$1 AND user_id=$2",
          [digest(old), uid],
        );
      await c.query(
        "INSERT INTO sessions(user_id,token_hash,csrf_hash,last_seen_at,expires_at,reauthenticated_at) VALUES($1,$2,$3,now(),now()+interval '12 hours',now())",
        [uid, digest(raw), digest(csrf(raw))],
      );
    });
    const res = ok({ signedIn: true });
    res.headers.append("set-cookie", cookie(sid, raw, 43200));
    return res;
  }
  async function handle(req: Request, path: string, s: Session) {
    const m = req.method;
    if (path === "/passkeys" || path.startsWith("/passkeys/"))
      return passkeys(req, path, s, pool, origin);
    const transferPath = path.match(
      /^\/workspaces\/([^/]+)\/ownership\/transfer$/,
    );
    if (transferPath && m === "POST") {
      const b = await readJson(
        req,
        z
          .object({
            targetUserId: uuid,
            confirmation: z.literal("transfer ownership"),
          })
          .strict(),
      );
      await pool.query(
        "SELECT public.transfer_workspace_owner($1::uuid,$2::uuid,$3::uuid)",
        [uuid.parse(transferPath[1]), b.targetUserId, s.id],
      );
      const res = ok({ transferred: true, signedOut: true });
      res.headers.append("set-cookie", cookie(sid, "", 0));
      return res;
    }
    const statusPath = path.match(
      /^\/workspaces\/([^/]+)\/memberships\/([^/]+)\/status$/,
    );
    if (statusPath && m === "PATCH") {
      const b = await readJson(
        req,
        z.object({ status: z.enum(["active", "suspended"]) }).strict(),
      );
      await pool.query(
        "SELECT public.set_membership_status($1::uuid,$2::uuid,$3::text,$4::uuid)",
        [uuid.parse(statusPath[1]), uuid.parse(statusPath[2]), b.status, s.id],
      );
      return ok({ updated: true });
    }
    const rolePath = path.match(
      /^\/workspaces\/([^/]+)\/memberships\/([^/]+)\/role$/,
    );
    if (rolePath && m === "PATCH") {
      const b = await readJson(
        req,
        z.object({ role: z.enum(["admin", "manager", "employee"]) }).strict(),
      );
      await pool.query(
        "SELECT public.change_workspace_role($1::uuid,$2::uuid,$3::text,$4::uuid)",
        [uuid.parse(rolePath[1]), uuid.parse(rolePath[2]), b.role, s.id],
      );
      return ok({ updated: true });
    }
    if (path === "/session" && m === "GET")
      return ok({
        user: { id: s.userId, email: s.email, displayName: s.displayName },
        theme: s.theme,
        csrfToken: s.csrfToken,
      });
    if (
      ["/session/theme", "/session/preferences"].includes(path) &&
      m === "PATCH"
    ) {
      const { theme } = await readJson(
        req,
        z.object({ theme: z.enum(["system", "light", "dark"]) }).strict(),
      );
      await pool.query("UPDATE users SET theme=$1 WHERE id=$2", [
        theme,
        s.userId,
      ]);
      return ok({ theme });
    }
    if (path === "/workspaces" && m === "GET")
      return ok(
        (
          await pool.query(
            'SELECT id,name,time_zone AS "timeZone",role FROM public.my_workspaces($1::uuid)',
            [s.userId],
          )
        ).rows,
      );
    if (path === "/invitations/accept" && m === "POST") {
      const { invitationToken } = await readJson(
        req,
        z
          .object({ invitationToken: z.string().regex(/^[A-Za-z0-9_-]{43}$/) })
          .strict(),
      );
      const v = await tx(pool, async (c) => {
        let r;
        try {
          r = await c.query(
            "SELECT public.accept_invitation($1::uuid,$2::text) AS id",
            [s.userId, digest(invitationToken)],
          );
        } catch {
          return deny();
        }
        if (!r.rows[0]?.id) return deny();
        const next = token();
        await c.query(
          "UPDATE sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL",
          [s.userId],
        );
        await c.query(
          "INSERT INTO sessions(user_id,token_hash,csrf_hash,last_seen_at,expires_at,reauthenticated_at) VALUES($1,$2,$3,now(),now()+interval '12 hours',now())",
          [s.userId, digest(next), digest(csrf(next))],
        );
        return { next, id: r.rows[0].id };
      });
      const res = ok({ workspaceId: v.id, csrfToken: csrf(v.next) });
      res.headers.append("set-cookie", cookie(sid, v.next, 43200));
      return res;
    }
    if (["/sessions", "/session/devices"].includes(path) && m === "GET")
      return ok(
        (
          await pool.query(
            'SELECT id,created_at AS "createdAt",last_seen_at AS "lastSeenAt",expires_at AS "expiresAt",id=$2 AS current FROM sessions WHERE user_id=$1 AND revoked_at IS NULL AND expires_at>now() ORDER BY last_seen_at DESC LIMIT 50',
            [s.userId, s.id],
          )
        ).rows,
      );
    if (
      m === "POST" &&
      (path === "/auth/logout" || path === "/sessions/revoke-all")
    ) {
      await pool.query(
        path === "/auth/logout"
          ? "UPDATE sessions SET revoked_at=now() WHERE id=$1 AND user_id=$2"
          : "UPDATE sessions SET revoked_at=now() WHERE user_id=$2 AND revoked_at IS NULL AND $1::uuid IS NOT NULL",
        [s.id, s.userId],
      );
      const res = ok({ signedOut: true });
      res.headers.append("set-cookie", cookie(sid, "", 0));
      return res;
    }
    const del = path.match(/^\/sessions\/([^/]+)$/);
    if (del && m === "DELETE") {
      const id = uuid.parse(del[1]);
      await pool.query(
        "UPDATE sessions SET revoked_at=now() WHERE id=$1 AND user_id=$2",
        [id, s.userId],
      );
      return ok({ revoked: true });
    }
    return undefined;
  }
  return { getSession, login, handle };
}
export type Auth = ReturnType<typeof authService>;
