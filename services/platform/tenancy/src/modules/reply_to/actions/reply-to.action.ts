import { createHash } from "node:crypto";

import { localDevOnly } from "@academorix/backend-kit/dev-only";
import { withGlobal } from "@academorix/db";
import { emailLocale, renderEmail } from "@academorix/emails";
import { appMeta } from "encore.dev";
import { api, APIError, type Header } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";
import { notifications, settings } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { can, requirePermission, tenantCaller } from "#lib/authz";
import { coded, guard, withCode } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { settingsChanged } from "../../../../../settings/src/infra/topics";
import { recordAudit } from "../../tenancy/functions/audit-publish.function";
import { forgetBranding } from "../../tenancy/actions/branding.action";
import { sanitiseReplyTo } from "../../tenancy/functions/branding-name.function";
import { idempotencyStore } from "../../../infra/cache";
import { TenantRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import {
  CODE_TTL_MINUTES,
  normaliseCode,
  replyToState,
  type ReplyToStatus,
} from "../functions/reply-to-rules.function";
import {
  clearReplyTo,
  confirmReplyToCode,
  issueReplyToCode,
  replyToRow,
  type IssueResult,
} from "../services/reply-to-store.service";

/*
 * Reply-To verification (spec 057 §4.3, V.7; row 15.20).
 *
 *   GET  /tenancy/branding/reply-to           where the academy's Reply-To stands
 *   POST /tenancy/branding/reply-to/code      mail a new code to the saved address
 *   POST /tenancy/branding/reply-to/confirm   enter the code
 *
 * The address itself is the settings key `branding.email.replyTo` (settings service). Saving it
 * publishes `settings-changed`; the subscription below then mails a six-digit code to the new
 * address in an Academorix-framed mail (never the academy's frame: the academy hasn't proved the
 * mailbox yet) and keeps the address `pending`. `brandingFor` returns the Reply-To only once the
 * code was entered for that same address, so academy mail never carries an unproved Reply-To.
 * Changing the address drops the verification; clearing it forgets the address.
 *
 * The code works once, for 15 minutes, with 5 wrong tries; an academy can have 5 codes mailed
 * an hour, 60 s apart when asked for by hand. Managing needs `settings.tenant.edit`; a manual
 * send and the verification are audited without the address or the code. The code is never
 * logged, stored (only its salted hash) or returned — except by the local-only dev endpoint,
 * because local runs send no mail.
 */

const KEY = "branding.email.replyTo";

export interface ReplyToVerificationView {
  /** The saved address; null when none is saved or the caller can't manage branding. */
  address: string | null;
  /** none = no address saved; pending = saved, not proved yet; verified = on academy mail. */
  status: ReplyToStatus;
  /** When the code that can still be entered was mailed; null = no such code. */
  codeSentAt: string | null;
  /** When that code stops working; null = there is no usable code, send a new one. */
  codeExpiresAt: string | null;
  /** Wrong tries left on that code (0 without one). */
  attemptsLeft: number;
  /** When a new code can be sent; null = now. */
  resendAvailableAt: string | null;
  verifiedAt: string | null;
  /** Minutes a code works, for the screen's copy. */
  codeTtlMinutes: number;
  canManage: boolean;
}

const rootOf = (a: AuthData) => a.grantedPaths[0]?.split(".")[0] ?? null;
const iso = (d: Date | null) => (d ? d.toISOString() : null);

/** The academy's saved Reply-To, sanitised; null = none (or unusable). */
async function savedReplyTo(tenantId: string): Promise<string | null> {
  const { entries } = await settings.tenantValuesInternal({ tenantId, prefix: "branding." });
  const v = entries.find((e) => e.key === KEY)?.value;
  return sanitiseReplyTo(typeof v === "string" ? v : "");
}

async function viewFor(
  a: AuthData & { tenantID: string },
  canManage: boolean,
): Promise<ReplyToVerificationView> {
  const [address, row] = await Promise.all([savedReplyTo(a.tenantID), replyToRow(a.tenantID)]);
  const s = replyToState(address, row, new Date());
  return {
    address: canManage ? address : null,
    status: s.status,
    codeSentAt: canManage ? iso(s.codeSentAt) : null,
    codeExpiresAt: canManage ? iso(s.codeExpiresAt) : null,
    attemptsLeft: canManage ? s.attemptsLeft : 0,
    resendAvailableAt: canManage ? iso(s.resendAvailableAt) : null,
    verifiedAt: iso(s.verifiedAt),
    codeTtlMinutes: CODE_TTL_MINUTES,
    canManage,
  };
}

/** LOCAL ONLY: the last code per academy, because a local run delivers no mail. */
const devCodes = new Map<string, string>();

/**
 * Mail the code. Never throws for a delivery problem: the member can ask for a new code.
 * The local dev store gets the code only once the mail has been handed over (or failed): whoever
 * reads it can count on the code's mail being done, so it can't land in a later step (a test's
 * email fake, a local inbox read) after the code was already used.
 */
async function mailCode(tenantId: string, address: string, code: string, salt: string) {
  try {
    const t = await withGlobal(await getOrm(), (em) =>
      em.findOne(TenantRow, { id: tenantId as never }),
    );
    const mail = await renderEmail("one-time-code", {
      code,
      expiresInMinutes: CODE_TTL_MINUTES,
      replyToFor: t?.name ?? null,
      locale: emailLocale(t?.defaultLocale),
    });
    await notifications.sendTransactionalEmail({
      to: address,
      ...mail,
      // The salt is new per code, so a provider retry of this mail dedupes and a new code doesn't.
      idempotencyKey: createHash("sha256").update(`reply-to:${tenantId}:${salt}`).digest("hex"),
    });
  } catch (e) {
    // Never the address or the code.
    warn("tenancy: reply-to code not delivered", {
      tenantId,
      error: e instanceof Error ? e.message : "unknown",
    });
  }
  if (localDevOnly(appMeta().environment)) devCodes.set(tenantId, code);
}

/**
 * Bring the verification in line with the saved setting: a new address gets a code mailed, a
 * cleared one is forgotten, the same address is left alone. Exported for tests.
 */
export async function syncReplyTo(tenantId: string): Promise<IssueResult | { kind: "cleared" }> {
  const address = await savedReplyTo(tenantId);
  if (!address) {
    if (await clearReplyTo(tenantId)) await forgetBranding(tenantId);
    return { kind: "cleared" };
  }
  const r = await issueReplyToCode(tenantId, address, "save", null);
  if (r.kind === "issued") await mailCode(tenantId, address, r.code, r.salt);
  if (r.kind !== "unchanged") await forgetBranding(tenantId);
  return r;
}

export const _replyToOnSettingsChanged = new Subscription(settingsChanged, "reply-to-verify", {
  handler: async (msg) => {
    if (msg.tenantId && msg.scope === "tenant" && msg.key === KEY) await syncReplyTo(msg.tenantId);
  },
});

/** `GET /tenancy/branding/reply-to` — any member reads the status; only managers the address. */
export const replyToVerification = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/tenancy/branding/reply-to" },
  async (): Promise<ReplyToVerificationView> =>
    guard(async () => {
      const a = tenantCaller();
      return viewFor(a, can(a, "settings.tenant.edit", rootOf(a)));
    }),
);

