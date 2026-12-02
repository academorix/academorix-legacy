import { WEBSITE_LOCALE_IDS } from "@academorix/api";
import { toPublicId, uuidv7 } from "@academorix/db";
import { normalizeEmail } from "@academorix/identity";
import { appMeta } from "encore.dev";
import { api, APIError } from "encore.dev/api";
import { warn } from "encore.dev/log";

import { envConfig } from "../../../../../../platform/service-kit/env-config";
import { coded, guard, withCode } from "../../../../../../platform/service-kit/errors";
import {
  clientIp,
  hit,
  type RateLimitRule,
} from "../../../../../../platform/service-kit/rate-limit";
import {
  isOperatorAccount,
  markDeletionRequested,
} from "../../account/actions/account-deletion.action";
import { sendDeletionConfirmMail } from "../../account/services/account-deletion-mail.service";
import { signupAttempts } from "../../../infra/cache";
import { db } from "../../../database/database";
import { failureCode, raceToFloor } from "../functions/equal-timing.function";
import {
  WEB_DELETION_IDENTIFIER_PREFIX,
  WEB_DELETION_LINK_MINUTES,
  WEB_DELETION_TOKEN,
  newWebDeletionToken,
  webDeletionIdentifier,
  webDeletionPageUrl,
} from "./web-deletion-link";

/*
 * Delete an account from the website, without the app (ACA-2557, Legal v2.2 T10: the request
 * pathway the delete-account page promises at academorix.com/legal/delete-account).
 *
 *   POST /identity/deletion-requests          public. The visitor types the address of the account.
 *                                             The SAME answer for every address — an account,
 *                                             none, one already asked for or erased — at the same
 *                                             time (equal-timing.ts), so it can't be used to find
 *                                             accounts. For a live account it emails a single-use
 *                                             link (60 minutes) to that address only.
 *   POST /identity/deletion-requests/confirm  public. The holder of the link presses "Delete my
 *                                             account" on the page it opens (never on the GET, so
 *                                             a mail scanner opening the link deletes nothing).
 *                                             The link is spent; the account is then marked
 *                                             through `markDeletionRequested`, the same step as
 *                                             the app's and the console's `requestDeletion`:
 *                                             every session ends, sign-in stops, the data is
 *                                             erased within 30 days.
 *
 * Proving the inbox is not enough where the app asks for more: an academy owner is refused until
 * ownership is transferred in the console (`owner_must_transfer`), and an Ops operator is sent to
 * the signed-in path with a proved second factor (`operator_must_sign_in`, ACA-2438), so someone
 * holding only an operator's inbox cannot lock the roster out. Neither marks anything.
 *
 * Rate limits (cache, hashed keys): 10 / hour per network and 3 / hour per address for requests;
 * 20 / hour per network for confirms. Both endpoints carry a credential and are `sensitive`.
 */

export const WEB_DELETION_LIMITS = {
  ip: { bucket: "web-deletion-ip", max: 10, windowMs: 3_600_000 },
  email: { bucket: "web-deletion-email", max: 3, windowMs: 3_600_000 },
  confirmIp: { bucket: "web-deletion-confirm-ip", max: 20, windowMs: 3_600_000 },
} as const satisfies Record<string, RateLimitRule>;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** The caller's address for the network limit; null in `encore test`, where calls carry none. */
function callerIp(): string | null {
  const ip = clientIp();
  return ip === "unknown" && appMeta().environment.type === "test" ? null : ip;
}

interface WebDeletionRequest {
  /** The address of the account to delete. */
  email: string;
  /** The site language the visitor asked in: the email and the page it links to use it. */
  locale?: string;
}

export interface WebDeletionRequestResponse {
  status: "link_sent";
}

interface LiveAccount {
  id: string;
  email: string;
  name: string;
  locale: string | null;
}

