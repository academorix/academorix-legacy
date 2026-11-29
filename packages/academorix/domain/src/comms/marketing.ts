/**
 * Marketing (spec 048) — the pure rules the marketing service, notifications, the console and
 * the mobile app share: channels, the consent ledger, personalisation, SMS segments, the
 * campaign state machine, quiet hours and frequency caps, the audience age rule, opt-out
 * keywords and unsubscribe wording.
 *
 * Promotional messages are category `marketing` (never mandatory, opt-in only). Recipients are
 * guardians and adult athletes (18+) — never a minor — and a promotional send needs an
 * effective opt-in for that person, channel and academy.
 */
import type { Iso, IsoDate } from "../core/ids";
import { inQuietHours, nextLocalTime, parseClock, type QuietHours } from "./notifications";
import { ageOn } from "../people/people";

// ───────────────────────────── channels and providers ─────────────────────────────

/** Channels a campaign can use in Phase 1 (+ SMS by owner decision). WhatsApp is Phase 2. */
export const MARKETING_CHANNELS = [
  "email",
  "push",
  "in_app",
  "sms",
] as const satisfies readonly MarketingChannel[];
/** Spelled out (not `typeof …[number]`): Encore's schema parser reads wire types. */
export type MarketingChannel = "email" | "push" | "in_app" | "sms";
export const isMarketingChannel = (c: string): c is MarketingChannel =>
  (MARKETING_CHANNELS as readonly string[]).includes(c);

/** The SMS port's adapters. The academy admin picks one. */
export const SMS_PROVIDERS = ["unifonic", "twilio"] as const satisfies readonly SmsProviderId[];
/** Spelled out (not `typeof …[number]`): Encore's schema parser reads wire types. */
export type SmsProviderId = "unifonic" | "twilio";
export const isSmsProvider = (p: string): p is SmsProviderId =>
  (SMS_PROVIDERS as readonly string[]).includes(p);

/**
 * `managed`: Academorix's own provider account (platform credentials, `secret()`s).
 * `byo`: the academy's own account; credentials are write-only and encrypted at rest.
 */
export const ACCOUNT_MODELS = ["managed", "byo"] as const satisfies readonly AccountModel[];
/** Spelled out (not `typeof …[number]`): Encore's schema parser reads wire types. */
export type AccountModel = "managed" | "byo";

/** Provider config lifecycle: a channel sends only while `verified`. */
export type ProviderStatus = "unconfigured" | "unverified" | "verified" | "paused";

// ───────────────────────────── consent ledger ─────────────────────────────

export const CONSENT_SOURCES = [
  "registration",
  "console_staff",
  "mobile_self",
  "keyword",
  "link",
  "import_declared",
] as const satisfies readonly ConsentSource[];
/** Spelled out (not `typeof …[number]`): Encore's schema parser reads wire types. */
export type ConsentSource =
  | "registration"
  | "console_staff"
  | "mobile_self"
  | "keyword"
  | "link"
  | "import_declared";

export type ConsentValue = "opt_in" | "opt_out" | "pending_double_opt_in";
export type EffectiveConsentValue = "opt_in" | "opt_out" | "none";

export interface ConsentRecordLike {
  channel: string;
  value: ConsentValue;
  source: ConsentSource;
  /** ISO time the record was made. */
  at: Iso;
}

/**
 * The effective consent for one channel: the latest record wins (ties: an opt-out wins, so a
 * concurrent opt-out can never be shadowed). `import_declared` or a pending double opt-in is
 * not an opt-in.
 */
export function effectiveConsent(
  ledger: readonly ConsentRecordLike[],
  channel: string,
): EffectiveConsentValue {
  let latest: ConsentRecordLike | null = null;
  for (const r of ledger) {
    if (r.channel !== channel) continue;
    if (!latest || r.at > latest.at || (r.at === latest.at && r.value === "opt_out")) latest = r;
  }
  if (!latest) return "none";
  if (latest.value === "opt_out") return "opt_out";
  if (latest.value === "pending_double_opt_in" || latest.source === "import_declared")
    return "none";
  return "opt_in";
}

/** The consent text shown at capture; the version is recorded on every opt-in. */
export const DEFAULT_CONSENT_TEXT_VERSION = "2026-10-v1";

