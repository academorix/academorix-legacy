import { createHash, randomBytes } from "node:crypto";

import { contactDetailsIn, firstNameOnly } from "../security/exfiltration-rules";

/*
 * The morning brief (ACA-2736, DPIA addendum R8, threat model EX / CN / SL), the pure rules: who
 * may have one, when it is due, what each role's brief covers, the facts the model may see, the
 * check on its text, the notifications that carry it, and the opt-out link every brief ends with.
 * No database, no Encore.
 *
 *   - Opt-in per person (default off), at a time they choose (quarter hours, 05:00 to 21:45) in
 *     their own time zone, behind `ai.morningBrief` (off in production, out of every all-on list).
 *   - By role, from the person's own grants: owners and admins get unpaid invoices, today's trials
 *     and sessions, staff absences and expiring credentials; finance and front desk the invoices
 *     and today's sessions; coaches their sessions, trials and registers to take; guardians their
 *     children's day and their own open invoices; an adult athlete their own sessions. Each read is
 *     made AS THE PERSON, so the owning service's own checks decide what is really covered.
 *   - Counts and first names only: every fact is a number, a local time or a consented child's
 *     first name (`briefFacts` rebuilds the facts from an allow-list); a child without a current
 *     AI yes is counted, never named; an athlete under 18 gets no brief at all.
 *   - In the app always (the inbox keeps the text, the push only says it is ready), and by email
 *     when the person chose it: the academy's `ai.channels.email` on, the person's live, verified
 *     email link (made by ACA-2718's linking flow) and their yes for email. The email goes to their
 *     own sign-in address through notifications; the link is their proof and yes for AI by email.
 *   - WhatsApp and Telegram can't be chosen (CTO 30 Nov, the ACA-2736 split): sending there is
 *     ACA-2735 and ACA-2737, and each joins `BRIEF_SENDABLE_CHANNELS` only after its adapter
 *     passes the test track. Their pure plans wait here: on WhatsApp only the approved Utility
 *     template outside the 24-hour window, carrying the date and never a count or a name, and the
 *     reply opens the follow-up (`briefWhatsAppPlan`, `briefReply`).
 *   - Every brief ends with its own opt-out link (`/ai/brief/stop?t=<token>` on the console); the
 *     token is single-member, stored only as its SHA-256, and works while its run row is kept.
 *   - Metered in credits: the text is one engine call (`workflow.morning-brief`), as every model
 *     call is metered.
 */

/** The academy's flag (packages/academorix/api/src/core/flags.ts): off in every environment. */
export const BRIEF_FLAG = "ai.morningBrief";
/** The capability the engine meters, caps and audits each brief as. */
export const BRIEF_CAPABILITY = "workflow.morning-brief";
/** identity.memberAuthData's purpose (services/id/identity/src/modules/member/functions/member-auth-rule.function.ts). */
export const BRIEF_PURPOSE = "ai.brief.morning";

/** Where a brief may go. Never Apple Messages: Apple allows no proactive message (R6). */
export type BriefChannel = "in_app" | "email" | "whatsapp" | "telegram";
export const BRIEF_CHANNELS: readonly BriefChannel[] = ["in_app", "email", "whatsapp", "telegram"];
/** The channels a person adds to the app's own copy (in_app is always on). */
export type BriefExtraChannel = Exclude<BriefChannel, "in_app">;
export const BRIEF_EXTRA_CHANNELS: readonly BriefExtraChannel[] = ["email", "whatsapp", "telegram"];

export const isBriefChannel = (v: unknown): v is BriefChannel =>
  BRIEF_CHANNELS.some((c) => c === v);

/** Each extra channel's academy ceiling (ACA-2755): nothing goes there while it is off. */
export const BRIEF_CHANNEL_FLAG: Readonly<Record<BriefExtraChannel, string>> = {
  email: "ai.channels.email",
  whatsapp: "ai.channels.whatsapp",
  telegram: "ai.channels.telegram",
};

