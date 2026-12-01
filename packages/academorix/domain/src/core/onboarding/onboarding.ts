import { taxRegimeFor, type TaxRegime } from "../commerce/tax";
import {
  DEFAULT_QUIET_HOURS,
  type NotificationCategory,
  type NotificationChannel,
} from "../comms/notifications";
import { capitalOf } from "../platform/cities";
import type { Role } from "../people/people";
import type { SignupCountry } from "../platform/signup";
import type { SportKey } from "../sports/sports";

/*
 * Onboarding (spec 045) — the coded journeys and their pure rules, shared by
 * `services/academorix/onboarding`, `@academorix/api` and both apps. No I/O here.
 *
 *   personal  every member, first sign-in, any surface: language → appearance →
 *             notifications → preferences → security → (celebration)
 *   academy   the founder after sign-up, console only — the one journey (owner asks
 *             2026-10-17 §5): security → plan → profile (with language and appearance) →
 *             sports → branding → structure → staff → fees → sample → (finish page)
 *   arrival   every member after the personal journey, mobile only (spec 057 §6.3): profile,
 *             then the persona steps their roles call for (children, athlete, roster, frontDesk)
 *
 * A Journey Run moves forward only: `completed ∪ skipped` grows, the status goes
 * not_started → in_progress → complete, and completing or skipping the last step completes the
 * run exactly once (Property 3). The Draft is the current step's unsaved answers; on resume the
 * newer of the device copy and the server copy wins (Property 2).
 */

export type JourneyId = "personal" | "academy" | "arrival";
export const JOURNEYS: readonly JourneyId[] = ["personal", "academy", "arrival"];
export const isJourneyId = (v: unknown): v is JourneyId => JOURNEYS.some((j) => j === v);

export const PERSONAL_STEPS = [
  "language",
  "appearance",
  "notifications",
  "preferences",
  "security",
  "tour",
] as const;
export type PersonalStepId = (typeof PERSONAL_STEPS)[number];

/**
 * The essentials, in dependency order: security first (a passkey / 2FA guards the money moments
 * later in the journey), the plan the founder came for, then sports before structure (teams need
 * a sport), structure before staff (a coach is invited to teams), fees after the country is known.
 * The founder's personal preferences fold into `profile`; their personal run never auto-opens.
 */
export const ACADEMY_STEPS = [
  "security",
  "plan",
  "profile",
  "sports",
  "branding",
  "structure",
  "staff",
  "fees",
  "sample",
] as const;
export type AcademyStepId = (typeof ACADEMY_STEPS)[number];

/** Spec 057 §6.3 (V.35–V.39): profile for everyone, then one step per persona the member holds. */
export const ARRIVAL_STEPS = ["profile", "children", "athlete", "roster", "frontDesk"] as const;
export type ArrivalStepId = (typeof ARRIVAL_STEPS)[number];

export type StepId = PersonalStepId | AcademyStepId | ArrivalStepId;

export const JOURNEY_STEPS: Readonly<Record<JourneyId, readonly StepId[]>> = {
  personal: PERSONAL_STEPS,
  academy: ACADEMY_STEPS,
  arrival: ARRIVAL_STEPS,
};

/**
 * The arrival steps that apply to a member, in definition order. Presentation only: each step
 * links to screens whose data the server still authorises on its own.
 */
export function arrivalStepsFor(input: {
  roles: readonly Role[];
  permissions: readonly string[];
}): ArrivalStepId[] {
  const has = (...r: Role[]) => r.some((x) => input.roles.includes(x));
  return ARRIVAL_STEPS.filter(
    (s) =>
      s === "profile" ||
      (s === "children" && has("parent_guardian")) ||
      (s === "athlete" && has("athlete")) ||
      (s === "roster" && has("coach", "head_coach")) ||
      (s === "frontDesk" && (has("front_desk") || input.permissions.includes("reception.checkin"))),
  );
}

export const isStepOf = (journey: JourneyId, step: unknown): step is StepId =>
  JOURNEY_STEPS[journey].some((s) => s === step);

export type OnboardingSurface = "console" | "mobile";

/**
 * Steps a member sees, in definition order. Every personal step applies on both surfaces; the
 * surface changes a step's content (the console has no push primer and offers email digests,
 * the app offers biometric unlock), not the list. The academy journey runs on the console only,
 * the arrival journey on mobile only.
 */
export function journeySteps(journey: JourneyId, surface: OnboardingSurface): readonly StepId[] {
  if (journey === "academy" && surface === "mobile") return [];
  if (journey === "arrival" && surface === "console") return [];
  // The welcome tour points at the console header; the app has no such screen.
  if (journey === "personal" && surface === "mobile")
    return PERSONAL_STEPS.filter((s) => s !== "tour");
  return JOURNEY_STEPS[journey];
}

// --- runs ------------------------------------------------------------------------------------