// ───────────────────────────── personalisation ─────────────────────────────

/**
 * Fields a template may use — non-sensitive only. Never a child's name, date of birth or any
 * medical / safeguarding detail (AGENTS.md PII table).
 */
export const PERSONALISATION_FIELDS = [
  "first_name",
  "academy_name",
  "team_name",
] as const satisfies readonly PersonalisationField[];
/** Spelled out (not `typeof …[number]`): Encore's schema parser reads wire types. */
export type PersonalisationField = "first_name" | "academy_name" | "team_name";

const PLACEHOLDER = /\{\{\s*([^{}]*?)\s*\}\}/g;

/** Every `{{ field }}` name in a text, in order of appearance (duplicates kept once). */
export function placeholdersIn(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(PLACEHOLDER)) {
    const name = m[1] ?? "";
    if (!out.includes(name)) out.push(name);
  }
  return out;
}

/** Placeholders outside the allow-list (empty = the text is valid). */
export function unknownFields(text: string): string[] {
  return placeholdersIn(text).filter(
    (f) => !(PERSONALISATION_FIELDS as readonly string[]).includes(f),
  );
}

/** Replace placeholders; a missing value becomes "" and an unknown field is left untouched. */
export function personalise(
  text: string,
  values: Partial<Record<PersonalisationField, string | null>>,
): string {
  return text.replace(PLACEHOLDER, (all, raw: string) => {
    const f = raw.trim();
    if (!(PERSONALISATION_FIELDS as readonly string[]).includes(f)) return all;
    return values[f as PersonalisationField] ?? "";
  });
}

// ───────────────────────────── content ─────────────────────────────

export const MARKETING_LOCALES = ["en", "ar", "ru"] as const satisfies readonly MarketingLocale[];
/** Spelled out (not `typeof …[number]`): Encore's schema parser reads wire types. */
export type MarketingLocale = "en" | "ar" | "ru";

/**
 * A closed block schema for email templates. Spelled out (not `typeof …[number]`): Encore's
 * schema parser reads wire types.
 */
export type EmailBlock =
  | { t: "heading"; text: string }
  | { t: "text"; text: string }
  | { t: "button"; label: string; url: string }
  | { t: "image"; url: string; alt: string }
  | { t: "divider" };

/** One language's copy. `subject` is email only; `title` is push / in-app only. */
export interface MarketingCopy {
  subject?: string | null;
  title?: string | null;
  body: string;
  /** Structured blocks (email channel only). */
  blocks?: EmailBlock[];
}

/** Content per channel per language. A channel without its own copy uses `default`. */
export type MarketingContent = {
  default: Partial<Record<MarketingLocale, MarketingCopy>>;
} & Partial<Record<MarketingChannel, Partial<Record<MarketingLocale, MarketingCopy>>>>;

/** The copy for a channel + language, falling back to the channel's English, then `default`. */
export function copyFor(
  content: MarketingContent,
  channel: MarketingChannel,
  locale: MarketingLocale,
): MarketingCopy | null {
  const ch = content[channel];
  return ch?.[locale] ?? content.default[locale] ?? ch?.en ?? content.default.en ?? null;
}

/** Limits per field (SMS is bounded by segments, not here). */
export const CONTENT_LIMITS = { subject: 150, title: 80, body: 4000 } as const;

/** Problems with a content block (empty = valid): unknown fields, missing body, lengths. */
export function validateContent(content: MarketingContent): string[] {
  const problems: string[] = [];
  const blocks: [string, MarketingCopy][] = [];
  for (const [key, langs] of Object.entries(content)) {
    if (!langs) continue;
    for (const [lang, copy] of Object.entries(langs as Record<string, MarketingCopy>)) {
      if (!(MARKETING_LOCALES as readonly string[]).includes(lang)) {
        problems.push(`${key}: language ${lang} is not available yet`);
        continue;
      }
      if (copy) blocks.push([`${key}.${lang}`, copy]);
    }
  }
  if (!content.default?.en && !content.default?.ar && blocks.length === 0)
    problems.push("Write the message");
  for (const [where, copy] of blocks) {
    const hasBlocks = copy.blocks && copy.blocks.length > 0;
    if (!copy.body?.trim() && !hasBlocks) problems.push(`${where}: write the message`);
    for (const [field, text] of [
      ["subject", copy.subject],
      ["title", copy.title],
      ["body", copy.body],
    ] as const) {
      if (!text) continue;
      if (text.length > CONTENT_LIMITS[field])
        problems.push(`${where}: ${field} is longer than ${CONTENT_LIMITS[field]} characters`);
      for (const f of unknownFields(text))
        problems.push(`${where}: {{${f}}} is not a personalisation field`);
    }
    if (copy.blocks) {
      for (const p of validateBlocks(copy.blocks)) problems.push(`${where}: ${p}`);
    }
  }
  return problems;
}