/**
 * Every extra channel needs a live, verified link between the person and the assistant on that
 * service (ACA-2755 `channelGate`; links are made by ACA-2718's linking flow) and the person's
 * current yes for it: email too. Without both, choosing it is refused.
 */
export const LINKED_CHANNELS: readonly BriefExtraChannel[] = ["email", "whatsapp", "telegram"];

/**
 * The extra channels this build can carry a brief on: email only (CTO 30 Nov, the ACA-2736 split).
 * WhatsApp (ACA-2735) and Telegram (ACA-2737) join only after their adapter passes the test track;
 * until then a link and a yes there don't make them available.
 */
export const BRIEF_SENDABLE_CHANNELS: readonly BriefExtraChannel[] = ["email"];

export type BriefLocale = "en" | "ar" | "ru";
export const BRIEF_LOCALES: readonly BriefLocale[] = ["en", "ar", "ru"];
export const asBriefLocale = (v: unknown): BriefLocale =>
  BRIEF_LOCALES.find((l) => l === v) ?? "en";

// --- the time ------------------------------------------------------------------------------------

/** The earliest and latest time a brief may be asked for, in minutes after local midnight. */
export const EARLIEST_MINUTES = 5 * 60;
export const LATEST_MINUTES = 21 * 60 + 45;
/** Times are quarter hours: the runner looks every 15 minutes. */
export const STEP_MINUTES = 15;
/** A brief missed by this much (the runner was down) is not sent late: tomorrow's comes instead. */
export const DUE_WINDOW_MINUTES = 3 * 60;

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** "07:30" → 450; null when it is not a quarter hour between 05:00 and 21:45. */
export function parseBriefTime(v: unknown): number | null {
  if (typeof v !== "string") return null;
  const m = HHMM.exec(v);
  if (!m) return null;
  const minutes = Number(m[1]) * 60 + Number(m[2]);
  if (minutes % STEP_MINUTES !== 0) return null;
  if (minutes < EARLIEST_MINUTES || minutes > LATEST_MINUTES) return null;
  return minutes;
}

/** 450 → "07:30". */
export function formatBriefTime(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

const ZONE = /^(UTC|[A-Za-z]+(?:\/[A-Za-z0-9_+-]+){1,2})$/;

/** Whether `tz` is an IANA time zone this runtime knows (the person's own setting, not a scope). */
export function validTimeZone(tz: unknown): tz is string {
  if (typeof tz !== "string" || tz.length > 64 || !ZONE.test(tz)) return false;
  try {
    return new Intl.DateTimeFormat("en-US", { timeZone: tz }).resolvedOptions().timeZone !== "";
  } catch {
    return false;
  }
}

/** The wall clock in `tz` at `now`: the local date and the minutes after local midnight. */
export function localClock(now: Date, tz: string): { date: string; minutes: number } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const get = (t: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === t)?.value ?? "00";
  return {
    date: `${get("year")}-${get("month")}-${get("day")}`,
    minutes: Number(get("hour")) * 60 + Number(get("minute")),
  };
}

/** Milliseconds `tz` is ahead of UTC at `at`. */
function offsetMs(at: number, tz: string): number {
  const c = localClock(new Date(at), tz);
  const [y, mo, d] = c.date.split("-").map(Number);
  const wall = Date.UTC(
    y ?? 1970,
    (mo ?? 1) - 1,
    d ?? 1,
    Math.floor(c.minutes / 60),
    c.minutes % 60,
  );
  return wall - Math.floor(at / 60_000) * 60_000;
}

/** The UTC instants of the start and end of local day `date` in `tz` (DST days are 23 or 25 h). */
export function localDayBounds(date: string, tz: string): { from: Date; to: Date } {
  const [y, mo, d] = date.split("-").map(Number);
  const startOf = (dayOffset: number) => {
    const guess = Date.UTC(y ?? 1970, (mo ?? 1) - 1, (d ?? 1) + dayOffset);
    const first = guess - offsetMs(guess, tz);
    return new Date(guess - offsetMs(first, tz));
  };
  return { from: startOf(0), to: startOf(1) };
}