export type RunStatus = "not_started" | "in_progress" | "complete";

/** Answers are plain values only: never a credential, a token or an uploaded file. */
export type StepAnswers = Readonly<
  Record<string, string | number | boolean | readonly string[] | null>
>;

export interface DraftEnvelope {
  stepId: StepId;
  answers: StepAnswers;
  /** ISO time the device wrote it. */
  updatedAt: string;
  device: OnboardingSurface;
}

export interface RunState {
  journey: JourneyId;
  status: RunStatus;
  currentStep: StepId | null;
  completed: readonly StepId[];
  skipped: readonly StepId[];
  /** The answers of finished steps, by step. */
  answers: Readonly<Partial<Record<StepId, StepAnswers>>>;
  draft: DraftEnvelope | null;
  /** Set by "Finish later"; cleared when the member continues. Keeps the run from auto-opening. */
  deferredAt: string | null;
}

export type RunAction =
  | { kind: "complete"; stepId: StepId; answers: StepAnswers }
  | { kind: "skip"; stepId: StepId }
  | { kind: "finish_later" }
  | { kind: "resume" };

export class RunTransitionError extends Error {
  constructor(readonly reason: "unknown_step" | "already_complete") {
    super(
      reason === "unknown_step"
        ? "That step isn't part of this journey"
        : "This journey is complete",
    );
    this.name = "RunTransitionError";
  }
}

export function newRun(journey: JourneyId): RunState {
  return {
    journey,
    status: "not_started",
    currentStep: JOURNEY_STEPS[journey][0] ?? null,
    completed: [],
    skipped: [],
    answers: {},
    draft: null,
    deferredAt: null,
  };
}

/**
 * A new arrival run for a member whose applicable steps are `steps`: the others are recorded as
 * skipped up front, so the run stays forward-only and completes when the applicable ones do.
 */
export function newArrivalRun(steps: readonly ArrivalStepId[]): RunState {
  const skipped = ARRIVAL_STEPS.filter((s) => !steps.includes(s));
  return { ...newRun("arrival"), skipped, currentStep: nextStep("arrival", [], skipped) };
}

/** The first step neither completed nor skipped, in definition order; null when none is left. */
export function nextStep(
  journey: JourneyId,
  completed: readonly StepId[],
  skipped: readonly StepId[],
): StepId | null {
  return JOURNEY_STEPS[journey].find((s) => !completed.includes(s) && !skipped.includes(s)) ?? null;
}

/**
 * Apply one action. Completing a step that was skipped moves it to completed (a member can come
 * back and do it); skipping a completed step is a no-op. Completing or skipping is accepted for
 * any step of the journey, not only the current one, so a member may go back.
 */
export function reduceRun(run: RunState, action: RunAction, now: Date = new Date()): RunState {
  if (action.kind === "finish_later")
    return run.status === "complete"
      ? run
      : { ...run, status: "in_progress", deferredAt: now.toISOString() };
  if (action.kind === "resume")
    return run.status === "complete" ? run : { ...run, deferredAt: null };
  if (!isStepOf(run.journey, action.stepId)) throw new RunTransitionError("unknown_step");
  const id = action.stepId;
  let completed = run.completed;
  let skipped = run.skipped;
  let answers = run.answers;
  if (action.kind === "complete") {
    if (!completed.includes(id)) completed = [...completed, id];
    skipped = skipped.filter((s) => s !== id);
    answers = { ...answers, [id]: action.answers };
  } else if (!completed.includes(id) && !skipped.includes(id)) {
    skipped = [...skipped, id];
  }
  const next = nextStep(run.journey, completed, skipped);
  const draft = run.draft && run.draft.stepId === id ? null : run.draft;
  if (run.status === "complete") return { ...run, completed, skipped, answers, draft };
  return {
    ...run,
    completed,
    skipped,
    answers,
    draft,
    currentStep: next,
    status: next === null ? "complete" : "in_progress",
    deferredAt: null,
  };
}

/** Newest wins (by `updatedAt`); ties keep the server copy. */
export function pickDraft(
  server: DraftEnvelope | null,
  local: DraftEnvelope | null,
): DraftEnvelope | null {
  if (!local) return server;
  if (!server) return local;
  return Date.parse(local.updatedAt) > Date.parse(server.updatedAt) ? local : server;
}

/**
 * The answers the app records for the console-only `tour` step when it finishes the rest of the
 * personal journey, so the run can complete. `shown: false` says the member has not seen the tour:
 * the console still offers it.
 */
export const TOUR_NOT_SHOWN: StepAnswers = { shown: false, surface: "mobile" };

/**
 * The answers the console records when the member skips the tour after the app already recorded it
 * as not shown: a skip alone cannot change a completed step, so it is a completion that says so.
 */
export const TOUR_SKIPPED: StepAnswers = { shown: "skipped", surface: "console" };