/** Problems with email blocks (empty = valid). */
export function validateBlocks(blocks: EmailBlock[]): string[] {
  const problems: string[] = [];
  if (blocks.length > 30) problems.push("too many blocks (max 30)");
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i]!;
    const at = `block ${i + 1}`;
    if (b.t === "heading") {
      if (b.text.length > 150) problems.push(`${at}: heading longer than 150 characters`);
      for (const f of unknownFields(b.text))
        problems.push(`${at}: {{${f}}} is not a personalisation field`);
    } else if (b.t === "text") {
      if (b.text.length > 4000) problems.push(`${at}: text longer than 4000 characters`);
      for (const f of unknownFields(b.text))
        problems.push(`${at}: {{${f}}} is not a personalisation field`);
    } else if (b.t === "button") {
      if (b.label.length > 60) problems.push(`${at}: button label longer than 60 characters`);
      for (const f of unknownFields(b.label))
        problems.push(`${at}: {{${f}}} is not a personalisation field`);
      let url: URL;
      try {
        url = new URL(b.url);
      } catch {
        problems.push(`${at}: invalid URL`);
        continue;
      }
      if (url.protocol !== "https:") problems.push(`${at}: URL must be https`);
      for (const f of unknownFields(b.url))
        problems.push(`${at}: {{${f}}} is not a personalisation field`);
    } else if (b.t === "image") {
      if (!/^https:\/\/[^\s]+$/.test(b.url)) problems.push(`${at}: image URL must be https`);
      if (!b.alt?.trim()) problems.push(`${at}: image alt text is required`);
      else if (b.alt.length > 200) problems.push(`${at}: alt text longer than 200 characters`);
      if (b.alt) {
        for (const f of unknownFields(b.alt))
          problems.push(`${at}: {{${f}}} is not a personalisation field`);
      }
    } else if (b.t === "divider") {
      // nothing to validate
    } else {
      problems.push(`${at}: unknown block type`);
    }
  }
  return problems;
}

/** Personalise placeholders in blocks. */
export function personaliseBlocks(
  blocks: EmailBlock[],
  values: Partial<Record<PersonalisationField, string | null>>,
): EmailBlock[] {
  return blocks.map((b) => {
    if (b.t === "heading") return { t: "heading" as const, text: personalise(b.text, values) };
    if (b.t === "text") return { t: "text" as const, text: personalise(b.text, values) };
    if (b.t === "button")
      return {
        t: "button" as const,
        label: personalise(b.label, values),
        url: personalise(b.url, values),
      };
    if (b.t === "image")
      return { t: "image" as const, url: b.url, alt: personalise(b.alt, values) };
    return b;
  });
}

// ───────────────────────────── SMS segments ─────────────────────────────

const GSM7_BASIC =
  "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà";
const GSM7_EXTENDED = "^{}\\[~]|€\f";

export interface SmsSegments {
  encoding: "gsm7" | "ucs2";
  /** Characters as the network counts them (extended GSM characters count twice). */
  units: number;
  segments: number;
  /** Characters left in the current segment. */
  remaining: number;
}

/** GSM-7 vs UCS-2 (Arabic is always UCS-2) and the segment count the provider will bill. */
export function smsSegments(text: string): SmsSegments {
  let gsm = true;
  let units = 0;
  for (const ch of text) {
    if (GSM7_BASIC.includes(ch)) units += 1;
    else if (GSM7_EXTENDED.includes(ch)) units += 2;
    else {
      gsm = false;
      break;
    }
  }
  if (!gsm) {
    // UCS-2 counts UTF-16 code units (an emoji is two).
    units = text.length;
    const segments = units === 0 ? 0 : units <= 70 ? 1 : Math.ceil(units / 67);
    const cap = segments <= 1 ? 70 : segments * 67;
    return { encoding: "ucs2", units, segments, remaining: cap - units };
  }
  const segments = units === 0 ? 0 : units <= 160 ? 1 : Math.ceil(units / 153);
  const cap = segments <= 1 ? 160 : segments * 153;
  return { encoding: "gsm7", units, segments, remaining: cap - units };
}

