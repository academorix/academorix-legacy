import type {
  CatalogueOverview,
  CatalogueVersion,
  WebsiteProvider,
  WebsiteStatus,
  WebsiteStatusChip,
  WebsitePromotion,
} from "@academorix/api";

/*
 * Ops > Website > overview (pure): the numbers on each card, worked out from what the endpoints
 * answered. Nothing is invented: a figure the endpoints do not give is not shown (the card says
 * so instead). No React and no words.
 */

export interface PromotionsSummary {
  live: WebsitePromotion[];
  /** The next one to start, by start time. */
  nextScheduled: WebsitePromotion | null;
  /** Waiting for a second operator (`submitted`). */
  waiting: number;
  /** How many of those THIS viewer may approve (the server's `canApprove`). */
  waitingForMe: number;
}

export function promotionsSummary(promotions: readonly WebsitePromotion[]): PromotionsSummary {
  const live = promotions.filter((p) => p.shownState === "live");
  const scheduled = promotions
    .filter((p) => p.shownState === "scheduled" && p.startsAt)
    .sort((a, b) => (a.startsAt ?? "").localeCompare(b.startsAt ?? ""));
  const waitingList = promotions.filter((p) => p.state === "submitted");
  return {
    live,
    nextScheduled: scheduled[0] ?? null,
    waiting: waitingList.length,
    waitingForMe: waitingList.filter((p) => p.canApprove).length,
  };
}

/** Where a promotion shows, in words the card can put a count to. */
export type TargetSummary =
  | { mode: "all" }
  | { mode: "groups" | "paths"; first: string; more: number };

export function targetSummary(p: Pick<WebsitePromotion, "targets">): TargetSummary {
  const t = p.targets;
  if (t.mode === "all") return { mode: "all" };
  const list = t.mode === "groups" ? t.groups : t.paths;
  return { mode: t.mode, first: list[0] ?? "/", more: Math.max(0, list.length - 1) };
}

export interface PricesSummary {
  version: number;
  source: "code" | "record";
  /** The newest version still on its way (a draft, sent for approval, approved or scheduled). */
  pending: CatalogueVersion | null;
  /** The record is not in use yet: prices are read from the code's price book. */
  readOnly: boolean;
}

export function pricesSummary(o: CatalogueOverview): PricesSummary {
  const pending =
    [...o.versions]
      .filter((v) => ["draft", "submitted", "approved", "scheduled"].includes(v.shownState))
      .sort((a, b) => b.version - a.version)[0] ?? null;
  return {
    version: o.inForce.version,
    source: o.inForce.source,
    pending,
    readOnly: !o.flagOn || o.inForce.source === "code",
  };
}

export interface StatusSummary {
  total: number;
  counts: Record<WebsiteStatus, number>;
  last: WebsiteStatusChip | null;
}

export function statusSummary(chips: readonly WebsiteStatusChip[]): StatusSummary {
  const counts: Record<WebsiteStatus, number> = { live: 0, beta_invite: 0, coming: 0 };
  for (const c of chips) counts[c.status] += 1;
  const last =
    [...chips]
      .filter((c) => c.reason || c.changedBy)
      .sort((a, b) => b.changedAt.localeCompare(a.changedAt))[0] ?? null;
  return { total: chips.length, counts, last };
}

export interface ProvidersSummary {
  total: number;
  subprocessors: number;
  /** Providers whose site wording an operator set. */
  wordingOverrides: number;
  last: WebsiteProvider | null;
}

export function providersSummary(providers: readonly WebsiteProvider[]): ProvidersSummary {
  const last =
    [...providers]
      .filter((p) => p.changedAt)
      .sort((a, b) => (b.changedAt ?? "").localeCompare(a.changedAt ?? ""))[0] ?? null;
  return {
    total: providers.length,
    subprocessors: providers.filter((p) => p.subprocessor).length,
    wordingOverrides: providers.filter((p) =>
      Object.values(p.wording).some((w) => Boolean(w?.trim())),
    ).length,
    last,
  };
}

/** The numbers over 999 get a thousands separator in the reader's own language. */
export const countText = (n: number, locale: string): string =>
  new Intl.NumberFormat(locale).format(n);