/**
 * Whether the member has dealt with the console welcome tour: they finished it (`shown` not
 * false) or skipped it. A run without the step (finished before the step existed) or one where
 * only the app recorded it still owes the tour.
 */
export function tourDone(
  run: Pick<RunState, "completed" | "skipped" | "answers"> | null | undefined,
): boolean {
  if (!run) return false;
  if (run.skipped.includes("tour")) return true;
  return run.completed.includes("tour") && run.answers.tour?.shown !== false;
}

/** Whether a surface should open the journey by itself (before the home screen). */
export function shouldAutoOpen(run: Pick<RunState, "status" | "deferredAt"> | null): boolean {
  if (!run) return false;
  return run.status === "not_started" || (run.status === "in_progress" && run.deferredAt === null);
}

// --- sample data -----------------------------------------------------------------------------

/** `apps/academorix/docs/src/internal/runbooks/staging.md` "Plan: per-tenant sample data": the generator's entry point takes these. */
export type SampleSize = "none" | "minimal" | "full";
export const SAMPLE_SIZES: readonly SampleSize[] = ["none", "minimal", "full"];
export const isSampleSize = (v: unknown): v is SampleSize => SAMPLE_SIZES.some((s) => s === v);

export type SampleStatus = "none" | "loading" | "loaded" | "failed" | "removed";

// --- personal: notifications -----------------------------------------------------------------

/** The categories the notifications step shows (the rest keep the member's current settings). */
export const ONBOARDING_NOTIFICATION_CATEGORIES: readonly NotificationCategory[] = [
  "schedule",
  "safeguarding",
  "payments",
  "documents",
  "messages",
  "announcements",
  "marketing",
];
export const ONBOARDING_NOTIFICATION_CHANNELS: readonly NotificationChannel[] = ["push", "email"];

/**
 * Criterion 3.2: push on for schedule, safety and payments; email on for payments and
 * documents; marketing off. Mandatory cells stay on whatever this says (`isLockedCell`).
 */
export function onboardingNotificationDefaults(): Record<
  NotificationCategory,
  Partial<Record<NotificationChannel, boolean>>
> {
  const push = new Set<NotificationCategory>(["schedule", "safeguarding", "payments"]);
  const email = new Set<NotificationCategory>(["payments", "documents"]);
  return Object.fromEntries(
    ONBOARDING_NOTIFICATION_CATEGORIES.map((c) => [c, { push: push.has(c), email: email.has(c) }]),
  ) as Record<NotificationCategory, Partial<Record<NotificationChannel, boolean>>>;
}

export const ONBOARDING_QUIET_HOURS = DEFAULT_QUIET_HOURS;

// --- personal: appearance ------------------------------------------------------------------

/**
 * Colour presets, identified by their neutral Product Names (spec 043 §8.6: Sky, Mint, Lavender,
 * Coral, Cobalt, Indigo, Crimson, Tangerine, Emerald, Ink). `academy` is the identity preset (the
 * academy's own colours). The token files and swatch images come from
 * `@academorix/theming/presets`; the hex here is only the swatch dot beside the text label.
 */
export const COLOUR_PRESETS = [
  { id: "academy", swatch: null },
  { id: "sky", swatch: "#0EA5E9" },
  { id: "mint", swatch: "#10B981" },
  { id: "lavender", swatch: "#8B5CF6" },
  { id: "coral", swatch: "#FF385C" },
  { id: "cobalt", swatch: "#0052FF" },
  { id: "indigo", swatch: "#5865F2" },
  { id: "crimson", swatch: "#E50914" },
  { id: "tangerine", swatch: "#FF6B00" },
  { id: "emerald", swatch: "#1DB954" },
  { id: "ink", swatch: "#111111" },
] as const;
export type ColourPresetId = (typeof COLOUR_PRESETS)[number]["id"];
export const isColourPresetId = (v: unknown): v is ColourPresetId =>
  COLOUR_PRESETS.some((p) => p.id === v);

// --- academy: profile / fees -----------------------------------------------------------------

export const ATHLETE_BANDS = ["up_to_50", "51_200", "201_500", "over_500"] as const;
export type AthleteBand = (typeof ATHLETE_BANDS)[number];
export const STAFF_BANDS = ["up_to_5", "6_20", "21_50", "over_50"] as const;
export type StaffBand = (typeof STAFF_BANDS)[number];

/**
 * Criterion 7.2: the tax the fees step preselects for the academy's country — commerce's own
 * regime table (`taxRegimeFor`), so onboarding and invoicing never disagree.
 */
export function onboardingTax(country: SignupCountry | string): {
  rateBps: number;
  taxNumberRequired: boolean;
  zatca: boolean;
} {
  const r = taxRegimeFor(country);
  return { rateBps: r.rateBps, taxNumberRequired: r.rateBps > 0, zatca: r.eInvoicing === "zatca" };
}