// ───────────────────────────── opt-out keywords and footers ─────────────────────────────

/** Inbound words that opt the sender out (EN + Arabic + Russian keywords, Open Question 6). */
export const STOP_KEYWORDS = [
  "stop",
  "stopall",
  "unsubscribe",
  "cancel",
  "end",
  "quit",
  "إيقاف",
  "ايقاف",
  "توقف",
  "الغاء",
  "إلغاء",
  "стоп",
  "отписаться",
  "отписка",
] as const;

/** Whether an inbound message is an opt-out keyword (whole message, case and spacing ignored). */
export function isStopKeyword(text: string): boolean {
  const t = text
    .trim()
    .toLowerCase()
    .replace(/[.!؟?]+$/u, "");
  return (STOP_KEYWORDS as readonly string[]).includes(t);
}

/** The opt-out line every promotional SMS ends with (6.2). */
export function smsOptOutLine(locale: MarketingLocale): string {
  return locale === "ar"
    ? "لإيقاف الرسائل أرسل STOP"
    : locale === "ru"
      ? "Ответьте STOP, чтобы отписаться"
      : "Reply STOP to opt out";
}

/** The preference line every promotional push / in-app message carries (6.2). */
export function preferenceLine(locale: MarketingLocale): string {
  return locale === "ar"
    ? "يمكنك إيقاف الرسائل التسويقية من إعدادات الإشعارات."
    : locale === "ru"
      ? "Отключите маркетинговые сообщения в настройках уведомлений."
      : "Turn off marketing messages in notification settings.";
}

/** The reply sent once after an opt-out keyword. */
export function stopConfirmation(locale: MarketingLocale, academy: string): string {
  return locale === "ar"
    ? `تم إيقاف الرسائل التسويقية من ${academy}. لن تصلك رسائل أخرى.`
    : locale === "ru"
      ? `Вы отписались от маркетинговых сообщений ${academy}. Больше сообщения не будут отправляться.`
      : `You're unsubscribed from ${academy} marketing messages. No more will be sent.`;
}

// ───────────────────────────── policy: quiet hours, caps, approval ─────────────────────────────

export interface MarketingPolicy {
  /** Academy-local window during which promotional sends are held. */
  quietHours: { start: string; end: string };
  /** Max promotional messages per recipient per channel per rolling 7 days. */
  frequencyCap: number;
  /** A campaign with more recipients than this needs a second member's approval. */
  approvalThreshold: number;
  /** IANA zone of the academy. */
  timezone: string;
}

export const MARKETING_DEFAULTS: MarketingPolicy = {
  quietHours: { start: "21:00", end: "08:00" },
  frequencyCap: 3,
  approvalThreshold: 200,
  timezone: "Asia/Dubai",
};

/**
 * Legal floor (UAE TDRA: no promotional SMS 21:00–07:00): quiet hours must start no later than
 * 21:00 and end no earlier than 07:00. The cap is 1–7 per week; the threshold 1–100,000.
 */
export function validatePolicy(p: Omit<MarketingPolicy, "timezone">): string[] {
  const out: string[] = [];
  let start: number;
  let end: number;
  try {
    start = parseClock(p.quietHours.start);
    end = parseClock(p.quietHours.end);
  } catch {
    return ["Quiet hours are HH:MM"];
  }
  // The window must contain 21:00–07:00: it starts in [12:00, 21:00] and ends in [07:00, 12:00].
  if (start < 12 * 60 || start > 21 * 60) out.push("Quiet hours must start by 21:00");
  if (end < 7 * 60 || end > 12 * 60) out.push("Quiet hours must end at 07:00 or later");
  if (!Number.isInteger(p.frequencyCap) || p.frequencyCap < 1 || p.frequencyCap > 7)
    out.push("The frequency cap is 1 to 7 messages a week");
  if (
    !Number.isInteger(p.approvalThreshold) ||
    p.approvalThreshold < 1 ||
    p.approvalThreshold > 100_000
  )
    out.push("The approval threshold is 1 to 100,000 recipients");
  return out;
}

