/**
 * AI credits (the contract) — services/platform/ai credits ledger (ADR 0038) and the assistant's
 * operator feedback review.
 *
 *   myAiCredits                 the caller's month: used, remaining, cap, allowance, reset date
 *   academyAiCredits            owners / admins: by capability, by member, allowance, limits
 *   setMemberAiCap              an owner sets one member's monthly cap (0 = none, null = academy's)
 *   aiAllowances                owners / admins: the Sidekick and Video Analytics meters
 *   myAiChannelUsage            the caller's month by channel, and their outside-assistant calls
 *   academyAiChannelUsage       owners / admins: the academy's month by channel, outside-assistant
 *                               calls per app, and what sending on chat apps and email cost
 *   aiOperatorSpend             platform operators: credits + provider cost per academy per month
 *   assistantOperatorFeedback   platform operators: thumbs and "wrong" reasons per capability /
 *                               model / price version; draft text only inside a support session
 *
 * Every figure comes from the server's append-only ledger, never from model text, and is a whole
 * number of credits (people never see dollars; operators see provider cost in micro-US$). While
 * `ai.credits.tokenPriced` is off the views answer in the legacy unit (one credit per answer,
 * `tokenPriced: false`) and member caps can't be set.
 */
import type { Iso } from "@academorix/domain";

export interface MyAiCredits {
  /** Credits are priced from tokens (ADR 0038); false = one credit per answer (legacy). */
  tokenPriced: boolean;
  /** The caller's credits this month. */
  used: number;
  /** What the reply line shows: the smaller of the member's and the academy's remaining (null = no limit). */
  remaining: number | null;
  /** The caller's monthly cap (null = none). */
  cap: number | null;
  /** What `remaining` is "of": the member cap when it binds, else the academy's allowance. */
  allowance: number | null;
  /** The caller is at 80% (or more) of their own cap. */
  nearCap: boolean;
  /** When the credits reset (00:00 UTC on the 1st). */
  resetsAt: Iso;
}

export interface AcademyAiCreditMember {
  userId: string;
  /** Read from identity per request, never stored with the credits. */
  name: string;
  credits: number;
  /** The member's cap (null = none). */
  cap: number | null;
  /** True when the cap is this member's own override, not the academy's. */
  override: boolean;
}

export interface AcademyAiCredits {
  tokenPriced: boolean;
  /** YYYY-MM (UTC). */
  month: string;
  resetsAt: Iso;
  /** The academy's credits this month. */
  used: number;
  /** The plan allowance (null = no plan limit). */
  allowance: number | null;
  /** The academy's own monthly cap (null = none). */
  academyCap: number | null;
  /** Purchased credits left. */
  topUpsLeft: number;
  /** Plan left + top-ups, never above the academy cap's room (null = no limit). */
  remaining: number | null;
  /** `ai.credits.memberCap` (0 = none); null while token pricing is off. */
  memberCap: number | null;
  /** This month's credits per capability, most used first. */
  byCapability: readonly { capability: string; credits: number }[];
  byMember: readonly AcademyAiCreditMember[];
}

// --- usage by channel and outside assistants (ACA-2751) ----------------------------------------

/** Where a question was asked: in the app, a chat app, or the morning brief. */
export type AiUsageChannel = "in_app" | "whatsapp" | "telegram" | "email" | "apple" | "brief";

/** One channel's month: questions and credits (the in-app credits, same caps). */
export interface AiChannelUsageLine {
  channel: AiUsageChannel;
  questions: number;
  credits: number;
  /** Members who used it (academy view only; 0 in the person's own). */
  members: number;
}

/** One outside assistant (Claude, ChatGPT, Cursor, Codex …): calls counted, never charged. */
export interface AiOutsideCallLine {
  clientId: string;
  /** The app's public name; null = show the id ("personal_token" = the person's pasted token). */
  clientName: string | null;
  calls: number;
  refused: number;
  /** Members who used it (academy view only; 0 in the person's own). */
  members: number;
}