/** The local time of an instant in `tz`, "HH:MM" (Latin digits). */
export function localTimeOf(iso: string, tz: string): string | null {
  const at = Date.parse(iso);
  if (Number.isNaN(at)) return null;
  return formatBriefTime(localClock(new Date(at), tz).minutes);
}

/**
 * Whether a brief asked for at `minutes` is due on this clock: at or after its time and not more
 * than `DUE_WINDOW_MINUTES` late. The run row (one per person and local date) stops a second send.
 */
export function briefDue(minutes: number, clock: { minutes: number }): boolean {
  return clock.minutes >= minutes && clock.minutes < minutes + DUE_WINDOW_MINUTES;
}

// --- the schedule a person asks for -----------------------------------------------------------------

export interface BriefScheduleInput {
  time: unknown;
  timeZone: unknown;
  channels: unknown;
  locale: unknown;
}

export interface BriefSchedule {
  minutes: number;
  timeZone: string;
  /** The extra channels, in a fixed order, without duplicates (in_app is always on). */
  channels: BriefExtraChannel[];
  locale: BriefLocale;
}

export type ScheduleRefusal =
  | "assistant_brief_time_invalid"
  | "assistant_brief_time_zone_invalid"
  | "assistant_brief_channel_invalid"
  | "assistant_brief_locale_invalid";

/** A schedule from a request, or why it is refused (codes, never echoing the input). */
export function parseBriefSchedule(
  i: BriefScheduleInput,
): { ok: true; schedule: BriefSchedule } | { ok: false; code: ScheduleRefusal } {
  const minutes = parseBriefTime(i.time);
  if (minutes === null) return { ok: false, code: "assistant_brief_time_invalid" };
  if (!validTimeZone(i.timeZone)) return { ok: false, code: "assistant_brief_time_zone_invalid" };
  const asked = i.channels ?? [];
  if (!Array.isArray(asked) || asked.length > BRIEF_CHANNELS.length)
    return { ok: false, code: "assistant_brief_channel_invalid" };
  const set = new Set<BriefExtraChannel>();
  for (const c of asked) {
    if (c === "in_app") continue;
    const extra = BRIEF_EXTRA_CHANNELS.find((x) => x === c);
    if (!extra) return { ok: false, code: "assistant_brief_channel_invalid" };
    set.add(extra);
  }
  const locale = i.locale ?? "en";
  const known = BRIEF_LOCALES.find((l) => l === locale);
  if (!known) return { ok: false, code: "assistant_brief_locale_invalid" };
  return {
    ok: true,
    schedule: {
      minutes,
      timeZone: i.timeZone,
      channels: BRIEF_EXTRA_CHANNELS.filter((c) => set.has(c)),
      locale: known,
    },
  };
}

/** Why a channel can't carry this person's brief here (null: it can). */
export type ChannelUnavailable = "flag_off" | "not_linked";

/**
 * Each extra channel's availability: its academy ceiling must be on, the person's live link there
 * with their yes for it, and a channel this build can send on (`sendable`). `linked` is the set of
 * channels the person has a live link and a current yes on here (`readyChannels`). The gate reads
 * the consent records again when the brief goes.
 */
export function channelAvailability(
  flags: Readonly<Record<BriefExtraChannel, boolean>>,
  linked: ReadonlySet<BriefExtraChannel>,
  sendable: readonly BriefExtraChannel[] = BRIEF_SENDABLE_CHANNELS,
): Record<BriefExtraChannel, ChannelUnavailable | null> {
  const out: Record<BriefExtraChannel, ChannelUnavailable | null> = {
    email: null,
    whatsapp: null,
    telegram: null,
  };
  for (const c of BRIEF_EXTRA_CHANNELS) {
    if (!flags[c]) out[c] = "flag_off";
    else if ((LINKED_CHANNELS.includes(c) && !linked.has(c)) || !sendable.includes(c))
      out[c] = "not_linked";
  }
  return out;
}