function manager() {
  const a = tenantCaller();
  requirePermission(a, "settings.tenant.edit", rootOf(a));
  return a;
}

const target = (a: AuthData) => ({
  type: "settings",
  id: `${a.tenantID}:${KEY}`,
  label: "Reply-To address",
});

/** `POST /tenancy/branding/reply-to/code` — mail a new code to the saved address. */
export const sendReplyToCode = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/tenancy/branding/reply-to/code",
  },
  async (req: { idempotencyKey: Header<"Idempotency-Key"> }): Promise<ReplyToVerificationView> =>
    guard(async () => {
      const a = manager();
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "sendReplyToCode",
          key: req.idempotencyKey,
        },
        async () => {
          const address = await savedReplyTo(a.tenantID);
          if (!address)
            throw withCode(
              APIError.failedPrecondition("Save a Reply-To address first").withDetails({
                fields: [{ field: "address", message: "none" }],
              }),
              "tenancy_save_reply_to_address_first",
            );
          const r = await issueReplyToCode(a.tenantID, address, "manual", a.userID);
          if (r.kind === "wait")
            throw withCode(
              APIError.resourceExhausted(
                "A code was sent a moment ago. Wait before asking for another.",
              ).withDetails({ fields: [{ field: "code", message: "wait" }] }),
              "tenancy_code_was_sent_moment_ago_wait",
            );
          if (r.kind === "issued") {
            await mailCode(a.tenantID, address, r.code, r.salt);
            await forgetBranding(a.tenantID);
            await recordAudit(a, a.tenantID, {
              action: "branding_reply_to.code_sent",
              scopePath: rootOf(a) ?? "root",
              target: target(a),
              idempotencyKey: req.idempotencyKey,
            });
          }
          return viewFor(a, true);
        },
      );
    }),
);

