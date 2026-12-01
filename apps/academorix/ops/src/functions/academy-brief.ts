import type { OperatorTenantDetail } from "@academorix/api";

/*
 * The Ops academy page's Assistant brief (ACA-2634, board OpsAcademy): a few lines worked out from
 * this academy's own figures, with up to three suggested next steps. Pure and deterministic: no
 * model is asked, so the brief costs nothing, says nothing it was not told, and reads the same for
 * every operator. A step only opens a tab, drafts an internal note in the note box, or asks
 * Academorix AI for the health summary: nothing is sent or changed until the operator does it.
 */

/** How close a figure is to its allowance. */
export type BriefTone = "ok" | "near" | "over";

/** At this share of an allowance a figure is "near" it (the board's warning). */
export const NEAR_SHARE = 0.8;

/** The tone of `used` against `limit` (no limit is always fine). */
export function toneOf(used: number, limit: number | null | undefined): BriefTone {
  if (limit === null || limit === undefined || limit <= 0) return "ok";
  if (used >= limit) return "over";
  return used / limit >= NEAR_SHARE ? "near" : "ok";
}

/** Days before a trial's end that the brief names it. */
export const TRIAL_ENDS_SOON_DAYS = 7;

const DAY_MS = 86_400_000;

export type BriefFact =
  | { kind: "athletes"; used: number; limit: number; tone: BriefTone }
  | { kind: "aiCredits"; used: number; allowance: number; tone: BriefTone; resetsAt: string }
  | { kind: "texts"; used: number; limit: number; tone: BriefTone; resetsAt: string }
  | { kind: "paymentFailed"; at: string }
  | { kind: "trialEnds"; at: string }
  | { kind: "cancels"; at: string }
  | { kind: "priceHeld"; until: string | null }
  | { kind: "noSafeguardingLead" };

export type BriefNoteTopic = "credits" | "texts" | "payment" | "trial" | "athletes";

export type BriefAction =
  | { kind: "draftNote"; topic: BriefNoteTopic }
  | { kind: "openTab"; tab: "payments" | "subscription" }
  | { kind: "health" };

export interface AcademyBrief {
  /** Nothing in the figures needs a look. */
  healthy: boolean;
  facts: BriefFact[];
  /** At most three, the health summary last. */
  actions: BriefAction[];
}

/** A fact that needs a look (a figure near or over its allowance, or an attention line). */
export function needsLook(f: BriefFact): boolean {
  switch (f.kind) {
    case "athletes":
    case "aiCredits":
    case "texts":
      return f.tone !== "ok";
    case "priceHeld":
      return false;
    default:
      return true;
  }
}

type BriefInput = Pick<
  OperatorTenantDetail,
  "tenant" | "subscription" | "usageCounters" | "billing"
>;

/** The brief of one academy at `now`. */
export function academyBrief(d: BriefInput, now: Date): AcademyBrief {
  const facts: BriefFact[] = [];
  const a = d.tenant;
  const athletes = a.usage.athletes;
  const athleteLimit = a.limits.athletes;
  if (athletes !== null && athleteLimit !== null)
    facts.push({
      kind: "athletes",
      used: athletes,
      limit: athleteLimit,
      tone: toneOf(athletes, athleteLimit),
    });
  const credits = d.usageCounters?.aiCredits;
  if (credits && credits.allowance !== null)
    facts.push({
      kind: "aiCredits",
      used: credits.used,
      allowance: credits.allowance,
      tone: toneOf(credits.used, credits.allowance),
      resetsAt: credits.resetsAt,
    });
  const texts = d.usageCounters?.texts;
  if (texts && !texts.ownAccount && texts.limit !== null)
    facts.push({
      kind: "texts",
      used: texts.used,
      limit: texts.limit,
      tone: toneOf(texts.used, texts.limit),
      resetsAt: texts.resetsAt,
    });
  const sub = d.subscription;
  if (sub?.lastPaymentFailedAt) facts.push({ kind: "paymentFailed", at: sub.lastPaymentFailedAt });
  if (a.planStatus === "trialing" && a.trialEndsAt) {
    const left = Date.parse(a.trialEndsAt) - now.getTime();
    if (left >= 0 && left <= TRIAL_ENDS_SOON_DAYS * DAY_MS)
      facts.push({ kind: "trialEnds", at: a.trialEndsAt });
  }
  if (sub?.cancelAtPeriodEnd && sub.currentPeriodEnd)
    facts.push({ kind: "cancels", at: sub.currentPeriodEnd });
  const price = d.billing?.price;
  if (price?.heldListMinor != null) facts.push({ kind: "priceHeld", until: price.heldUntil });
  if (a.noSafeguardingLead === true) facts.push({ kind: "noSafeguardingLead" });

  const has = (kind: BriefFact["kind"]) => facts.some((f) => f.kind === kind && needsLook(f));
  const actions: BriefAction[] = [];
  // The note drafts the most pressing figure first: money owed, then the trial, then allowances.
  const topic: BriefNoteTopic | null = has("paymentFailed")
    ? "payment"
    : has("trialEnds")
      ? "trial"
      : has("aiCredits")
        ? "credits"
        : has("texts")
          ? "texts"
          : has("athletes")
            ? "athletes"
            : null;
  if (topic) actions.push({ kind: "draftNote", topic });
  if (has("paymentFailed")) actions.push({ kind: "openTab", tab: "payments" });
  else if (has("cancels") || has("trialEnds") || facts.some((f) => f.kind === "priceHeld"))
    actions.push({ kind: "openTab", tab: "subscription" });
  actions.push({ kind: "health" });

  return { healthy: !facts.some(needsLook), facts, actions: actions.slice(-3) };
}
