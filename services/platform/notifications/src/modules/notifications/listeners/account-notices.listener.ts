import {
  closureIntent,
  operatorActionIntent,
  subscriptionPaymentFailedIntent,
  trialEndedIntent,
  type NotificationIntent,
} from "@academorix/domain";
import { warn } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";
import { iam } from "~encore/clients";

import { authAs } from "#lib/synthetic-auth";
import {
  accountNotice,
  tenantErasureRequested,
  type AccountNoticeV1,
  type TenantErasureRequestedV1,
} from "../../../../../identity/tenancy/src/infra/topics";
import { deliverIntent } from "../services/core.service";

/*
 * Account events → intents for an academy's owners and billing managers (notification gaps audit,
 * 2026-11-11): trial ended, the first failed subscription payment, an Academorix operator's trial
 * extension / plan change / credit / go-live (`tenancy.account-notice`), and an academy closure
 * started or cancelled (`tenancy.tenant-erasure-requested`). In-app + email, mandatory account
 * notices. A failed delivery to one person never stops the others, and nothing here fails the
 * event: Pub/Sub retries only what threw.
 */

/** The intents for one account notice (pure; tested). */
export function accountNoticeIntents(m: AccountNoticeV1): NotificationIntent[] {
  return [...new Set(m.recipientUserIds)].map((recipientUserId) => {
    switch (m.kind) {
      case "trial_ended":
        return trialEndedIntent({
          recipientUserId,
          tenantKey: m.tenantId,
          endedAt: m.occurredAt,
        });
      case "payment_failed":
        return subscriptionPaymentFailedIntent({
          recipientUserId,
          unpaidSince: m.dedupeKey.replace(/^payment-failed:/, "") || m.occurredAt,
        });
      default:
        return operatorActionIntent({
          recipientUserId,
          dedupeKey: m.dedupeKey,
          action: m.kind,
          requirement: m.requirement,
          plan: m.plan,
          trialEndsAt: m.trialEndsAt,
          amountMinor: m.amountMinor,
          currency: m.currency,
          at: m.occurredAt,
        });
    }
  });
}

export async function onAccountNotice(m: AccountNoticeV1): Promise<number> {
  if (m.version !== 1) return 0;
  let sent = 0;
  for (const intent of accountNoticeIntents(m)) {
    const r = await deliverIntent(m.tenantId, intent);
    if (!r.duplicate) sent += 1;
  }
  return sent;
}

export const _accountNotices = new Subscription(accountNotice, "notifications-account-notice", {
  handler: async (m) => {
    await onAccountNotice(m);
  },
});

/** Owners and admins of the academy, resolved inside the tenant. */
async function ownersAndAdmins(tenantId: string): Promise<string[]> {
  const authData = authAs({ tenantID: tenantId, name: "Closure notices" });
  const ids = new Set<string>();
  for (const permission of ["settings.ownership.transfer", "iam.grants.manage"]) {
    const { holders } = await iam.permissionHolders({ permission }, { authData });
    for (const h of holders) ids.add(h.userId);
  }
  return [...ids];
}

/** The closure intents for `recipients` (pure; tested). `due` is not a notice: it is the erasure. */
export function closureIntents(
  m: TenantErasureRequestedV1,
  recipients: readonly string[],
): NotificationIntent[] {
  if (m.kind === "due") return [];
  return [...new Set(recipients)].map((recipientUserId) =>
    closureIntent({
      recipientUserId,
      dedupeKey: m.dedupeKey,
      change: m.kind === "requested" ? "started" : "cancelled",
      eraseAfter: m.eraseAfter,
      at: m.occurredAt,
    }),
  );
}

export async function onClosure(m: TenantErasureRequestedV1): Promise<number> {
  if (m.version !== 1 || m.kind === "due") return 0;
  let recipients: string[];
  try {
    recipients = await ownersAndAdmins(m.tenantId);
  } catch (e) {
    warn("closure notice recipients not resolved", {
      error: e instanceof Error ? e.constructor.name : "error",
    });
    throw e; // retried: the academy's owners must hear about a closure
  }
  let sent = 0;
  for (const intent of closureIntents(m, recipients)) {
    const r = await deliverIntent(m.tenantId, intent);
    if (!r.duplicate) sent += 1;
  }
  return sent;
}

export const _closureNotices = new Subscription(
  tenantErasureRequested,
  "notifications-closure-notice",
  {
    handler: async (m) => {
      await onClosure(m);
    },
  },
);
