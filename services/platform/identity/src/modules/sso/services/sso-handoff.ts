import { createHash, randomBytes } from "node:crypto";

import { db } from "../../../infra/database";

/*
 * The one-time hand-off from a verified single-sign-on answer (sso.ts) to the session cookie on
 * the auth host (sso-redeem.ts). Only the SHA-256 of the code is stored; 60 seconds; once. No
 * authz imports here: better-auth.ts loads the redeem plugin, which loads this.
 */

const HANDOFF_TTL_MS = 60_000;
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

/** A one-time hand-off code for the auth host (sso-redeem.ts sets the session cookie). */
export async function mintHandoff(input: {
  userId: string;
  connectionId: string;
  mfa: boolean;
  returnHost: string | null;
}): Promise<string> {
  const code = randomBytes(32).toString("base64url");
  await db.exec`
    INSERT INTO sso_handoffs (code_hash, user_id, connection_id, mfa, return_host, expires_at)
    VALUES (${sha(code)}, ${input.userId}, ${input.connectionId}, ${input.mfa}, ${input.returnHost},
      ${new Date(Date.now() + HANDOFF_TTL_MS)})`;
  await db.exec`DELETE FROM sso_handoffs WHERE expires_at < now() - interval '1 hour'`;
  return code;
}

/** Burn a hand-off code; the person, while the connection is still configured. */
export async function takeHandoff(
  code: string,
): Promise<{ userId: string; mfa: boolean; returnHost: string | null } | null> {
  return db.queryRow<{ userId: string; mfa: boolean; returnHost: string | null }>`
    UPDATE sso_handoffs h SET used_at = now()
    FROM sso_connections c
    WHERE h.code_hash = ${sha(code ?? "")} AND h.used_at IS NULL AND h.expires_at > now()
      AND c.id = h.connection_id AND c.status = 'configured'
    RETURNING h.user_id AS "userId", h.mfa, h.return_host AS "returnHost"`;
}

/** Record that the provider proved a second factor for this session (single sign-on only). */
export async function markProviderMfa(sessionId: string): Promise<void> {
  await db.exec`UPDATE "session" SET "providerMfa" = true WHERE id = ${sessionId}`;
}
