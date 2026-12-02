import { fromPublicId, toPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { warn } from "encore.dev/log";

import { coded, guard } from "../../../../../service-kit/errors";
import { sendPush } from "../services/channels.service";
import { PushDeviceRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";

/*
 * ACA-2772: the push of a security alert about the person's own account (identity's account-event
 * table, account-events.ts: a password, address, factor or recovery change, a new country). Internal
 * only. No inbox row and no preference (a security alert cannot be turned off), no academy label (the
 * account is the person's, not an academy's). Identity names the academies the person is an active
 * member of; the person's live devices registered in them get ONE push (a device in two academies is
 * pushed once). The words are identity's, value-free: the change and "if this wasn't you", never a
 * code, an address, a device or a place. A dead device is retired like any other push's.
 */

export interface SecurityPushRequest {
  /** `usr_…`: the account the change was made to. */
  userId: string;
  /** The academies the account is an active member of (identity's memberships, never client input). */
  tenantIds: string[];
  title: string;
  body: string;
  /** One per change (identity's claim): travels in the message data as `deliveryId`. */
  idempotencyKey: string;
}

export interface SecurityPushResult {
  status: "sent" | "failed" | "bounced" | "skipped";
  devices: number;
}

const MAX_TENANTS = 50;
const MAX_WORDS = 240;

/** Pure: whether a request is a security push identity may send (shape only). */
export function securityPushValid(req: SecurityPushRequest): boolean {
  return (
    /^usr_[A-Za-z0-9]+$/.test(req.userId) &&
    req.tenantIds.length <= MAX_TENANTS &&
    req.tenantIds.every((t) => /^ten_[A-Za-z0-9]+$/.test(t)) &&
    req.title.trim().length > 0 &&
    req.title.length <= MAX_WORDS &&
    req.body.trim().length > 0 &&
    req.body.length <= MAX_WORDS &&
    /^[A-Za-z0-9:_-]{1,128}$/.test(req.idempotencyKey)
  );
}

export const sendSecurityPush = api(
  { expose: false, method: "POST", path: "/internal/notifications/security-push" },
  async (req: SecurityPushRequest): Promise<SecurityPushResult> =>
    guard(async () => {
      if (!securityPushValid(req))
        throw coded.invalidArgument("notifications_security_push_invalid", "not a security push");
      // The account's id as the rows hold it (decoded and re-encoded: a malformed id throws here).
      const userId = toPublicId("user", fromPublicId("user", req.userId));
      const orm = await getOrm();
      const devices = new Map<string, { tenantId: string; platform: string }>();
      for (const tenantId of new Set(req.tenantIds)) {
        const rows = await withTenant(orm, { tenantID: tenantId }, (em) =>
          em.find(PushDeviceRow, { userId, revokedAt: null }),
        );
        for (const r of rows)
          if (!devices.has(r.token)) devices.set(r.token, { tenantId, platform: r.platform });
      }
      const tokens = [...devices.keys()];
      const out = await sendPush({
        idempotencyKey: req.idempotencyKey,
        tokens,
        title: req.title.trim(),
        body: req.body.trim(),
        data: { kind: "account_change", path: "/me/security", deliveryId: req.idempotencyKey },
      });
      // Retire the devices the provider says are gone, in the academy each was registered in.
      const dead = new Map<string, string[]>();
      for (const token of out.deadTokens) {
        const d = devices.get(token);
        if (d) dead.set(d.tenantId, [...(dead.get(d.tenantId) ?? []), token]);
      }
      for (const [tenantId, gone] of dead)
        await withTenant(orm, { tenantID: tenantId }, async (em) => {
          const rows = await em.find(PushDeviceRow, { token: { $in: gone }, revokedAt: null });
          for (const r of rows) r.revokedAt = new Date();
          await em.flush();
        }).catch((e: unknown) =>
          warn("security push: dead devices not retired", {
            error: e instanceof Error ? e.name : "error",
          }),
        );
      if (out.status !== "sent" && out.status !== "skipped")
        warn("security push not sent", { status: out.status, error: out.error });
      return { status: out.status, devices: tokens.length };
    }),
);