// --- academy: VAT registration (owner asks 2026-10-17 §5) -------------------------------------

/** Whether the academy charges VAT. Only `registered` asks for a number. */
export const VAT_STATUSES = ["registered", "not_registered", "exempt"] as const;
export type VatStatus = (typeof VAT_STATUSES)[number];
export const isVatStatus = (v: unknown): v is VatStatus => VAT_STATUSES.some((s) => s === v);

/**
 * VAT / tax registration number formats, after `normaliseVatNumber`. Countries without VAT
 * (QA, KW) have no rule: the step doesn't ask for a number there.
 *   AE  TRN, 15 digits starting 100      SA  15 digits, first and last digit 3
 *   BH  15 digits                         EG  9-digit tax registration number
 *   OM  VATIN, "OM" + 10 digits
 */
const VAT_NUMBER_RULES: Readonly<Record<string, RegExp>> = {
  AE: /^100\d{12}$/,
  SA: /^3\d{13}3$/,
  BH: /^\d{15}$/,
  EG: /^\d{9}$/,
  OM: /^OM\d{10}$/,
};

/** Spaces and dashes are presentation; letters compare upper-case. */
export const normaliseVatNumber = (raw: string): string => raw.replace(/[\s-]/g, "").toUpperCase();

/** True when an academy in `country` can register for VAT (the step offers the status choice). */
export const vatRegistrable = (country: string): boolean => country in VAT_NUMBER_RULES;

/** A VAT number in the country's format; false for a country without VAT. */
export function vatNumberValid(country: string, raw: string): boolean {
  const rule = VAT_NUMBER_RULES[country];
  return rule ? rule.test(normaliseVatNumber(raw)) : false;
}

/**
 * What an invoicing entity charges (money audit D-B1). VAT applies only when the entity has a tax
 * number — the answer the onboarding fees step stores (`registered` keeps the number; `not_registered`
 * and `exempt` keep none). No number: rate 0, regime "No VAT", no e-invoicing, so a UAE academy that is
 * not registered issues 500.00 as 500.00. A number that does not fit the country's format is
 * `invalid`: the regime stays the country's but issuing is refused (see `issueBlockers`), never a
 * silent 0% from a typo.
 */
export function entityTaxRegime(
  country: string,
  vatNumber: string | null | undefined,
  /** The owner's answer on the entity; omitted = decided by the number alone (older callers). */
  status?: "unconfirmed" | "not_registered" | "registered" | null,
  /** `registered`: VAT applies from this day; null / omitted = always. */
  effectiveFrom?: string | null,
  /** The day the invoice is issued (the academy's calendar day). Omitted = no date check. */
  day?: string,
): { regime: TaxRegime; vatStatus: "registered" | "not_registered" | "invalid" } {
  const base = taxRegimeFor(country);
  const none = {
    regime: { ...base, rateBps: 0, name: "No VAT", eInvoicing: null },
    vatStatus: "not_registered" as const,
  };
  // `unconfirmed` behaves as not registered: no VAT, the document is an "Invoice".
  if (status === "unconfirmed" || status === "not_registered") return none;
  const given = vatNumber?.trim();
  if (!given) return none;
  if (vatRegistrable(country) && !vatNumberValid(country, given))
    return { regime: base, vatStatus: "invalid" };
  // Registered from a day: an invoice issued before it carries no VAT (issued ones never change).
  if (status === "registered" && effectiveFrom && day && day < effectiveFrom) return none;
  return { regime: base, vatStatus: "registered" };
}

/**
 * Mandatory VAT registration thresholds per country, for the gentle "you may need to register"
 * reminder only (never a legal conclusion). Countries not listed have no reminder: leave them
 * empty rather than guess. UAE: AED 375,000 of taxable supplies over the previous 12 months
 * (Federal Decree-Law 8 of 2017 and Cabinet Decision 52 of 2017, Article 7; Federal Tax Authority).
 */
export const VAT_REGISTRATION_THRESHOLDS: Readonly<
  Record<string, { amountMinor: number; currency: string }>
> = {
  AE: { amountMinor: 37_500_000, currency: "AED" },
};

/** The share of the threshold at which the reminder starts (80%). */
export const VAT_THRESHOLD_REMINDER_BPS = 8_000;

// --- academy: staff invites (owner asks 2026-10-17 §5, Linear-style) ---------------------------

const INVITE_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Split pasted text into invite emails: commas, semicolons, spaces and new lines separate;
 * `Name <a@b.co>` keeps the address; lower-cased and de-duplicated in order. Anything that
 * isn't an address comes back in `invalid` so the field can show it.
 */