const quiet = (p: MarketingPolicy): QuietHours => ({
  enabled: true,
  start: p.quietHours.start,
  end: p.quietHours.end,
});

/** `at` itself when outside quiet hours, else the end of the quiet window (academy time). */
export function nextAllowedSendAt(at: Date, policy: MarketingPolicy): Date {
  if (!inQuietHours(quiet(policy), policy.timezone, at)) return at;
  return nextLocalTime(policy.quietHours.end, policy.timezone, at);
}

export type CampaignSchedule =
  | { kind: "now" }
  | { kind: "at"; at: Iso }
  /** Every listed weekday (0 = Sunday) at `time` academy-local, until `until` (inclusive). */
  | { kind: "weekly"; days: number[]; time: string; until?: IsoDate | null };

/** Problems with a schedule (empty = valid). */
export function validateSchedule(s: CampaignSchedule, now: Date): string[] {
  if (s.kind === "now") return [];
  if (s.kind === "at") {
    const t = Date.parse(s.at);
    if (Number.isNaN(t)) return ["Pick a date and time"];
    if (t < now.getTime() - 60_000) return ["The send time is in the past"];
    return [];
  }
  const out: string[] = [];
  if (!s.days.length || s.days.some((d) => !Number.isInteger(d) || d < 0 || d > 6))
    out.push("Pick at least one weekday");
  try {
    parseClock(s.time);
  } catch {
    out.push("Pick a time");
  }
  if (s.until && !/^\d{4}-\d{2}-\d{2}$/.test(s.until)) out.push("The end date is YYYY-MM-DD");
  return out;
}

function localWeekday(d: Date, timeZone: string): number {
  const w = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short" }).format(d);
  return ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(w);
}

function localDate(d: Date, timeZone: string): IsoDate {
  return new Intl.DateTimeFormat("en-CA", { timeZone }).format(d);
}

/**
 * The next `count` send times of a schedule after `after`, each already moved out of quiet
 * hours (2.5 — the console shows the first three).
 */
export function sendTimes(
  s: CampaignSchedule,
  policy: MarketingPolicy,
  after: Date,
  count = 3,
): Date[] {
  if (s.kind === "now") return [nextAllowedSendAt(after, policy)];
  if (s.kind === "at") return [nextAllowedSendAt(new Date(s.at), policy)];
  const out: Date[] = [];
  let cursor = new Date(after.getTime() - 60_000);
  for (let i = 0; i < 8 * 7 && out.length < count; i++) {
    const next = nextLocalTime(s.time, policy.timezone, cursor);
    cursor = next;
    if (!s.days.includes(localWeekday(next, policy.timezone))) continue;
    if (s.until && localDate(next, policy.timezone) > s.until) break;
    if (next.getTime() < after.getTime() - 60_000) continue;
    out.push(nextAllowedSendAt(next, policy));
  }
  return out;
}

/** Whether one more message fits under the cap, given this recipient-channel's past sends. */
export function underFrequencyCap(sentAt: readonly Date[], now: Date, cap: number): boolean {
  const since = now.getTime() - 7 * 86_400_000;
  return sentAt.filter((d) => d.getTime() > since && d.getTime() <= now.getTime()).length < cap;
}

/** Approval is required above the threshold (2.6). */
export const needsApproval = (recipients: number, threshold: number) => recipients > threshold;

// ───────────────────────────── campaign state machine ─────────────────────────────

export const CAMPAIGN_STATES = [
  "draft",
  "scheduled",
  "awaiting_approval",
  "sending",
  "sent",
  "cancelled",
] as const satisfies readonly CampaignState[];
/** Spelled out (not `typeof …[number]`): Encore's schema parser reads wire types. */
export type CampaignState =
  | "draft"
  | "scheduled"
  | "awaiting_approval"
  | "sending"
  | "sent"
  | "cancelled";