/** `POST /tenancy/branding/reply-to/confirm` — enter the mailed code. */
export const confirmReplyTo = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/tenancy/branding/reply-to/confirm",
    sensitive: true,
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    /** The six digits from the mail (spaces and dashes are ignored). */
    code: string;
  }): Promise<ReplyToVerificationView> =>
    guard(async () => {
      const a = manager();
      const code = normaliseCode(req.code);
      if (!code)
        throw withCode(
          APIError.invalidArgument("Enter the 6-digit code from the email").withDetails({
            fields: [{ field: "code", message: "format" }],
          }),
          "tenancy_enter_6_digit_code_from_email",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "confirmReplyTo",
          key: req.idempotencyKey,
        },
        async () => {
          const address = await savedReplyTo(a.tenantID);
          const r = address
            ? await confirmReplyToCode(a.tenantID, address, code, a.userID)
            : ({ kind: "nothing" } as const);
          if (r.kind === "nothing")
            throw coded.failedPrecondition(
              "tenancy_no_reply_to_address_is_waiting",
              "No Reply-To address is waiting for a code",
            );
          if (r.kind === "expired")
            throw withCode(
              APIError.failedPrecondition("That code no longer works. Send a new one.").withDetails(
                { fields: [{ field: "code", message: "expired" }] },
              ),
              "tenancy_that_code_no_longer_works_send",
            );
          if (r.kind === "mismatch")
            throw withCode(
              APIError.invalidArgument("That code isn't right").withDetails({
                fields: [{ field: "code", message: r.attemptsLeft > 0 ? "mismatch" : "expired" }],
              }),
              "tenancy_that_code_is_not_right",
            );
          if (r.first) {
            await forgetBranding(a.tenantID);
            await recordAudit(a, a.tenantID, {
              action: "branding_reply_to.verified",
              scopePath: rootOf(a) ?? "root",
              target: target(a),
              idempotencyKey: req.idempotencyKey,
            });
          }
          return viewFor(a, true);
        },
      );
    }),
);

/**
 * `GET /dev/tenancy/reply-to-code` — LOCAL ONLY (not_found anywhere else): the last code mailed
 * for the caller's academy, since a local run delivers no mail. Managers only.
 */
export const devReplyToCode = api(
  { expose: true, auth: true, method: "GET", path: "/dev/tenancy/reply-to-code", sensitive: true },
  async (): Promise<{ code: string | null }> =>
    guard(async () => {
      if (!localDevOnly(appMeta().environment))
        throw coded.notFound("tenancy_not_found", "not found");
      const a = manager();
      return { code: devCodes.get(a.tenantID) ?? null };
    }),
);