export function parseInviteEmails(text: string): { emails: string[]; invalid: string[] } {
  const emails: string[] = [];
  const invalid: string[] = [];
  // `Name <a@b.co>` (a pasted address-book entry) → just the address.
  const plain = text.replace(/[^,;\n<]*<([^<>]+)>/g, " $1 ");
  for (const part of plain.split(/[,;\s]+/)) {
    const raw = part.trim();
    if (!raw) continue;
    const email = raw.toLowerCase();
    if (!INVITE_EMAIL.test(email)) invalid.push(raw);
    else if (!emails.includes(email)) emails.push(email);
  }
  return { emails, invalid };
}

/** Payment methods the fees step offers (the Payments settings page's own values). */
export const ONBOARDING_PAYMENT_METHODS = ["card", "apple_pay", "bank_transfer", "cash"] as const;
export type OnboardingPaymentMethod = (typeof ONBOARDING_PAYMENT_METHODS)[number];

// --- academy: structure templates --------------------------------------------------------------

export interface StructureTemplate {
  sport: SportKey;
  /** Age groups offered, in order; `defaults` are preselected. */
  ageGroups: readonly string[];
  defaults: readonly string[];
  /** Squad size a new team starts with. */
  capacity: number;
}

const YOUTH = ["U6", "U8", "U10", "U12", "U14", "U16", "U18", "Adults"] as const;

export const STRUCTURE_TEMPLATES: Readonly<Record<SportKey, StructureTemplate>> = {
  football: { sport: "football", ageGroups: YOUTH, defaults: ["U8", "U10", "U12"], capacity: 18 },
  basketball: {
    sport: "basketball",
    ageGroups: YOUTH,
    defaults: ["U10", "U12", "U14"],
    capacity: 12,
  },
  swimming: { sport: "swimming", ageGroups: YOUTH, defaults: ["U8", "U10", "U12"], capacity: 10 },
  tennis: { sport: "tennis", ageGroups: YOUTH, defaults: ["U8", "U10", "U12"], capacity: 8 },
  karate: { sport: "karate", ageGroups: YOUTH, defaults: ["U8", "U12", "U16"], capacity: 16 },
  volleyball: {
    sport: "volleyball",
    ageGroups: YOUTH,
    defaults: ["U12", "U14", "U16"],
    capacity: 12,
  },
  handball: { sport: "handball", ageGroups: YOUTH, defaults: ["U10", "U12", "U14"], capacity: 14 },
  padel: { sport: "padel", ageGroups: YOUTH, defaults: ["U10", "U14", "Adults"], capacity: 8 },
  athletics: {
    sport: "athletics",
    ageGroups: YOUTH,
    defaults: ["U10", "U12", "U14"],
    capacity: 20,
  },
  gymnastics: {
    sport: "gymnastics",
    ageGroups: YOUTH,
    defaults: ["U6", "U8", "U10"],
    capacity: 12,
  },
  generic: { sport: "generic", ageGroups: YOUTH, defaults: ["U10", "U14"], capacity: 15 },
};

/** "Football U10" — the team name a template proposes (editable later). */
export const templateTeamName = (sportName: string, ageGroup: string): string =>
  `${sportName} ${ageGroup}`;

/** The teams a template creates for the chosen sports × age groups, capped at `max`. */
export function templateTeams(
  picks: readonly { sport: SportKey; ageGroups: readonly string[] }[],
  max = 24,
): { sport: SportKey; ageGroup: string }[] {
  const out: { sport: SportKey; ageGroup: string }[] = [];
  for (const p of picks)
    for (const g of STRUCTURE_TEMPLATES[p.sport].ageGroups)
      if (p.ageGroups.includes(g) && out.length < max) out.push({ sport: p.sport, ageGroup: g });
  return out;
}

/** A structure proposed from a description ("Describe it", row 20.10) — a draft, never applied as is. */
export interface StructureDraft {
  branches: string[];
  /** null: keep the default season name. */
  seasonName: string | null;
  sports: { sport: SportKey; ageGroups: string[] }[];
}

export const STRUCTURE_DESCRIPTION_MAX = 1000;
const DRAFT_MAX_BRANCHES = 10;
const DRAFT_NAME_MAX = 80;

const cleanName = (v: unknown): string | null =>
  typeof v === "string" && v.trim() ? v.trim().replace(/\s+/g, " ").slice(0, DRAFT_NAME_MAX) : null;

/**
 * Parse the model's structure JSON (`{"branches": [string], "seasonName": string|null,
 * "sports": [{"sport": key, "ageGroups": [string]}]}`) and keep only what the templates allow —
 * known sports (never `generic`), their own age groups in template order, distinct branch names.
 * Returns null when nothing usable came back (the step falls back to manual mode).
 */