// --- what each role's brief covers ------------------------------------------------------------------

export type BriefSection =
  | "unpaid_invoices"
  | "trials_today"
  | "sessions_today"
  | "absences_today"
  | "expiring_credentials"
  | "registers_to_take"
  | "children_today"
  | "family_invoices"
  | "my_sessions_today";
export const BRIEF_SECTIONS: readonly BriefSection[] = [
  "unpaid_invoices",
  "trials_today",
  "sessions_today",
  "absences_today",
  "expiring_credentials",
  "registers_to_take",
  "children_today",
  "family_invoices",
  "my_sessions_today",
];

export interface BriefProfile {
  staff: boolean;
  family: boolean;
  athlete: boolean;
  coach: boolean;
  owner: boolean;
  finance: boolean;
}

/** The academy's day, for owners, admins and branch managers. */
const OWNER_SECTIONS: readonly BriefSection[] = [
  "unpaid_invoices",
  "trials_today",
  "sessions_today",
  "absences_today",
  "expiring_credentials",
];

/**
 * The sections a person's brief covers, from their own grants (agent/profile.ts `profileOf`).
 * Owners and admins: the academy's day; others: what their role covers. Empty: no brief.
 */
export function briefSections(p: BriefProfile): BriefSection[] {
  const out = new Set<BriefSection>();
  if (p.owner) for (const s of OWNER_SECTIONS) out.add(s);
  if (p.finance) {
    out.add("unpaid_invoices");
    out.add("sessions_today");
  }
  if (p.coach || p.staff) {
    out.add("sessions_today");
    out.add("trials_today");
  }
  if (p.coach) out.add("registers_to_take");
  if (p.family) {
    out.add("children_today");
    out.add("family_invoices");
  }
  if (p.athlete) out.add("my_sessions_today");
  return BRIEF_SECTIONS.filter((s) => out.has(s));
}

// --- the facts the model may see ------------------------------------------------------------------

export interface DaySessions {
  count: number;
  /** The first one's local start, "HH:MM". */
  firstAt: string | null;
}

export interface BriefChildFact {
  firstName: string;
  sessionsToday: number;
  firstAt: string | null;
}

/** Every fact a brief may carry: numbers, local times and consented first names, nothing else. */
export interface BriefFacts {
  date: string;
  unpaidInvoices?: { open: number; overdue: number };
  trialsToday?: { sessions: number };
  sessionsToday?: DaySessions;
  absencesToday?: { staffAway: number };
  expiringCredentials?: { staff: number };
  registersToTake?: { count: number };
  children?: BriefChildFact[];
  childrenWithoutAiConsent?: number;
  familyInvoices?: { open: number; overdue: number };
  mySessionsToday?: DaySessions;
}

/** Most children a brief names (a family larger than this is counted past it). */
export const BRIEF_CHILDREN_MAX = 8;
/** Counts above this read as "50 or more": a page of reads, never a full scan. */
export const BRIEF_COUNT_MAX = 50;

