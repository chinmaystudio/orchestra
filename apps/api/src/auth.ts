import * as oidc from "openid-client";
import { z } from "zod";
import {
  cookie,
  csrf,
  deny,
  digest,
  email,
  fail,
  flow,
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
const google = "https://accounts.google.com",
  cb = "/api/v1/auth/google/callback";
const bad = (): never =>
  fail(401, "SIGN_IN_FAILED", "Sign-in could not be completed. Start again.");
export interface Provider {
  begin(state: string, nonce: string, verifier: string): Promise<string>;
  exchange(
    url: URL,
    state: string,
    nonce: string,
    verifier: string,
  ): Promise<{ issuer: string; subject: string; email: string; name: string }>;
}
export function googleProvider(
  env: NodeJS.ProcessEnv,
  origin: string,
): Provider {
  let config: Promise<oidc.Configuration> | undefined;
  function get() {
    if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET)
      return unavailable();
    if (!config)
      config = oidc
        .discovery(
          new URL(google),
          env.GOOGLE_CLIENT_ID,
          env.GOOGLE_CLIENT_SECRET,
          undefined,
          { execute: [oidc.enableNonRepudiationChecks], timeout: 5 },
        )
        .catch((e) => {
          config = undefined;
          throw e;
        });
    return config;
  }
  return {
    async begin(state, nonce, verifier) {
      return oidc.buildAuthorizationUrl(await get(), {
        redirect_uri: origin + cb,
        scope: "openid email profile",
        response_type: "code",
        state,
        nonce,
        code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
        code_challenge_method: "S256",
      }).href;
    },
    async exchange(url, state, nonce, verifier) {
      try {
        const t = await oidc.authorizationCodeGrant(await get(), url, {
          expectedNonce: nonce,
          expectedState: state,
          pkceCodeVerifier: verifier,
          idTokenExpected: true,
        });
        const c = t.claims();
        if (
          !c ||
          c.iss !== google ||
          typeof c.sub !== "string" ||
          !c.sub ||
          c.email_verified !== true ||
          typeof c.email !== "string"
        )
          return bad();
        const mail = email.parse(c.email);
        return {
          issuer: google,
          subject: c.sub,
          email: mail,
          name:
            typeof c.name === "string"
              ? c.name.slice(0, 160)
              : mail.split("@")[0]!,
        };
      } catch {
        return bad();
      }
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
  async function start(req: Request) {
    const data = await readJson(req, z.object({}).strict());
    void data;
    const state = oidc.randomState(),
      nonce = oidc.randomNonce(),
      verifier = oidc.randomPKCECodeVerifier(),
      browser = token();
    const url = await provider.begin(state, nonce, verifier);
    await pool.query(
      "INSERT INTO oauth_transactions(state_hash,nonce,pkce_verifier,browser_hash,expires_at) VALUES ($1,$2,$3,$4,now()+interval '5 minutes')",
      [digest(state), nonce, verifier, digest(browser)],
    );
    const res = ok({ authorizationUrl: url });
    res.headers.append("set-cookie", cookie(flow, browser, 300));
    return res;
  }
  async function callback(req: Request) {
    const u = new URL(req.url),
      browser = getCookie(req, flow),
      state = u.searchParams.get("state");
    if (
      !/^[A-Za-z0-9_-]{43}$/.test(browser) ||
      !state ||
      state.length > 200 ||
      !u.searchParams.has("code") ||
      u.searchParams.getAll("code").length !== 1 ||
      u.searchParams.getAll("state").length !== 1
    )
      return bad();
    // Consume before exchanging code; two callbacks cannot redeem one transaction.
    const out = await pool.query(
      "UPDATE oauth_transactions SET consumed_at=now() WHERE browser_hash=$1 AND state_hash=$2 AND expires_at>now() AND consumed_at IS NULL RETURNING nonce,pkce_verifier",
      [digest(browser), digest(state)],
    );
    const f = out.rows[0];
    if (!f) return bad();
    const identity = await provider.exchange(
      new URL(origin + cb + u.search),
      state,
      f.nonce,
      f.pkce_verifier,
    );
    const raw = token();
    await tx(pool, async (c) => {
      let uid = (
        await c.query(
          "SELECT user_id FROM oauth_identities WHERE issuer=$1 AND subject=$2",
          [identity.issuer, identity.subject],
        )
      ).rows[0]?.user_id;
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
    const res = new Response(null, {
      status: 303,
      headers: { location: origin + "/" },
    });
    res.headers.append("set-cookie", cookie(flow, "", 0));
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
  return { getSession, start, callback, handle };
}
export type Auth = ReturnType<typeof authService>;