export function parseStructureDraft(text: string): StructureDraft | null {
  const json = text.match(/\{[\s\S]*\}/)?.[0];
  let raw: { branches?: unknown; seasonName?: unknown; sports?: unknown };
  try {
    raw = json ? (JSON.parse(json) as typeof raw) : {};
  } catch {
    return null;
  }
  const branches: string[] = [];
  for (const b of Array.isArray(raw.branches) ? raw.branches : []) {
    const n = cleanName(b);
    if (n && !branches.some((x) => x.toLowerCase() === n.toLowerCase())) branches.push(n);
  }
  const sports: StructureDraft["sports"] = [];
  for (const s of Array.isArray(raw.sports) ? raw.sports : []) {
    const r = (s ?? {}) as { sport?: unknown; ageGroups?: unknown };
    const key = typeof r.sport === "string" ? r.sport.trim().toLowerCase() : "";
    if (key === "generic" || !Object.hasOwn(STRUCTURE_TEMPLATES, key)) continue;
    if (sports.some((x) => x.sport === key)) continue;
    const tpl = STRUCTURE_TEMPLATES[key as SportKey];
    const asked = Array.isArray(r.ageGroups)
      ? r.ageGroups
          .filter((g): g is string => typeof g === "string")
          .map((g) => g.trim().toUpperCase())
      : [];
    sports.push({
      sport: tpl.sport,
      ageGroups: tpl.ageGroups.filter((g) => asked.includes(g.toUpperCase())),
    });
  }
  if (!branches.length && !sports.length) return null;
  return {
    branches: branches.slice(0, DRAFT_MAX_BRANCHES),
    seasonName: cleanName(raw.seasonName)?.slice(0, 40) ?? null,
    sports,
  };
}

/**
 * The first season: the GCC school year. From May on it is the coming year (September → June,
 * starting today once September has begun); January–April it is the current one, today → June.
 */
export function defaultSeason(today: Date): { name: string; startsOn: string; endsOn: string } {
  const month = today.getUTCMonth(); // 0 = January
  const y = month >= 4 ? today.getUTCFullYear() : today.getUTCFullYear() - 1;
  const startsOn = month >= 4 && month < 8 ? `${y}-09-01` : isoDay(today);
  return {
    name: `${y}/${String((y + 1) % 100).padStart(2, "0")}`,
    startsOn,
    endsOn: `${y + 1}-06-30`,
  };
}
const isoDay = (d: Date) => d.toISOString().slice(0, 10);

/** Deterministic idempotency key for one owner write a step makes (retries replay, never duplicate). */
export const stepWriteKey = (runId: string, stepId: StepId, record: string): string =>
  `onb.${runId}.${stepId}.${record}`.replace(/[^A-Za-z0-9_.:-]/g, "-").slice(0, 128);

// --- journey state (map section 3.1, S20) ------------------------------------------------------

/** What a step looks like: `to_finish` is a step put off (or done with nothing done), still owed. */
export type StepState = "done" | "to_finish" | "current" | "upcoming";

/** Live truths the run alone cannot know. Anything left out falls back to the run's answers. */
export interface JourneyFacts {
  /** A passkey or two-step verification exists now (`useMySecurity`). */
  securityEnrolled?: boolean;
  /** Staff invites sent in the staff step; 0 means none went out. */
  invitesSent?: number;
}

type StateRun = Pick<RunState, "journey" | "completed" | "skipped" | "answers">;

/**
 * One step's state, decided from the run and from live facts (never from the run alone):
 *   current    the step on screen (`current`), whatever it was before
 *   done       completed, and for security a passkey / two-step exists now (this also clears a step
 *              put off earlier); staff completed with at least one invite sent
 *   to_finish  skipped; security completed with `later` and nothing enrolled; staff completed with
 *              no invite
 *   upcoming   neither completed nor skipped
 * Fees keeps the plain rule (completed = done) until part two.
 */
export function stepState(
  run: StateRun,
  stepId: StepId,
  facts: JourneyFacts = {},
  current: StepId | null = null,
): StepState {
  if (stepId === current) return "current";
  const completed = run.completed.includes(stepId);
  const skipped = run.skipped.includes(stepId);
  if (!completed && !skipped) return "upcoming";
  if (stepId === "security") {
    if (facts.securityEnrolled) return "done";
    if (skipped) return "to_finish";
    return run.answers.security?.later === true ? "to_finish" : "done";
  }
  if (skipped) return "to_finish";
  if (stepId === "staff" && run.journey === "academy") {
    const raw = run.answers.staff?.invited;
    const sent = facts.invitesSent ?? (typeof raw === "number" ? raw : null);
    return sent === 0 ? "to_finish" : "done";
  }
  return "done";
}

/**
 * Where a returning person lands: `"finish"` when the run is complete, else the step last on screen
 * when it is a step of the journey, else the run's `currentStep` (null when none is left).
 */
export function resumeStep(
  run: Pick<RunState, "journey" | "status" | "currentStep">,
  lastStep?: string | null,
): StepId | "finish" | null {
  if (run.status === "complete") return "finish";
  if (lastStep && isStepOf(run.journey, lastStep)) return lastStep;
  return run.currentStep;
}