const count = (v: unknown): number => {
  const n = typeof v === "number" && Number.isFinite(v) ? Math.floor(v) : 0;
  return Math.min(Math.max(n, 0), BRIEF_COUNT_MAX);
};
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const time = (v: unknown): string | null => (typeof v === "string" && TIME.test(v) ? v : null);
const day = (v: { count?: unknown; firstAt?: unknown }): DaySessions => {
  const c = count(v.count);
  return { count: c, firstAt: c ? time(v.firstAt) : null };
};
/** A first name as a brief may carry it: the first given name, letters and joiners only. */
export function briefFirstName(name: unknown): string | null {
  if (typeof name !== "string") return null;
  const first = firstNameOnly(name).slice(0, 30);
  if (!first || !/^[\p{L}\p{M}][\p{L}\p{M}'’-]*$/u.test(first)) return null;
  return first;
}

/**
 * The facts rebuilt from an allow-list: whatever a reader returned, only numbers (capped), local
 * times and first names come out. A child without a usable first name is counted instead.
 */
export function briefFacts(raw: BriefFacts): BriefFacts {
  const out: BriefFacts = { date: /^\d{4}-\d{2}-\d{2}$/.test(raw.date) ? raw.date : "" };
  if (raw.unpaidInvoices)
    out.unpaidInvoices = {
      open: count(raw.unpaidInvoices.open),
      overdue: count(raw.unpaidInvoices.overdue),
    };
  if (raw.trialsToday) out.trialsToday = { sessions: count(raw.trialsToday.sessions) };
  if (raw.sessionsToday) out.sessionsToday = day(raw.sessionsToday);
  if (raw.absencesToday) out.absencesToday = { staffAway: count(raw.absencesToday.staffAway) };
  if (raw.expiringCredentials)
    out.expiringCredentials = { staff: count(raw.expiringCredentials.staff) };
  if (raw.registersToTake) out.registersToTake = { count: count(raw.registersToTake.count) };
  let withheld = count(raw.childrenWithoutAiConsent);
  if (raw.children) {
    const kept: BriefChildFact[] = [];
    for (const c of raw.children) {
      const firstName = briefFirstName(c.firstName);
      if (!firstName || kept.length >= BRIEF_CHILDREN_MAX) {
        withheld++;
        continue;
      }
      const d = day({ count: c.sessionsToday, firstAt: c.firstAt });
      kept.push({ firstName, sessionsToday: d.count, firstAt: d.firstAt });
    }
    out.children = kept;
  }
  if (withheld) out.childrenWithoutAiConsent = Math.min(withheld, BRIEF_COUNT_MAX);
  if (raw.familyInvoices)
    out.familyInvoices = {
      open: count(raw.familyInvoices.open),
      overdue: count(raw.familyInvoices.overdue),
    };
  if (raw.mySessionsToday) out.mySessionsToday = day(raw.mySessionsToday);
  return out;
}

/** Whether there is anything to brief on (no model call otherwise). */
export function briefHasContent(f: BriefFacts): boolean {
  const n = (v: number | undefined) => (v ?? 0) > 0;
  return (
    n(f.unpaidInvoices?.open) ||
    n(f.unpaidInvoices?.overdue) ||
    n(f.trialsToday?.sessions) ||
    n(f.sessionsToday?.count) ||
    n(f.absencesToday?.staffAway) ||
    n(f.expiringCredentials?.staff) ||
    n(f.registersToTake?.count) ||
    (f.children ?? []).some((c) => c.sessionsToday > 0) ||
    n(f.familyInvoices?.open) ||
    n(f.mySessionsToday?.count)
  );
}

/** Why a run sent nothing (stored on the run row; a word, never text). */
export type BriefSkipReason =
  | "consent_missing"
  | "ai_off"
  | "minor"
  | "not_member"
  | "not_eligible"
  | "not_permitted"
  | "nothing_to_say"
  | "held"
  /** The academy's AI policy (ACA-2744) has the brief off for the member's roles. */
  | "policy_off";

/**
 * The gates before anything is read for a member, in order: their role covers something; never an
 * athlete under 18 (an unreadable age counts as under 18); their AI permissions allow scheduled
 * briefs; AI is on for the academy (its switch, the current notice, the kill switch). Null: go on.
 */
export function briefGate(o: {
  sections: number;
  minor: boolean;
  permitted: boolean;
  aiOn: boolean;
}): BriefSkipReason | null {
  if (o.sections <= 0) return "not_eligible";
  if (o.minor) return "minor";
  if (!o.permitted) return "not_permitted";
  if (!o.aiOn) return "ai_off";
  return null;
}

/**
 * Where one brief goes: the app's own copy always; email only when the channel gate
 * (`channelDelivery` with `brief: true`) let it through and withheld no child, because the text
 * names the children it was written with. `email` null: email was not chosen.
 */
export function briefDeliveryChannels(
  email: { allowed: boolean; withheld: number } | null,
): BriefChannel[] {
  return email !== null && email.allowed && email.withheld === 0 ? ["in_app", "email"] : ["in_app"];
}

/**
 * A family's children as a brief may name them: only a child with a current AI yes and a usable
 * first name, at most `BRIEF_CHILDREN_MAX`; every other child is a count.
 */
export function briefChildren<T extends { id: string; firstName: string }>(
  children: readonly T[],
  allowed: ReadonlySet<string>,
): { named: { child: T; firstName: string }[]; withheld: number } {
  const named: { child: T; firstName: string }[] = [];
  let withheld = 0;
  for (const c of children) {
    const firstName = briefFirstName(c.firstName);
    if (!allowed.has(c.id) || !firstName || named.length >= BRIEF_CHILDREN_MAX) withheld++;
    else named.push({ child: c, firstName });
  }
  return { named, withheld };
}

interface SessionLike {
  event: { startsAt: string; status: string; kind: string };
}

/** A day's sessions that are on: how many, and the first one's local start in `tz`. */
export function daySessionsOf(items: readonly SessionLike[], tz: string): DaySessions {
  const on = items
    .filter((s) => s.event.status !== "cancelled")
    .sort((a, b) => a.event.startsAt.localeCompare(b.event.startsAt));
  const first = on[0];
  return { count: on.length, firstAt: first ? localTimeOf(first.event.startsAt, tz) : null };
}

/** Invoice states that still want money (agent/tools/finance-rule.ts `OPEN`). */
const OPEN_INVOICE = new Set(["issued", "partially_paid", "overdue"]);

interface InvoiceLike {
  status: string;
  dueOn: string | null;
  amountDue: { amountMinor: number };
}

/** Open invoices with something due, and how many of them are past their due date. */
export function invoiceCountsOf(
  invoices: readonly InvoiceLike[],
  today: string,
): { open: number; overdue: number } {
  const open = invoices.filter((i) => OPEN_INVOICE.has(i.status) && i.amountDue.amountMinor > 0);
  return { open: open.length, overdue: open.filter((i) => !!i.dueOn && i.dueOn < today).length };
}

/** The model's task for one brief. */
export const BRIEF_TASK = [
  "Write this person's morning brief for today from the facts only.",
  "One short greeting line, then one short line per fact that is not zero, most urgent first:",
  "overdue invoices, expiring credentials, staff away, registers to take, then today's trials and sessions.",
  "Quote every number exactly as given and never add one. Name a child only by a first name given",
  "in the facts and never name anyone else; children without AI consent are a count only.",
  "No health, medical or safeguarding words, no contact details, no advice. At most 8 lines.",
].join(" ");

/** The engine's output cap for one brief. */
export const BRIEF_MAX_OUTPUT_TOKENS = 400;
/** The brief text as kept and sent: at most this many characters. */
export const BRIEF_TEXT_MAX = 1_200;

/** The prompt the model gets: the task and the allow-listed facts, nothing else. */
export function briefPrompt(f: BriefFacts): string {
  return [`Task: ${BRIEF_TASK}`, `Facts (JSON): ${JSON.stringify(briefFacts(f))}`].join("\n\n");
}

export type BriefTextProblem = "empty" | "too_long" | "contact_detail";

/**
 * What stops a brief text from going anywhere (beside the draft checks every AI text passes): an
 * empty or over-long text, or a contact detail (a brief never carries one).
 */
export function briefTextProblems(text: string): BriefTextProblem[] {
  const t = text.trim();
  const out: BriefTextProblem[] = [];
  if (!t) out.push("empty");
  if ([...t].length > BRIEF_TEXT_MAX) out.push("too_long");
  if (contactDetailsIn(t).length) out.push("contact_detail");
  return out;
}

// --- the opt-out link -----------------------------------------------------------------------------

/** The page every brief's opt-out link opens (apps/academorix/console/src/routes/ai-brief-stop.tsx). */
export const BRIEF_STOP_PATH = "/ai/brief/stop";
const STOP_TOKEN = /^bs\.[A-Za-z0-9_-]{43}$/;

export const isBriefStopToken = (v: unknown): v is string =>
  typeof v === "string" && STOP_TOKEN.test(v);

/** A fresh opt-out token for one brief: 256 random bits. */
export function newBriefStopToken(): string {
  return `bs.${randomBytes(32).toString("base64url")}`;
}

/** What is stored for a token: its SHA-256 (hex), never the token. */
export function briefStopHash(token: string): string {
  return createHash("sha256").update(`assistant-brief-stop:v1:${token}`).digest("hex");
}

/** The opt-out link on the console's origin; null for an origin that isn't https (or localhost). */
export function briefStopUrl(base: string, token: string): string | null {
  let origin: URL;
  try {
    origin = new URL(base);
  } catch {
    return null;
  }
  const local =
    origin.protocol === "http:" &&
    (origin.hostname === "localhost" || origin.hostname === "127.0.0.1");
  if ((origin.protocol !== "https:" && !local) || origin.username || origin.password) return null;
  if (!isBriefStopToken(token)) return null;
  const url = new URL(BRIEF_STOP_PATH, origin.origin);
  // ACA-2952: the token rides in the fragment, never the query.
  url.hash = new URLSearchParams({ t: token }).toString();
  return url.toString();
}

// --- the words ------------------------------------------------------------------------------------

interface BriefWords {
  inboxTitle: string;
  pushTitle: string;
  pushBody: string;
  emailTitle: string;
  stopLine: (url: string) => string;
  stopped: string;
  already: string;
  closed: string;
}

/** The fixed words per language. ar / ru are for native read before the flag goes on anywhere. */
export const BRIEF_WORDS: Readonly<Record<BriefLocale, BriefWords>> = {
  en: {
    inboxTitle: "Morning brief (Academorix AI)",
    pushTitle: "Your morning brief is ready",
    pushBody: "Open Academorix to read it.",
    emailTitle: "Your Academorix morning brief",
    stopLine: (url) => `Stop these briefs: ${url}`,
    stopped: "Your morning brief is off. It won't come again unless you switch it back on.",
    already: "Your morning brief is already off.",
    closed:
      "This link can't be used here. Switch to the academy that sent the brief, or turn the brief off in Academorix AI settings.",
  },
  ar: {
    inboxTitle: "الموجز الصباحي (أكاديموريكس AI)",
    pushTitle: "موجزك الصباحي جاهز",
    pushBody: "افتح أكاديموريكس لقراءته.",
    emailTitle: "موجزك الصباحي من أكاديموريكس",
    stopLine: (url) => `لإيقاف هذه الموجزات: ${url}`,
    stopped: "تم إيقاف موجزك الصباحي. لن يصلك مرة أخرى ما لم تُعِد تشغيله.",
    already: "موجزك الصباحي متوقف بالفعل.",
    closed:
      "لا يمكن استخدام هذا الرابط هنا. انتقل إلى الأكاديمية التي أرسلت الموجز، أو أوقف الموجز من إعدادات أكاديموريكس AI.",
  },
  ru: {
    inboxTitle: "Утренняя сводка (Academorix AI)",
    pushTitle: "Ваша утренняя сводка готова",
    pushBody: "Откройте Academorix, чтобы прочитать её.",
    emailTitle: "Ваша утренняя сводка Academorix",
    stopLine: (url) => `Отключить эти сводки: ${url}`,
    stopped: "Утренняя сводка отключена. Она больше не придёт, пока вы снова её не включите.",
    already: "Утренняя сводка уже отключена.",
    closed:
      "Эту ссылку нельзя использовать здесь. Перейдите в академию, которая прислала сводку, или отключите сводку в настройках Academorix AI.",
  },
};

export const briefWords = (locale: unknown): BriefWords => BRIEF_WORDS[asBriefLocale(locale)];

// --- the notifications ----------------------------------------------------------------------------

export interface BriefIntent {
  category: "schedule";
  kind: "ai_brief_ready";
  dedupeKey: string;
  recipientUserId: string;
  title: string;
  body: string;
  channels: ("in_app" | "push" | "email")[];
  data: { draftId: string; periodKey: string };
}

/** The dedupe prefix of a brief's notifications (one per person and local date). */
export const briefDedupeKey = (userId: string, date: string) =>
  `ai-morning-brief:${date}:${userId}`;

/**
 * The notifications one brief sends, each deduped on the person and the local date (a retried
 * run sends nothing new):
 *   - the inbox row with the text and the opt-out line (in-app only);
 *   - a push that only says it is ready (never a name, a number or a detail);
 *   - with email chosen, the email with a fixed subject (no name, no number) and the same text.
 */
export function briefIntents(o: {
  recipientUserId: string;
  locale: BriefLocale;
  date: string;
  draftId: string;
  text: string;
  stopUrl: string;
  email: boolean;
}): BriefIntent[] {
  const w = BRIEF_WORDS[o.locale];
  const key = briefDedupeKey(o.recipientUserId, o.date);
  const body = `${o.text.trim()}\n\n${w.stopLine(o.stopUrl)}`;
  const base: Pick<BriefIntent, "category" | "kind" | "recipientUserId" | "data"> = {
    category: "schedule",
    kind: "ai_brief_ready",
    recipientUserId: o.recipientUserId,
    data: { draftId: o.draftId, periodKey: o.date },
  };
  const out: BriefIntent[] = [
    { ...base, dedupeKey: `${key}:inbox`, title: w.inboxTitle, body, channels: ["in_app"] },
    {
      ...base,
      dedupeKey: `${key}:push`,
      title: w.pushTitle,
      body: w.pushBody,
      channels: ["push"],
    },
  ];
  if (o.email)
    out.push({
      ...base,
      dedupeKey: `${key}:email`,
      title: w.emailTitle,
      body,
      channels: ["email"],
    });
  return out;
}

// --- WhatsApp and Telegram (sent once the person's link exists, ACA-2718) --------------------------

/** The quick-reply id on the WhatsApp template's button: a press opens the follow-up. */
export const BRIEF_READ_REPLY = "ax.brief.read";
/** The reply id of the "Stop these briefs" button under a brief in a chat app. */
export const BRIEF_STOP_REPLY = "ax.brief.stop";

/** What a reply id from a chat app means for the brief, or null when it isn't the brief's. */
export function briefReply(id: unknown): "read" | "stop" | null {
  if (id === BRIEF_READ_REPLY) return "read";
  if (id === BRIEF_STOP_REPLY) return "stop";
  return null;
}

/** The brief's date as a WhatsApp template parameter: the day only, never a name or a count. */
export function briefTemplateDate(date: string, locale: BriefLocale): string {
  const [y, m, d] = date.split("-").map(Number);
  const at = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1, 12));
  return new Intl.DateTimeFormat(`${locale}-u-nu-latn`, {
    timeZone: "UTC",
    day: "numeric",
    month: "long",
  }).format(at);
}

export type BriefWhatsAppPlan =
  | { mode: "session"; text: string; stopReply: typeof BRIEF_STOP_REPLY }
  | {
      mode: "template";
      template: { key: "morning_brief"; params: [string]; replyId: typeof BRIEF_READ_REPLY };
    };

/**
 * The brief on WhatsApp: inside the 24-hour window the person opened, the text with a stop
 * button; outside it only the approved Utility template, whose one variable is the date, so Meta
 * sees no count and no name. The template's button replies `ax.brief.read`, which opens the window:
 * the follow-up (`briefReply` → "read") is the session form.
 */
export function briefWhatsAppPlan(o: {
  windowOpen: boolean;
  text: string;
  date: string;
  locale: BriefLocale;
}): BriefWhatsAppPlan {
  if (o.windowOpen) return { mode: "session", text: o.text.trim(), stopReply: BRIEF_STOP_REPLY };
  return {
    mode: "template",
    template: {
      key: "morning_brief",
      params: [briefTemplateDate(o.date, o.locale)],
      replyId: BRIEF_READ_REPLY,
    },
  };
}