const CAMPAIGN_TRANSITIONS: Record<CampaignState, readonly CampaignState[]> = {
  draft: ["scheduled", "awaiting_approval", "cancelled"],
  awaiting_approval: ["scheduled", "draft", "cancelled"],
  scheduled: ["sending", "draft", "cancelled"],
  // A weekly campaign returns to `scheduled` after each occurrence.
  sending: ["sent", "scheduled"],
  sent: [],
  cancelled: [],
};

export function canTransitionCampaign(from: CampaignState, to: CampaignState): boolean {
  return CAMPAIGN_TRANSITIONS[from].includes(to);
}

/** Content, audience and channels are editable only before anything is queued. */
export const campaignEditable = (s: CampaignState) => s === "draft" || s === "awaiting_approval";

// ───────────────────────────── automations ─────────────────────────────

/*
 * An automation: when someone joins a saved audience, wait `delayDays`, then send the message
 * once (per person × channel, consent-checked at send time like a campaign). People already in
 * the audience when it is first switched on are recorded and never messaged.
 */
export const AUTOMATION_STATUSES = [
  "draft",
  "active",
  "paused",
  "archived",
] as const satisfies readonly AutomationStatus[];
/** Spelled out (not `typeof …[number]`): Encore's schema parser reads wire types. */
export type AutomationStatus = "draft" | "active" | "paused" | "archived";

export const AUTOMATION_MAX_DELAY_DAYS = 90;

const AUTOMATION_TRANSITIONS: Record<AutomationStatus, readonly AutomationStatus[]> = {
  draft: ["active", "archived"],
  active: ["paused", "archived"],
  paused: ["active", "archived"],
  archived: [],
};

export function canTransitionAutomation(from: AutomationStatus, to: AutomationStatus): boolean {
  return AUTOMATION_TRANSITIONS[from].includes(to);
}

// ───────────────────────────── audiences ─────────────────────────────

export const MARKETING_PERSONAS = [
  "guardian",
  "adult_athlete",
] as const satisfies readonly MarketingPersona[];
/** Spelled out (not `typeof …[number]`): Encore's schema parser reads wire types. */
export type MarketingPersona = "guardian" | "adult_athlete";

/** Filters over guardians and adult athletes (3.1, Phase 1 subset). */
export interface AudienceFilters {
  /** Branches (scope ids); empty = the whole academy. */
  scopeIds: string[];
  /** Teams; a guardian matches through their child's team. */
  teamIds: string[];
  sportKeys: string[];
  /** Empty = both personas. */
  personas: MarketingPersona[];
  /** Recipient's language for this academy; empty = any. */
  languages: MarketingLocale[];
  /** Only people with an effective opt-in on every listed channel. */
  consentChannels: MarketingChannel[];
  /** A household single send: exactly these users (≤ 10), still consent-checked. */
  userIds?: string[];
}

export const emptyAudience = (): AudienceFilters => ({
  scopeIds: [],
  teamIds: [],
  sportKeys: [],
  personas: [],
  languages: [],
  consentChannels: [],
});

export const MAX_SINGLE_SEND_RECIPIENTS = 10;

/** Adults only: an athlete is a Recipient from their 18th birthday (3.2). */
export const isAdult = (dob: IsoDate, on: Date) => ageOn(dob.slice(0, 10), on) >= 18;

// ───────────────────────────── analytics buckets ─────────────────────────────

export type AudienceBucket = "1" | "2_50" | "51_200" | "201_1000" | "1000_plus";

/** A recipient count as a catalogue enum (never the count itself). */
export function audienceBucket(n: number): AudienceBucket {
  if (n <= 1) return "1";
  if (n <= 50) return "2_50";
  if (n <= 200) return "51_200";
  if (n <= 1000) return "201_1000";
  return "1000_plus";
}

// ───────────────────────────── sends ─────────────────────────────

export const MARKETING_SEND_STATUSES = [
  "queued",
  "handed",
  "sent",
  "delivered",
  "failed",
  "bounced",
  "skipped",
] as const satisfies readonly MarketingSendStatus[];
/** Spelled out (not `typeof …[number]`): Encore's schema parser reads wire types. */
export type MarketingSendStatus =
  | "queued"
  | "handed"
  | "sent"
  | "delivered"
  | "failed"
  | "bounced"
  | "skipped";