/**
 * Named apart from `journeyProgress` (journey-engine.ts, the mobile checklist). Counts for the
 * resume card: steps done, steps to finish, steps not reached, and the total. */
export function runProgress(
  run: StateRun,
  facts: JourneyFacts = {},
): { done: number; toFinish: number; upcoming: number; total: number } {
  const steps = JOURNEY_STEPS[run.journey];
  let done = 0;
  let toFinish = 0;
  for (const id of steps) {
    const s = stepState(run, id, facts, null);
    if (s === "done") done += 1;
    else if (s === "to_finish") toFinish += 1;
  }
  return { done, toFinish, upcoming: steps.length - done - toFinish, total: steps.length };
}

// --- journey screens: the console's personal set-up (ACA-2627) ----------------------------------

/**
 * One screen of a journey on one surface: the run steps it answers, in order. The first step is the
 * screen's anchor (the step recorded as on screen, the one analytics names). The run keeps its own
 * steps, so the server, the app's journey and every finished run stay as they are.
 */
export interface JourneyScreen {
  key: string;
  steps: readonly StepId[];
}

/**
 * The personal journey on the console is three screens (board `OnbStaff`, owner review 28 Nov
 * 2026): Your profile (language and theme), Sign-in safety, and Your Home (the tour).
 */
export const CONSOLE_PERSONAL_SCREENS = [
  { key: "profile", steps: ["language", "appearance"] },
  { key: "security", steps: ["security"] },
  { key: "tour", steps: ["tour"] },
] as const satisfies readonly JourneyScreen[];
export type ConsolePersonalScreenKey = (typeof CONSOLE_PERSONAL_SCREENS)[number]["key"];

/**
 * Personal steps the console does not ask: notifications and preferences live in Account and
 * Settings. The console closes them with `NOT_ASKED_ON_CONSOLE` so the run can complete, the way the
 * app closes the console-only tour with `TOUR_NOT_SHOWN`; the answers say nothing was chosen.
 */
export const CONSOLE_UNASKED_PERSONAL_STEPS: readonly PersonalStepId[] = [
  "notifications",
  "preferences",
];
export const NOT_ASKED_ON_CONSOLE: StepAnswers = { asked: false, surface: "console" };

/** The steps of `steps` the run has neither completed nor skipped. */
export const openSteps = (
  run: Pick<RunState, "completed" | "skipped">,
  steps: readonly StepId[],
): StepId[] => steps.filter((s) => !run.completed.includes(s) && !run.skipped.includes(s));

/** Every step of the screen is completed or skipped: the journey moves past it. */
export const screenSettled = (
  run: Pick<RunState, "completed" | "skipped">,
  steps: readonly StepId[],
): boolean => openSteps(run, steps).length === 0;

/**
 * A screen's state from its steps' states (`stepState`): current when on screen; to finish when any
 * step is; done when every step is; upcoming otherwise (not reached, or only partly answered).
 */
export function screenState(
  run: StateRun,
  steps: readonly StepId[],
  facts: JourneyFacts = {},
  onScreen = false,
): StepState {
  if (onScreen) return "current";
  const states = steps.map((s) => stepState(run, s, facts, null));
  if (states.includes("to_finish")) return "to_finish";
  if (states.length > 0 && states.every((s) => s === "done")) return "done";
  return "upcoming";
}

/**
 * Where a returning person lands among screens: the screen holding `step` (the step last on screen,
 * else the run's current step), else the first screen not settled, else the first screen. Null only
 * when there are no screens.
 */
export function screenFor<S extends JourneyScreen>(
  screens: readonly S[],
  run: Pick<RunState, "completed" | "skipped">,
  step: StepId | null,
): S | null {
  const holding = step ? screens.find((s) => s.steps.includes(step)) : undefined;
  return holding ?? screens.find((s) => !screenSettled(run, s.steps)) ?? screens[0] ?? null;
}

/** Counts over screens, as `runProgress` counts over steps. */
export function screenProgress(
  run: StateRun,
  screens: readonly JourneyScreen[],
  facts: JourneyFacts = {},
): { done: number; toFinish: number; upcoming: number; total: number } {
  let done = 0;
  let toFinish = 0;
  for (const screen of screens) {
    const s = screenState(run, screen.steps, facts);
    if (s === "done") done += 1;
    else if (s === "to_finish") toFinish += 1;
  }
  return { done, toFinish, upcoming: screens.length - done - toFinish, total: screens.length };
}

// --- journey: structure defaults, season, branch allowance ---------------------------------------

/**
 * What the structure step starts from (M15, M6, T6): the main branch named after the academy, in the
 * capital of its country (null for an unlisted country), the first season, and no teams.
 */
