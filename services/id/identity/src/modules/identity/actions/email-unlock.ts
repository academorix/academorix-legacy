import { randomBytes } from "node:crypto";

import { fromPublicId } from "@academorix/db";
import { emailLocale } from "@academorix/emails";
import { currentRequest } from "encore.dev";
import { warn } from "encore.dev/log";
import { notifications } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { clientIp } from "../../../../../../platform/service-kit/rate-limit";
import { recordAuditWithClient } from "../functions/audit-publish.function";
import { stepUpCodes } from "../../../infra/cache";
import { db } from "../../../database/database";
import {
  clientHash,
  emailUnlockInboxCopy,
  linkIdHash,
  signWasntMeToken,
  WASNT_ME_TTL_SECONDS,
  wasntMePath,
  type EmailUnlockSurface,
} from "./email-unlock-rule";
import { consolePage, sendAuthEmail } from "../services/mailer.service";
import { authSecret } from "../services/secrets.service";
import { recordSecurityEvent } from "../../security/services/security-events-store.service";
import { revokeTokensBefore } from "./token-revocation";

/*
 * The email-unlock notice (ACA-2901 f4, CTO 30 Nov; behind `identity.emailStepUpForEnrolled`,
 * off in production, except the lock screen's escape of a passkey-only member, CTO ruling 30 Nov,
 * which is always noted and carries "This wasn't me" only while the flag is on). When a member who
 * has a passkey or an authenticator app unlocks the idle lock, or passes a "Confirm it's you", with
 * the code mailed to their own address (step-up.ts), this module, best effort and after the unlock
 * itself:
 *
 *   1. records a security event and, in the active academy's log, an audit line: the actor, the
 *      factor `email_code`, the surface (idle lock or step-up), and the IP and user agent as salted
 *      hashes (`ipHash` / `uaHash`). Ids and words only;
 *   2. while the flag is on (`wasntMe`), mints a signed, single-use, time-limited "This wasn't me"
 *      link (email-unlock-rule.ts); the server keeps only the SHA-256 of its random id
 *      (`wasnt_me_links`, migration 42);
 *   3. mails the member (`email-unlocked`, Academorix-framed like every security mail), with the
 *      link when there is one, when the address is verified;
 *   4. puts the same notice in the member's inbox in the active academy (`account.email_unlock`,
 *      in-app only: the email above is the mail), with the link as the notice's own page.
 *
 * The link opens the console's `/security/wasnt-me`, which needs the member signed in and a fresh
 * second factor (a sign-in with a factor, or a step-up), then calls `POST /identity/me/wasnt-me`
 * (wasnt-me.ts): every session of the member ends. A failure here never fails the unlock; it is
 * logged without a value. Nothing names a child, an academy or a device.
 */

/** A per-process key for local runs and tests (no Better Auth secret there). */
let localKey: Buffer | null = null;

/** The key the link and the hashes are made with: the Better Auth secret, or a per-process one locally. */
export function emailUnlockKey(): string | Buffer {
  const s = authSecret();
  if (s) return s;
  localKey ??= randomBytes(32);
  return localKey;
}

/** One header of the current API call, or null. */
function requestHeader(name: string): string | null {
  const req = currentRequest();
  if (!req || req.type !== "api-call") return null;
  const v = req.headers[name];
  return (Array.isArray(v) ? v[0] : v) ?? null;
}

/** The caller's IP and user agent as salted hashes, for an audit line (a fixed salt only locally). */
export function clientHashes(): { ipHash: string | null; uaHash: string | null } {
  const key = authSecret() ?? "academorix-local-audit-salt";
  let ip: string | null = null;
  try {
    ip = clientIp();
  } catch {
    ip = null;
  }
  return {
    ipHash: clientHash("ip", ip, key),
    uaHash: clientHash("ua", requestHeader("user-agent"), key),
  };
}

const rootOf = (a: { grantedPaths: string[] }) => a.grantedPaths[0]?.split(".")[0] ?? "root";

/** The result, for tests: which parts ran. */
export interface EmailUnlockNoteResult {
  audited: boolean;
  mailed: boolean;
  inbox: boolean;
}

/**
 * Note one email unlock (see the header). Called by step-up.ts only when
 * `emailUnlockNoticeDue` says so; never throws.
 */