/** Why a recipient-channel pair was not sent (counts in results, never a person's detail). */
export type MarketingSkipReason =
  | "no_consent"
  | "blocked"
  | "frequency_cap"
  | "no_address"
  | "channel_unavailable"
  | "provider_error";

/** How long after a send a signup or payment still counts as that campaign's conversion. */
export const CONVERSION_WINDOW_DAYS = 14;

export interface CampaignResults {
  recipients: number;
  sent: number;
  delivered: number;
  failed: number;
  skipped: number;
  opened: number;
  clicked: number;
  unsubscribed: number;
  /**
   * Signups and payments by someone this campaign reached, within CONVERSION_WINDOW_DAYS of
   * the send (last touch: the latest send before the event wins, one count per event).
   */
  conversions: number;
  byChannel: Partial<Record<MarketingChannel, Omit<CampaignResults, "byChannel" | "recipients">>>;
}

export function emptyResults(): CampaignResults {
  return {
    recipients: 0,
    sent: 0,
    delivered: 0,
    failed: 0,
    skipped: 0,
    opened: 0,
    clicked: 0,
    unsubscribed: 0,
    conversions: 0,
    byChannel: {},
  };
}

// ───────────────────────────── A/B tests (row 2.74, Phase 2) ─────────────────────────────

/*
 * A campaign may test 2–3 variants first: each variant (its own copy and / or channels; variant
 * `a` defaults to the campaign's own) goes to an even, random share of `testPercent` % of the
 * audience. After `waitHours` the variant with the best `metric` rate wins and everyone else
 * gets it. One-off campaigns only (now / at), never weekly or a single send.
 */
export const AB_VARIANT_KEYS = ["a", "b", "c"] as const satisfies readonly AbVariantKey[];
/** Spelled out (not `typeof …[number]`): Encore's schema parser reads wire types. */
export type AbVariantKey = "a" | "b" | "c";

export const AB_METRICS = [
  "delivered",
  "opened",
  "clicked",
  "conversions",
] as const satisfies readonly AbMetric[];
/** Spelled out (not `typeof …[number]`): Encore's schema parser reads wire types. */
export type AbMetric = "delivered" | "opened" | "clicked" | "conversions";

export interface AbVariant {
  key: AbVariantKey;
  /** null = the campaign's own content. */
  content?: MarketingContent | null;
  /** null = the campaign's own channels. */
  channels?: MarketingChannel[] | null;
}

export interface AbTest {
  variants: AbVariant[];
  /** Share of the audience that gets a variant first (the rest wait for the winner). */
  testPercent: number;
  metric: AbMetric;
  /** Hours between the test sends and picking the winner. */
  waitHours: number;
  /** Set by the dispatcher. */
  winner?: AbVariantKey | null;
  decideAt?: Iso | null;
  decidedAt?: Iso | null;
}

export const AB_LIMITS = { testPercent: [10, 50], waitHours: [1, 72] } as const;

/** Problems with an A/B setup (empty = valid). Content / channel checks are the caller's. */
export function validateAbTest(t: AbTest): string[] {
  const out: string[] = [];
  const keys = t.variants.map((v) => v.key);
  if (t.variants.length < 2 || t.variants.length > 3) out.push("An A/B test has 2 or 3 variants");
  if (keys.some((k, i) => k !== AB_VARIANT_KEYS[i])) out.push("Variants are A, B and C in order");
  if (
    !Number.isInteger(t.testPercent) ||
    t.testPercent < AB_LIMITS.testPercent[0] ||
    t.testPercent > AB_LIMITS.testPercent[1]
  )
    out.push("The test share is 10% to 50% of the audience");
  if (!(AB_METRICS as readonly string[]).includes(t.metric))
    out.push("Pick how the winner is chosen");
  if (
    !Number.isInteger(t.waitHours) ||
    t.waitHours < AB_LIMITS.waitHours[0] ||
    t.waitHours > AB_LIMITS.waitHours[1]
  )
    out.push("Wait 1 to 72 hours before picking the winner");
  if (t.variants.slice(1).some((v) => !v.content && !v.channels?.length))
    out.push("Each variant changes the message or the channels");
  return out;
}

