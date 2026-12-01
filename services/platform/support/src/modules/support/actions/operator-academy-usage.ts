/*
 * The Ops academy page's usage counters and subscription card (ACA-2634, board OpsAcademy): AI
 * credits used and text messages used this month, and the academy's Academorix subscription as
 * billing answered it. Pure, so the shaping is tested without a database: a read that failed comes
 * in as null and leaves its tile or card empty, never the page. Counts, integer minor units and a
 * card's last four only: no member, no message, no address.
 */

/** What ai answered for the academy (`ai.opsAcademyCredits`), as far as the tile needs it. */
export interface AiCreditsSource {
  tokenPriced: boolean;
  used: number;
  allowance: number | null;
  remaining: number | null;
  resetsAt: string;
}

/** What notifications answered (`notifications.opsMessagingUsage`). */
export interface MessagingSource {
  items: readonly { channel: string; used: number; notCounted: number; limit: number | null }[];
  smsAccountModel: string;
}

/** The two usage tiles of the academy page; a tile is null when its source could not be read. */
export interface OperatorUsageCountersWire {
  /** AI credits this month in the unit that applies; `allowance` null = unlimited. */
  aiCredits: {
    tokenPriced: boolean;
    used: number;
    allowance: number | null;
    remaining: number | null;
    resetsAt: string;
  } | null;
  /**
   * Text messages (SMS) sent this month on Academorix's own account that count toward the plan's
   * allowance (`limit` null = unlimited). `ownAccount`: the academy sends on its own provider
   * account, its own bill and never limited, so `used` is 0 and `limit` null.
   */
  texts: {
    used: number;
    limit: number | null;
    ownAccount: boolean;
    resetsAt: string;
  } | null;
}

/** The first instant of the next calendar month in UTC: when this month's texts reset. */
export function nextMonthStart(now: Date): string {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toISOString();
}

/** The academy page's usage tiles from what ai and notifications answered (null = unavailable). */
export function usageCountersOf(
  ai: AiCreditsSource | null,
  messaging: MessagingSource | null,
  now: Date,
): OperatorUsageCountersWire {
  const sms = messaging?.items.find((i) => i.channel === "sms");
  const ownAccount = messaging?.smsAccountModel === "byo";
  return {
    aiCredits: ai
      ? {
          tokenPriced: ai.tokenPriced,
          used: Math.max(0, Math.trunc(ai.used)),
          allowance: ai.allowance,
          remaining: ai.remaining,
          resetsAt: ai.resetsAt,
        }
      : null,
    texts:
      messaging && (sms || ownAccount)
        ? {
            used: ownAccount ? 0 : Math.max(0, Math.trunc(sms?.used ?? 0)),
            limit: ownAccount ? null : (sms?.limit ?? null),
            ownAccount,
            resetsAt: nextMonthStart(now),
          }
        : null,
  };
}