export interface AiOutsideCalls {
  /** Calls that ran, every app together. They cost no credit: the app's own plan runs the model. */
  calls: number;
  refused: number;
  byClient: readonly AiOutsideCallLine[];
}

/** The caller's own month by channel, and their outside-assistant calls. */
export interface MyAiChannelUsage {
  tokenPriced: boolean;
  /** YYYY-MM (UTC). */
  month: string;
  resetsAt: Iso;
  /** Channels with any use this month (none = nothing to show). */
  byChannel: readonly AiChannelUsageLine[];
  outside: AiOutsideCalls;
}

/** What one kind of message cost the platform this month. */
export interface AiChannelCostLine {
  channel: "whatsapp" | "telegram" | "email" | "apple";
  /** `session` (WhatsApp, inside the 24-hour window), `utility_template` (outside it) or `message`. */
  kind: "session" | "utility_template" | "message";
  messages: number;
  /** Integer minor units of the view's currency; show with `formatMoney`. */
  amountMinor: number;
}

export interface AiChannelCosts {
  /** ISO 4217 ("USD": the providers bill in US dollars). */
  currency: string;
  totalMinor: number;
  /** The price table sends are recorded with now. */
  priceVersion: string;
  lines: readonly AiChannelCostLine[];
}

/** The academy's month by channel (owners / admins), with what sending cost. */
export interface AcademyAiChannelUsage {
  tokenPriced: boolean;
  month: string;
  resetsAt: Iso;
  byChannel: readonly AiChannelUsageLine[];
  outside: AiOutsideCalls;
  messageCosts: AiChannelCosts;
}

export interface SetMemberAiCapInput {
  idempotencyKey: string;
  userId: string;
  /** Credits per month for this member; 0 = no cap; null = back to the academy's cap. */
  cap: number | null;
}

export interface MemberAiCap {
  userId: string;
  /** The member's own cap (null = the academy's applies). */
  cap: number | null;
}

export interface AiSpendRow {
  tenantId: string;
  /** The academy's name. */
  name: string;
  /** YYYY-MM (UTC). */
  month: string;
  /** Credits charged to the academy (answered rows). */
  credits: number;
  /** Provider cost in micro-US$ (1,000,000 = US$1), every outcome. */
  costMicros: number;
  calls: number;
}

/** One month across every academy (ACA-2268, A1 piece 5). Money in micro-US$. */
export interface AiSpendMonth {
  /** YYYY-MM (UTC). */
  month: string;
  calls: number;
  credits: number;
  costMicros: number;
  /** What one credit cost the platform, micro-US$; null when no credit was charged. */
  costPerCreditMicros: number | null;
  /** Provider cost of calls made for no academy (Ops assist, public help), micro-US$. */
  platformCostMicros: number;
}

/**
 * The platform's own spend limits read now (ACA-1400, AI-D15): the owner's monthly ceiling against
 * this month's spend, the operator alerts sent, and the public help chat's daily cap. Micro-US$.
 */
export interface AiPlatformBudget {
  /** This month, YYYY-MM (UTC). */
  month: string;
  /** The monthly ceiling; 0 = no ceiling. */
  capMicros: number;
  /** This month's provider cost so far: every academy and both platform buckets. */
  spendMicros: number;
  /** Whole percent of the ceiling used (rounded down); null when there is no ceiling. */
  percent: number | null;
  /** Every new AI question is refused until the 1st (UTC). */
  reached: boolean;
  /** Operator alerts already sent this month (80, 100). */
  alertsSent: readonly number[];
  /** The public help chat's daily cap; 0 = no public question reaches a model. */
  publicDailyCapMicros: number;
  /** Today's (UTC) public help chat spend. */
  publicTodayMicros: number;
}

export interface AiSpend {
  months: readonly string[];
  rows: readonly AiSpendRow[];
  /** Every month in `months`, newest first. */
  totals: readonly AiSpendMonth[];
  /** The platform block: the cap reading (ACA-1400). */
  platform: AiPlatformBudget;
}