export function defaultStructure(input: {
  academyName: string;
  country: string | null | undefined;
  today: Date;
}): {
  branchName: string;
  city: string | null;
  season: { name: string; startsOn: string; endsOn: string };
  teams: readonly { sport: SportKey; ageGroup: string }[];
} {
  return {
    branchName: input.academyName.trim().replace(/\s+/g, " ").slice(0, DRAFT_NAME_MAX),
    city: capitalOf(input.country)?.en ?? null,
    season: defaultSeason(input.today),
    teams: [],
  };
}

export type SeasonRangeProblem =
  | "name_required"
  | "name_too_long"
  | "bad_date"
  | "end_not_after_start"
  | "overlaps"
  | "name_taken";

const SEASON_DATE = /^\d{4}-\d{2}-\d{2}$/;
const seasonDate = (d: string) =>
  SEASON_DATE.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`));

/**
 * A season from a name and a date range, with the checks the server's `validateSeason` makes (a
 * name of 1 to 40 characters, real dates, an end after the start; with `existing`: no overlap with
 * a season that is not archived, no repeated name). The age cut-off is 31 December of the start year,
 * as the structure step has always sent it. Returns a code the screen words, never English.
 */
export function seasonFromRange(
  name: string,
  startsOn: string,
  endsOn: string,
  existing: readonly { name: string; startsOn: string; endsOn: string; archived?: boolean }[] = [],
):
  | { ok: true; season: { name: string; startsOn: string; endsOn: string; ageCutoff: string } }
  | { ok: false; problem: SeasonRangeProblem } {
  const n = name.trim();
  if (!n) return { ok: false, problem: "name_required" };
  if (n.length > 40) return { ok: false, problem: "name_too_long" };
  if (!seasonDate(startsOn) || !seasonDate(endsOn)) return { ok: false, problem: "bad_date" };
  if (endsOn <= startsOn) return { ok: false, problem: "end_not_after_start" };
  const live = existing.filter((s) => !s.archived);
  if (live.some((s) => startsOn <= s.endsOn && s.startsOn <= endsOn))
    return { ok: false, problem: "overlaps" };
  if (existing.some((s) => s.name.trim().toLowerCase() === n.toLowerCase()))
    return { ok: false, problem: "name_taken" };
  return {
    ok: true,
    season: { name: n, startsOn, endsOn, ageCutoff: `${startsOn.slice(0, 4)}-12-31` },
  };
}

/**
 * The branch allowance on screen: how many named rows are used against the plan limit (null: no
 * limit). Rows are never dropped; `over` says how many exceed the limit so the screen can stop the
 * add button and explain, and the save can refuse in words instead of cutting rows silently.
 */
export function branchAllowance(
  rows: readonly { name: string }[],
  limit: number | null,
): { used: number; limit: number | null; atLimit: boolean; over: number; canAdd: boolean } {
  const used = rows.filter((r) => r.name.trim()).length;
  const over = limit === null ? 0 : Math.max(0, used - limit);
  const atLimit = limit !== null && used >= limit;
  return { used, limit, atLimit, over, canAdd: !atLimit };
}

// --- journey: appearance and auto-open --------------------------------------------------------

/**
 * The newer of the device's appearance and the server's, by `updatedAt` (mirror of `pickDraft`): a
 * stale server copy never overwrites a newer choice made on this device. A local copy with no
 * time cannot win; ties keep the server's. Either side may be null.
 */
export function pickAppearance<T extends { updatedAt?: string | null }>(
  local: T | null,
  server: T | null,
): T | null {
  if (!local) return server;
  if (!server) return local;
  const at = (v: T) => {
    const t = Date.parse(v.updatedAt ?? "");
    return Number.isNaN(t) ? 0 : t;
  };
  return at(local) > at(server) ? local : server;
}

/**
 * Which journey a console route should send the person into before the home screen, or null. The
 * academy journey goes first; the personal one only when there is no academy run (a founder's
 * preferences live inside the academy journey). Never on a journey route, and never twice for a
 * run (`seen`).
 */
export function autoOpenTarget(
  summary:
    | {
        academy: { autoOpen: boolean; runId: string | null } | null;
        personal: { autoOpen: boolean; runId: string | null };
      }
    | null
    | undefined,
  pathname: string,
  seen: (runId: string) => boolean,
): { path: "/onboarding/academy" | "/onboarding/personal"; runId: string } | null {
  if (!summary || pathname.startsWith("/onboarding")) return null;
  const target =
    summary.academy?.autoOpen && summary.academy.runId
      ? { path: "/onboarding/academy" as const, runId: summary.academy.runId }
      : !summary.academy?.runId && summary.personal.autoOpen && summary.personal.runId
        ? { path: "/onboarding/personal" as const, runId: summary.personal.runId }
        : null;
  return target && !seen(target.runId) ? target : null;
}