/** FNV-1a: a stable, evenly spread number for a string (no crypto needed). */
function fnv1a(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * The variant a person gets in the test phase, or null when they wait for the winner. Stable
 * for (campaign, person): a re-run of the dispatcher assigns the same variant.
 */
export function abVariantFor(campaignId: string, userId: string, t: AbTest): AbVariantKey | null {
  const bucket = fnv1a(`${campaignId}:${userId}`) % 10_000;
  if (bucket >= t.testPercent * 100) return null;
  return t.variants[fnv1a(`${userId}:${campaignId}`) % t.variants.length]!.key;
}

/** Per-variant measures the winner is picked from (counts of sends, not people). */
export interface AbVariantStats {
  key: AbVariantKey;
  recipients: number;
  sent: number;
  delivered: number;
  opened: number;
  clicked: number;
  conversions: number;
}

/** The metric's rate per sent message (0 when nothing was sent). */
export const abRate = (s: AbVariantStats, metric: AbMetric) =>
  s.sent > 0 ? s[metric] / s.sent : 0;

/** The best rate wins; a tie (or no data) keeps the earlier variant, so `a` by default. */
export function pickAbWinner(stats: readonly AbVariantStats[], metric: AbMetric): AbVariantKey {
  let best: AbVariantStats | null = null;
  for (const s of [...stats].sort((x, y) => x.key.localeCompare(y.key)))
    if (!best || abRate(s, metric) > abRate(best, metric)) best = s;
  return best?.key ?? "a";
}

/** The copy and channels a variant sends (falling back to the campaign's own). */
export function abVariantMessage(
  campaign: { content: MarketingContent; channels: readonly MarketingChannel[] },
  t: AbTest | null | undefined,
  key: AbVariantKey | null | undefined,
): { content: MarketingContent; channels: MarketingChannel[] } {
  const v = key ? t?.variants.find((x) => x.key === key) : undefined;
  return {
    content: v?.content ?? campaign.content,
    channels: v?.channels?.length ? [...v.channels] : [...campaign.channels],
  };
}

// ───────────────────────────── CSV contact import (row 2.75, Phase 2) ─────────────────────────────

/** At most this many rows per import (larger lists: split the file). */
export const CONTACT_IMPORT_MAX_ROWS = 2000;

/** Split one CSV line (comma or semicolon; double quotes may wrap a field). */
function csvCells(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === "," || ch === ";" || ch === "\t") {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  out.push(cur);
  return out.map((c) => c.trim());
}

const EMAIL = /^[^\s@,;"<>]+@[^\s@,;"<>]+\.[^\s@,;"<>]+$/;

export interface ParsedContactCsv {
  /** Distinct, lower-cased email addresses, in file order. */
  emails: string[];
  /** Data rows read (blank lines and the header excluded). */
  rows: number;
  /** Rows without a valid email address. */
  invalid: number;
}

/**
 * Read a contact list: the column headed "email" (any case; "e-mail" too) when there is one,
 * else the first cell that looks like an address. Only addresses are read — every other
 * column (names, phones, notes) is ignored and never stored.
 */
export function parseContactCsv(text: string): ParsedContactCsv {
  const lines = text
    .replace(/^﻿/, "")
    .split(/\r?\n/)
    .filter((l) => l.trim() !== "");
  if (lines.length === 0) return { emails: [], rows: 0, invalid: 0 };
  const header = csvCells(lines[0]!).map((c) => c.toLowerCase().replace(/[^a-z]/g, ""));
  const col = header.findIndex((h) => h === "email" || h === "emailaddress");
  const hasHeader = col >= 0 || !csvCells(lines[0]!).some((c) => EMAIL.test(c));
  const data = hasHeader ? lines.slice(1) : lines;
  const seen = new Set<string>();
  const emails: string[] = [];
  let invalid = 0;
  for (const line of data) {
    const cells = csvCells(line);
    const raw = col >= 0 ? (cells[col] ?? "") : (cells.find((c) => EMAIL.test(c)) ?? "");
    const email = raw.toLowerCase();
    if (!EMAIL.test(email) || email.length > 254) {
      invalid++;
      continue;
    }
    if (!seen.has(email)) {
      seen.add(email);
      emails.push(email);
    }
  }
  return { emails, rows: data.length, invalid };
}

/** Days a double opt-in confirmation link stays valid (default of `marketing.importConfirmDays`). */
export const CONTACT_CONFIRM_DAYS_DEFAULT = 14;