export async function noteEmailUnlock(
  a: AuthData,
  n: { at: string; surface: EmailUnlockSurface; wasntMe?: boolean },
): Promise<EmailUnlockNoteResult> {
  const out: EmailUnlockNoteResult = { audited: false, mailed: false, inbox: false };
  try {
    const uid = fromPublicId("user", a.userID);
    const client = clientHashes();
    await recordSecurityEvent({
      action: "step_up.email_code_used",
      actorId: a.userID,
      realm: a.realm ?? null,
      details: { factor: "email_code", surface: n.surface },
    });
    if (a.tenantID) {
      try {
        await recordAuditWithClient(
          a,
          a.tenantID,
          {
            action: "step_up.email_code_used",
            scopePath: rootOf(a),
            target: { type: "user", id: a.userID, label: "email_code" },
            changes: [
              { field: "factor", after: "email_code", class: "internal" },
              { field: "surface", after: n.surface, class: "internal" },
            ],
            dedupeKey: `step_up.email_code_used:${a.userID}:${n.at}`,
          },
          client,
        );
        out.audited = true;
      } catch (e) {
        warn("email unlock: audit line not recorded", { error: errorName(e) });
      }
    }

    // The link (only while the flag is on: its endpoint answers only then): a random id (only its
    // hash is stored), the member and the expiry, signed.
    let path: string | null = null;
    if (n.wasntMe !== false) {
      const linkId = randomBytes(32).toString("base64url");
      const expiresAt = Math.floor(Date.now() / 1000) + WASNT_ME_TTL_SECONDS;
      await db.exec`
        INSERT INTO wasnt_me_links (id, user_id, surface, expires_at)
        VALUES (${linkIdHash(linkId)}, ${uid}, ${n.surface}, to_timestamp(${expiresAt}))`;
      await db.exec`DELETE FROM wasnt_me_links WHERE expires_at < now() - interval '30 days'`;
      const token = signWasntMeToken({ linkId, userId: a.userID, expiresAt }, emailUnlockKey());
      path = wasntMePath(token);
    }

    const user = await db.queryRow<{
      email: string;
      name: string;
      locale: string | null;
      verified: boolean;
    }>`SELECT email, name, locale, "emailVerified" AS verified FROM "user" WHERE id = ${uid}`;
    if (user?.verified) {
      // The mailer never throws for a delivery problem (it logs the address's domain only).
      await sendAuthEmail({
        kind: "email_unlock",
        to: user.email,
        surface: n.surface,
        at: new Date(n.at),
        url: path ? consolePage(path) : null,
        firstName: user.name.trim().split(/\s+/)[0] || null,
        locale: user.locale,
      });
      out.mailed = true;
    }

    // The inbox of the academy this session is in (tenant from the caller, never a parameter).
    if (a.tenantID) {
      const words = emailUnlockInboxCopy(emailLocale(user?.locale));
      try {
        await notifications.emitIntents({
          intents: [
            {
              category: "account",
              kind: "email_unlock",
              dedupeKey: `email_unlock:${a.userID}:${n.at}`,
              recipientUserId: a.userID,
              athleteId: null,
              title: words.title,
              body: words.body,
              createdAt: n.at,
              channels: ["in_app"],
              data: path
                ? { at: n.at, surface: n.surface, link: path }
                : { at: n.at, surface: n.surface },
            },
          ],
        });
        out.inbox = true;
      } catch (e) {
        warn("email unlock: inbox notice not delivered", { error: errorName(e) });
      }
    }
  } catch (e) {
    warn("email unlock: notice not sent", { error: errorName(e) });
  }
  return out;
}

/**
 * End every session of one member: the browser, phone and desktop sessions and the session
 * tokens the apps refresh their short-lived JWTs with (Better Auth's `session` rows; there is no
 * other refresh token), and their pending emailed step-up code. The same DELETE the console's
 * "Sign out everywhere" (Better Auth `/revoke-sessions`) and the operator factor reset run, by the
 * member's id only: another member, in this academy or another, is never touched.
 * The member's revoked-before stamp moves first (token-revocation.ts, ACA-2919): every token
 * issued before now, a JWT included, is refused within 5 s even if the DELETE fails half-way.
 * Returns how many sessions ended.
 */
export async function endEverySession(userId: string): Promise<number> {
  const uid = fromPublicId("user", userId);
  await revokeTokensBefore({ userId, cause: "wasnt_me" });
  const ended = await db.queryRow<{ n: number }>`
    WITH d AS (DELETE FROM "session" WHERE "userId" = ${uid} RETURNING 1)
    SELECT count(*)::int AS n FROM d`;
  await stepUpCodes.delete({ user: userId }).catch(() => undefined);
  return ended?.n ?? 0;
}

const errorName = (e: unknown) => (e instanceof Error ? e.name : "error");
