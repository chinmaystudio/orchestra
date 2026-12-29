import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type RegistrationResponseJSON,
  type AuthenticationResponseJSON,
} from "@simplewebauthn/server";
import { z } from "zod";
import { tx, type DB, type Client } from "./stores.js";
import {
  cookie,
  csrf,
  deny,
  digest,
  invalid,
  missing,
  ok,
  readJson,
  safeEq,
  sid,
  token,
  uuid,
  type Session,
} from "./common.js";
const obj = z
  .object({
    response: z
      .object({
        id: z.string().min(1).max(2048),
        rawId: z.string().min(1).max(2048),
        type: z.literal("public-key"),
        response: z.record(z.string(), z.unknown()),
        clientExtensionResults: z.record(z.string(), z.unknown()).default({}),
      })
      .passthrough(),
  })
  .strict();
async function recent(c: Client | DB, s: Session, passkey = false) {
  const sql =
    "SELECT 1 FROM sessions WHERE id=$1 AND user_id=$2 AND revoked_at IS NULL AND expires_at>now() AND reauthenticated_at>now()-interval '5 minutes'" +
    (passkey ? " AND passkey_verified_at>now()-interval '5 minutes'" : "");
  if (!(await c.query(sql, [s.id, s.userId])).rowCount) return deny();
}
async function canEnroll(c: Client | DB, s: Session) {
  await recent(c, s);
  if (
    (
      await c.query("SELECT 1 FROM passkeys WHERE user_id=$1 LIMIT 1", [
        s.userId,
      ])
    ).rowCount
  )
    await recent(c, s, true);
}
async function putChallenge(
  pool: DB,
  s: Session,
  purpose: string,
  challenge: string,
) {
  await pool.query(
    "INSERT INTO webauthn_challenges(session_id,purpose,challenge,expires_at) VALUES($1,$2,$3,now()+interval '3 minutes') ON CONFLICT(session_id,purpose) DO UPDATE SET challenge=EXCLUDED.challenge,expires_at=EXCLUDED.expires_at",
    [s.id, purpose, challenge],
  );
}
async function takeChallenge(pool: DB, s: Session, purpose: string) {
  const r = (
    await pool.query(
      "DELETE FROM webauthn_challenges WHERE session_id=$1 AND purpose=$2 AND expires_at>now() RETURNING challenge",
      [s.id, purpose],
    )
  ).rows[0];
  if (!r) return deny();
  return r.challenge as string;
}
async function securityEvent(c: Client, s: Session, name: string) {
  await c.query(
    "INSERT INTO auth_security_events(user_id,event_type) VALUES($1,$2)",
    [s.userId, name],
  );
}
export async function passkeys(
  req: Request,
  path: string,
  s: Session,
  pool: DB,
  origin: string,
) {
  const m = req.method,
    rpID = new URL(origin).hostname;
  if (path === "/passkeys" && m === "GET")
    return ok(
      (
        await pool.query(
          'SELECT id,created_at AS "createdAt" FROM passkeys WHERE user_id=$1 ORDER BY created_at DESC LIMIT 10',
          [s.userId],
        )
      ).rows,
    );
  if (!path.startsWith("/passkeys/") || m !== "POST") return undefined;
  if (path === "/passkeys/register/options") {
    await readJson(req, z.object({}).strict());
    await canEnroll(pool, s);
    const rows = (
      await pool.query(
        "SELECT credential_id FROM passkeys WHERE user_id=$1 LIMIT 11",
        [s.userId],
      )
    ).rows;
    if (rows.length >= 10) return deny();
    const options = await generateRegistrationOptions({
      rpName: "Orchestra",
      rpID,
      userID: new TextEncoder().encode(s.userId),
      userName: s.email,
      userDisplayName: s.displayName,
      attestationType: "none",
      excludeCredentials: rows.map((e) => ({ id: e.credential_id })),
      authenticatorSelection: {
        userVerification: "required",
        residentKey: "preferred",
      },
      timeout: 120000,
    });
    await putChallenge(pool, s, "register", options.challenge);
    return ok(options);
  }
  if (path === "/passkeys/register/verify") {
    await canEnroll(pool, s);
    const { response } = await readJson(req, obj);
    const challenge = await takeChallenge(pool, s, "register");
    let v;
    try {
      v = await verifyRegistrationResponse({
        response: response as unknown as RegistrationResponseJSON,
        expectedChallenge: challenge,
        expectedOrigin: origin,
        expectedRPID: rpID,
        requireUserVerification: true,
      });
    } catch {
      return deny();
    }
    if (!v.verified || !v.registrationInfo) return deny();
    const cre = v.registrationInfo.credential;
    await tx(pool, async (c) => {
      await c.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
        s.userId,
      ]);
      await canEnroll(c, s);
      await c.query(
        "INSERT INTO passkeys(user_id,credential_id,public_key,counter,transports) VALUES($1,$2,$3,$4,$5)",
        [
          s.userId,
          cre.id,
          Buffer.from(cre.publicKey),
          cre.counter,
          cre.transports || [],
        ],
      );
      await c.query(
        "UPDATE sessions SET passkey_verified_at=now() WHERE id=$1 AND user_id=$2",
        [s.id, s.userId],
      );
      await securityEvent(c, s, "passkey.enrolled");
    });
    return ok({ verified: true }, 201);
  }
  if (path === "/passkeys/authenticate/options") {
    await readJson(req, z.object({}).strict());
    const rows = (
      await pool.query(
        "SELECT credential_id FROM passkeys WHERE user_id=$1 LIMIT 10",
        [s.userId],
      )
    ).rows;
    if (!rows.length) return deny();
    const options = await generateAuthenticationOptions({
      rpID,
      allowCredentials: rows.map((e) => ({ id: e.credential_id })),
      userVerification: "required",
      timeout: 120000,
    });
    await putChallenge(pool, s, "authenticate", options.challenge);
    return ok(options);
  }
  if (path === "/passkeys/authenticate/verify") {
    const { response } = await readJson(req, obj);
    const challenge = await takeChallenge(pool, s, "authenticate");
    const r = (
      await pool.query(
        "SELECT id,credential_id,public_key,counter FROM passkeys WHERE user_id=$1 AND credential_id=$2",
        [s.userId, response.id],
      )
    ).rows[0];
    if (!r) return deny();
    let v;
    try {
      v = await verifyAuthenticationResponse({
        response: response as unknown as AuthenticationResponseJSON,
        expectedChallenge: challenge,
        expectedOrigin: origin,
        expectedRPID: rpID,
        requireUserVerification: true,
        credential: {
          id: r.credential_id,
          publicKey: new Uint8Array(r.public_key),
          counter: Number(r.counter),
        },
      });
    } catch {
      return deny();
    }
    if (!v.verified) return deny();
    await tx(pool, async (c) => {
      if (
        !(
          await c.query(
            "UPDATE passkeys SET counter=$1 WHERE id=$2 AND user_id=$3 AND counter=$4",
            [v.authenticationInfo.newCounter, r.id, s.userId, r.counter],
          )
        ).rowCount
      )
        return deny();
      if (
        !(
          await c.query(
            "UPDATE sessions SET passkey_verified_at=now(),reauthenticated_at=now() WHERE id=$1 AND user_id=$2 AND revoked_at IS NULL AND expires_at>now()",
            [s.id, s.userId],
          )
        ).rowCount
      )
        return deny();
      await securityEvent(c, s, "passkey.verified");
    });
    return ok({ verified: true });
  }
  if (path === "/passkeys/recovery/rotate") {
    await readJson(req, z.object({}).strict());
    const codes = Array.from({ length: 8 }, () => token());
    await tx(pool, async (c) => {
      await c.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
        s.userId,
      ]);
      await recent(c, s, true);
      await c.query(
        "UPDATE recovery_codes SET used_at=now() WHERE user_id=$1 AND used_at IS NULL",
        [s.userId],
      );
      for (const code of codes)
        await c.query(
          "INSERT INTO recovery_codes(user_id,code_hash) VALUES($1,$2)",
          [s.userId, digest(code)],
        );
      await securityEvent(c, s, "passkey.recovery_codes_rotated");
    });
    return ok({ codes });
  }
  if (path === "/passkeys/recovery/recover") {
    const b = await readJson(
      req,
      z.object({ code: z.string().regex(/^[A-Za-z0-9_-]{43}$/) }).strict(),
    );
    await tx(pool, async (c) => {
      await c.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
        s.userId,
      ]);
      await recent(c, s);
      if (
        !(
          await c.query(
            "UPDATE recovery_codes SET used_at=now() WHERE user_id=$1 AND code_hash=$2 AND used_at IS NULL RETURNING id",
            [s.userId, digest(b.code)],
          )
        ).rowCount
      )
        return deny();
      await c.query(
        "UPDATE recovery_codes SET used_at=now() WHERE user_id=$1 AND used_at IS NULL",
        [s.userId],
      );
      await c.query("DELETE FROM passkeys WHERE user_id=$1", [s.userId]);
      await c.query(
        "UPDATE sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL",
        [s.userId],
      );
      await securityEvent(c, s, "passkey.recovered");
    });
    const r = ok({ signedOut: true });
    r.headers.append("set-cookie", cookie(sid, "", 0));
    return r;
  }
  return missing();
}