/** Mint and mail the link for a live, not yet deleted account with this address; nothing otherwise. */
async function sendWebDeletionLink(email: string, locale: string | undefined): Promise<void> {
  const user = await db.queryRow<LiveAccount>`
    SELECT id, email, name, locale FROM "user"
    WHERE email = ${email} AND "deletion_requested_at" IS NULL AND "erased_at" IS NULL`;
  if (!user) return;
  const token = newWebDeletionToken();
  // One live link per account: a new request replaces the one before.
  await db.exec`
    DELETE FROM verification
    WHERE identifier LIKE ${`${WEB_DELETION_IDENTIFIER_PREFIX}%`} AND value = ${user.id}`;
  await db.exec`
    INSERT INTO verification (id, identifier, value, "expiresAt", "createdAt", "updatedAt")
    VALUES (${uuidv7()}, ${webDeletionIdentifier(token)}, ${user.id},
            ${new Date(Date.now() + WEB_DELETION_LINK_MINUTES * 60_000)}, now(), now())`;
  const pageLocale = locale ?? user.locale;
  await sendDeletionConfirmMail(
    user,
    webDeletionPageUrl(envConfig().siteUrl, token, pageLocale, WEBSITE_LOCALE_IDS),
    pageLocale,
    webDeletionIdentifier(token),
  );
}

export const requestWebDeletion = api(
  // Public on purpose: a visitor without the app asking for the deletion link. Same answer for
  // every address; the link goes only to the address of the account.
  {
    expose: true,
    auth: false,
    method: "POST",
    path: "/identity/deletion-requests",
    sensitive: true,
  },
  async (req: WebDeletionRequest): Promise<WebDeletionRequestResponse> =>
    guard(async () => {
      const email = normalizeEmail(req.email ?? "");
      if (!EMAIL.test(email) || email.length > 254)
        throw withCode(
          APIError.invalidArgument("enter a valid email address").withDetails({
            fields: [{ field: "email", message: "Enter a valid email address" }],
          }),
          "identity_enter_valid_email_address",
        );
      const ip = callerIp();
      if (ip) await hit(signupAttempts, WEB_DELETION_LIMITS.ip, ip);
      await hit(signupAttempts, WEB_DELETION_LIMITS.email, email);
      const locale =
        typeof req.locale === "string" && req.locale.length <= 16 ? req.locale : undefined;
      const started = Date.now();
      const work = sendWebDeletionLink(email, locale).catch((e: unknown) => {
        // Never surface a difference between addresses; log a value-free code only.
        warn("web deletion link failed", {
          code: failureCode(e),
          emailDomain: email.split("@")[1] ?? "",
        });
      });
      await raceToFloor(work, started);
      return { status: "link_sent" };
    }),
);

interface ConfirmWebDeletionRequest {
  /** From the emailed link (`/delete-account/<token>`). */
  token: string;
}

/**
 * What the confirm did:
 *   requested             the account is marked for deletion (or already was): sessions ended;
 *   owner_must_transfer   the account owns an academy: transfer ownership in the console first;
 *   operator_must_sign_in an Ops operator: sign in with a second factor and delete it there.
 */
export type WebDeletionOutcome = "requested" | "owner_must_transfer" | "operator_must_sign_in";

export interface ConfirmWebDeletionResponse {
  outcome: WebDeletionOutcome;
}

const linkInvalid = () =>
  coded.invalidArgument("identity_deletion_link_invalid", "this link is invalid or has expired");

export const confirmWebDeletion = api(
  // Public on purpose: the holder of a valid emailed link, signed out by definition.
  {
    expose: true,
    auth: false,
    method: "POST",
    path: "/identity/deletion-requests/confirm",
    sensitive: true,
  },
  async (req: ConfirmWebDeletionRequest): Promise<ConfirmWebDeletionResponse> =>
    guard(async () => {
      const token = (req.token ?? "").trim();
      if (!WEB_DELETION_TOKEN.test(token)) throw linkInvalid();
      const ip = callerIp();
      if (ip) await hit(signupAttempts, WEB_DELETION_LIMITS.confirmIp, ip);
      // Spent in the same statement that reads it: a link works once, even pressed twice at once.
      const spent = await db.queryRow<{ value: string }>`
        DELETE FROM verification
        WHERE identifier = ${webDeletionIdentifier(token)} AND "expiresAt" > now()
        RETURNING value`;
      if (!spent) throw linkInvalid();
      const live = await db.queryRow<{ id: string }>`
        SELECT id FROM "user" WHERE id = ${spent.value} AND "erased_at" IS NULL`;
      if (!live) throw linkInvalid();
      const userID = toPublicId("user", live.id);
      if (await isOperatorAccount(userID)) return { outcome: "operator_must_sign_in" };
      const mark = await markDeletionRequested(userID);
      return { outcome: mark === "owner_must_transfer" ? "owner_must_transfer" : "requested" };
    }),
);