export interface AiFeedbackGroup {
  capability: string;
  model: string;
  /** The price table the answers were charged with (null before ADR 0038). */
  priceVersion: string | null;
  drafts: number;
  /** Drafts the output checks held. */
  held: number;
  /** Thumbs up. */
  up: number;
  /** Thumbs down, any reason. */
  down: number;
  reasons: { wrong: number; notNeeded: number; tone: number };
}

export interface AiFeedbackSample {
  draftId: string;
  capability: string;
  model: string;
  verdict: string;
  note: string;
  /** The draft text ('' when it was held). */
  text: string;
  createdAt: Iso;
}

export interface AiOperatorFeedback {
  days: number;
  /** "operator" = counts across academies; "session" = one academy inside a support session. */
  view: "operator" | "session";
  groups: readonly AiFeedbackGroup[];
  /** Rated-down drafts with text: inside a support session only. */
  samples: readonly AiFeedbackSample[];
}

/** The credit figures a chat `done` frame and a run result carry (token pricing on only). */
export interface AiTurnCredits {
  /** This answer's credits. */
  credits?: number | null;
  /** What the person has left this month (null = no limit). */
  remaining?: number | null;
  /** What `remaining` is "of". */
  allowance?: number | null;
  /** The person is at 80% of their own cap: show a line under the reply. */
  nearCap?: boolean;
}

/** Operator assist (phase 4, `ai.operator.assist`): a support request's triage suggestion. */
export type OperatorTriageCategory =
  | "billing"
  | "access"
  | "bug"
  | "data"
  | "how_to"
  | "feature_request"
  | "other";
export type OperatorTriagePriority = "low" | "normal" | "high" | "urgent";

export interface OperatorTicketTriage {
  category: OperatorTriageCategory;
  priority: OperatorTriagePriority;
  /** A draft the operator edits before replying; empty when the model gave none. */
  reply: string;
  /** False when the model's answer was unusable and the defaults were used. */
  parsed: boolean;
  model: string;
  aiGenerated: boolean;
}

/** Operator assist: one academy's health summary from its roll-up counts only. */
export interface OperatorAcademyAiHealth {
  summary: string;
  counts: {
    activeAthletes: number;
    overdueInvoices: number;
    /** Integer minor units in `currency`. */
    overdueMinor: number;
    collected30dMinor: number;
    currency: string;
    refreshedAt: string | null;
  };
  model: string;
  aiGenerated: boolean;
}

/** The Ops assistant (ACA-1048): the actions it may suggest (one operator endpoint each). */
export type OperatorAssistActionKind = "note" | "trial" | "plan" | "suspend" | "reinstate" | "live";

/**
 * One suggested operator action. Nothing has run: the page shows it as a confirm card and only
 * the operator's press runs it, through the action's own endpoint (reason, roster capability,
 * step-up, audit).
 */
export interface OperatorAssistSuggestion {
  kind: OperatorAssistActionKind;
  /** The academy the operator chose on the page (never one the model named). */
  academyId: string;
  /** `trial`: days to add (1–90); otherwise null. */
  days: number | null;
  /** `plan`: a listed plan id; otherwise null. */
  plan: string | null;
  /** `note`: the note text; otherwise null. */
  note: string | null;
  /** A draft reason the operator edits before confirming (10–500 characters on confirm). */
  reason: string;
}

/** The Ops assistant's answer: a short reply and at most three suggestions. */
export interface OperatorAssistantAnswer {
  reply: string;
  suggestions: OperatorAssistSuggestion[];
  /** Suggestions dropped as not allowed for this operator, not valid or not sensible now. */
  dropped: number;
  /** False when the model's answer was unusable (the words are shown, with no action). */
  parsed: boolean;
  /** The academy the suggestions apply to, or null when none was chosen. */
  academy: { id: string; name: string } | null;
  model: string;
  aiGenerated: boolean;
}

/**
 * Settings → AI's Sidekick meter (owner decision 2026-11-12): the academy's token-priced credits
 * this month. Whole credits, never money.
 */
export interface SidekickMeter {
  used: number;
  /**
   * The plan's credits a month (trial 300, Starter 500, Pro 1,000, Business 2,000, Enterprise
   * 6,000+; a subscription pinned before price-book version 4 keeps 3,000 / 10,000+), raised by a
   * contract figure; null = no plan limit.
   */
  allowance: number | null;
  /** The academy's own monthly cap (null = none). */
  academyCap: number | null;
  /** Purchased credits left. */
  packsLeft: number;
  /** Plan left + packs, never above the academy cap's room (null = no limit). */
  remaining: number | null;
}

/** Settings → AI's Video Analytics meter: the academy's videos this month. */
export interface VideoMeter {
  /** Videos counted this month (running or finished jobs). */
  used: number;
  /** Of `used`, videos of jobs still running. */
  reserved: number;
  /**
   * The plan's videos a month, 2 hours of footage each (trial 1, Starter 1, Pro 2, Business 4,
   * Enterprise 12+; a subscription pinned before price-book version 4 keeps 6 / 20+).
   */
  allowance: number;
  /** The academy's own cap (null = none). */
  academyCap: number | null;
  /** Purchased videos left. */
  packsLeft: number;
  remaining: number;
  /** Footage minutes one video covers (longer footage counts as more videos). */
  minutesPerVideo: number;
}

/** The two AI allowances this month (owners / admins). A pool switched off is null. */
export interface AiAllowances {
  /** YYYY-MM (UTC). */
  month: string;
  /** When both reset (00:00 UTC on the 1st); nothing rolls over. */
  resetsAt: Iso;
  sidekick: SidekickMeter | null;
  video: VideoMeter | null;
}

export interface AiCreditsApi {
  /** The academy's two AI allowances this month: Sidekick credits and Video Analytics videos. */
  aiAllowances(): Promise<AiAllowances>;
  /** The caller's AI credits this month (every member). */
  myAiCredits(): Promise<MyAiCredits>;
  /** The academy's AI credits: by feature, by member, limits (owners / admins). */
  academyAiCredits(): Promise<AcademyAiCredits>;
  /** The caller's month by channel and their outside-assistant calls (every member; ACA-2751). */
  myAiChannelUsage(): Promise<MyAiChannelUsage>;
  /** The academy's month by channel, outside-assistant calls and message costs (owners / admins). */
  academyAiChannelUsage(): Promise<AcademyAiChannelUsage>;
  /** Set one member's monthly cap (settings.tenant.edit; token pricing on). */
  setMemberAiCap(input: SetMemberAiCapInput): Promise<MemberAiCap>;
  /** Platform operators: AI credits and provider cost per academy per month (1–13 months). */
  aiOperatorSpend(q?: { months?: number }): Promise<AiSpend>;
  /** Platform operators: AI feedback per capability / model / price version (1–90 days). */
  assistantOperatorFeedback(q?: { days?: number }): Promise<AiOperatorFeedback>;
  /** Platform operators (roster `support`): AI triage of one support request; nothing is sent. */
  operatorTicketAiTriage(input: { id: string }): Promise<OperatorTicketTriage>;
  /** Platform operators: an AI summary of one academy's roll-up counts. */
  operatorAcademyAiHealth(input: { id: string }): Promise<OperatorAcademyAiHealth>;
  /**
   * Platform operators: ask the Ops assistant (ACA-1048). It only suggests actions the caller's
   * roster capabilities cover, for the academy chosen (`academyId`); nothing runs here.
   */
  operatorAssistant(input: {
    question: string;
    academyId?: string;
    /** ACA-2446: the last question and the reply shown, for a follow-up (quoted context only). */
    previous?: { question: string; reply: string };
  }): Promise<OperatorAssistantAnswer>;
}
