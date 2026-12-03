import { createHash } from "node:crypto";

import type { ErrorCode } from "@academorix/domain";

import { splitByConsent } from "./ai-consent-rule.function";
import { AI_KILL_MESSAGE } from "./policy/limits-rule";
import { ASSISTANT_CHANNELS } from "./residency";
import type { AssistantChannel } from "./security/channel-rules";

/*
 * Consent per assistant channel, STOP and unlink, transcript retention and the children rule
 * (ACA-2755, threat CN in apps/academorix/docs/src/internal/security/threat-model-ai-surface.md): the pure part. The I/O side
 * is consent-channels.ts; every channel adapter (ACA-2717, ACA-2733, ACA-2735, ACA-2737–2739)
 * and the morning brief (ACA-2736) ask it, and never keep a copy of these rules.
 *
 *   - Each person has a switch per channel (WhatsApp, Telegram, email, Apple) and one for the
 *     morning brief, per academy. Each change is a consent RECORD (who, when, how, which consent
 *     text): records are never edited, the latest one is the person's answer, and no record means
 *     no. A yes is recorded only by the person in the app, only while the academy's ceiling is
 *     open; a no (the switch, STOP, unlink) is recorded whatever the ceiling.
 *   - The academy's ceiling for a channel: the academy's AI switch (`ai.availability`) AND that
 *     channel's flag for the academy (`ai.channels.*`, `ai.morningBrief`; off in production). A
 *     closed ceiling stops the channel whatever the person said.
 *   - Typed text in a channel can only take away: an exact STOP (or UNLINK) withdraws consent
 *     (and unlinks) in every academy linked to that sender. No text, tool or model output ever
 *     records a yes or makes a link.
 *   - Nothing goes to a channel unless the gate passes: ceiling open, the person is eligible for
 *     AI (not an athlete under 18, not a role without AI), a live verified link, the person's yes
 *     for the channel and, for the brief, the brief's ceiling and the person's yes for it too.
 *   - Children: a child's data reaches a channel only with the academy's AI switch on and the
 *     child's guardian AI consent; every other child is only counted.
 *   - Channel transcripts are kept 90 days at most, whatever the platform's working-copy window
 *     says (that window is itself capped at 90 days, `RETENTION_WINDOWS`; ACA-2752 gap G4).
 *   - The kill switches (ACA-2746, `policy/limits-rule.ts`): the platform's `ai.engine`, the
 *     academy's AI switch and the channel's switch answer with the same fixed words as on every
 *     other AI surface (`AI_KILL_MESSAGE`); the link is the grant (unlink is its revoke).
 */

const DAY = 86_400_000;

/** A switch a person has per academy: the four chat channels and the morning brief. */
export type ConsentChannel = AssistantChannel | "morning_brief";

export const CONSENT_CHANNELS: readonly ConsentChannel[] = [...ASSISTANT_CHANNELS, "morning_brief"];

export const isConsentChannel = (v: unknown): v is ConsentChannel =>
  typeof v === "string" && CONSENT_CHANNELS.some((c) => c === v);

/** The capability flag that is the academy's ceiling for each switch (all off in production). */
export const CHANNEL_FLAG: Readonly<Record<ConsentChannel, string>> = {
  whatsapp: "ai.channels.whatsapp",
  telegram: "ai.channels.telegram",
  email: "ai.channels.email",
  apple: "ai.channels.apple",
  morning_brief: "ai.morningBrief",
};

/** How a consent record came about. */
export type ConsentSource = "settings" | "stop_reply" | "unlink";

export const CONSENT_SOURCES: readonly ConsentSource[] = ["settings", "stop_reply", "unlink"];

export const isConsentSource = (v: unknown): v is ConsentSource =>
  typeof v === "string" && CONSENT_SOURCES.some((s) => s === v);

/** Only the person's own switch in the app records a yes: STOP and unlink only take away. */
export const SOURCES_THAT_GRANT: readonly ConsentSource[] = ["settings"];

/**
 * The consent text a yes is given against (apps/academorix/docs/src/internal/policies/legal/drafts, ACA-2753). A record keeps the
 * version it was given under, so a later text change can ask again.
 */
export const CHANNEL_CONSENT_TEXT_VERSION = "ai-channels-1.0.2";

/** One stored consent record, as the rules read it. */
export interface ChannelConsentRecord {
  channel: ConsentChannel;
  granted: boolean;
  source: ConsentSource;
  /** Epoch ms. */
  recordedAt: number;
}

/**
 * The person's current answer for one switch: the latest record. Two records at the same instant
 * resolve to the withdrawal (fail closed). No record = null (no consent).
 */
export function currentConsent(
  records: readonly ChannelConsentRecord[],
  channel: ConsentChannel,
): ChannelConsentRecord | null {
  let best: ChannelConsentRecord | null = null;
  for (const r of records) {
    if (r.channel !== channel || !Number.isFinite(r.recordedAt)) continue;
    if (
      best === null ||
      r.recordedAt > best.recordedAt ||
      (r.recordedAt === best.recordedAt && !r.granted)
    )
      best = r;
  }
  return best;
}

/** Whether the person's current answer for this switch is yes. */
export const consentGiven = (records: readonly ChannelConsentRecord[], channel: ConsentChannel) =>
  currentConsent(records, channel)?.granted === true;

/**
 * The chat channels this person can be sent something on, on their own side: a live, verified
 * link there (`live`) AND their current yes for that channel. The academy's ceiling is not part of
 * it. The morning brief's settings offer only these (ACA-2736), so a channel the person picks is
 * one the gate passes for them; `channelGate` still decides every message.
 */
export function linkedAndConsented(
  live: ReadonlySet<AssistantChannel>,
  records: readonly ChannelConsentRecord[],
): Set<AssistantChannel> {
  const out = new Set<AssistantChannel>();
  for (const c of live) if (consentGiven(records, c)) out.add(c);
  return out;
}

/** The academy's ceiling: its AI switch and each switch's flag for the academy. */
export interface AcademyCeiling {
  /**
   * The platform kill switch `ai.engine` (ACA-2746): false = off for every academy, answered before
   * the academy's own switch. Absent = not read apart from `aiOn` (which is off with it).
   */
  platformOn?: boolean;
  /** The academy's AI switch (`ai.availability`). */
  aiOn: boolean;
  /** Each switch's flag for the academy (`CHANNEL_FLAG`). */
  channels: Readonly<Record<ConsentChannel, boolean>>;
}

/** Whether the academy lets this switch be on at all. */
export const ceilingOpen = (ceiling: AcademyCeiling, channel: ConsentChannel): boolean =>
  ceiling.aiOn && ceiling.channels[channel] === true;

export type ChannelRefusal =
  | "platform_ai_off"
  | "academy_ai_off"
  | "channel_off"
  | "person_ai_off"
  | "not_linked"
  | "consent_missing"
  | "consent_withdrawn"
  | "brief_off"
  | "brief_consent_missing";

export const CHANNEL_REFUSALS: readonly ChannelRefusal[] = [
  "platform_ai_off",
  "academy_ai_off",
  "channel_off",
  "person_ai_off",
  "not_linked",
  "consent_missing",
  "consent_withdrawn",
  "brief_off",
  "brief_consent_missing",
];

export const CHANNEL_REFUSAL_CODE: Readonly<Record<ChannelRefusal, ErrorCode>> = {
  platform_ai_off: "assistant_channel_platform_ai_off",
  academy_ai_off: "assistant_channel_academy_ai_off",
  channel_off: "assistant_channel_off",
  person_ai_off: "assistant_channel_person_ai_off",
  not_linked: "assistant_channel_not_linked",
  consent_missing: "assistant_channel_consent_missing",
  consent_withdrawn: "assistant_channel_consent_withdrawn",
  brief_off: "assistant_channel_brief_off",
  brief_consent_missing: "assistant_channel_brief_consent_missing",
};

export const CHANNEL_REFUSAL_MESSAGE: Readonly<Record<ChannelRefusal, string>> = {
  platform_ai_off: AI_KILL_MESSAGE.platform,
  academy_ai_off: AI_KILL_MESSAGE.academy,
  channel_off: AI_KILL_MESSAGE.channel,
  person_ai_off: "Academorix AI isn't available for this member",
  not_linked: "This chat channel isn't linked to the member's account",
  consent_missing: "The member hasn't switched the Assistant on for this chat channel",
  consent_withdrawn: "The member switched the Assistant off for this chat channel",
  brief_off: "This academy hasn't switched the morning brief on",
  brief_consent_missing: "The member hasn't switched the morning brief on",
};

export interface ChannelGateInput {
  channel: AssistantChannel;
  /** A morning brief: its own ceiling and the person's brief switch apply too. */
  brief?: boolean;
  ceiling: AcademyCeiling;
  /** The member may use Academorix AI at all (not an athlete under 18, not a role without AI). */
  personEligible: boolean;
  /** A live, verified link for this person, academy and channel exists. */
  linked: boolean;
  records: readonly ChannelConsentRecord[];
}

export type ChannelGateVerdict =
  | { allowed: true }
  | { allowed: false; reason: ChannelRefusal; code: ErrorCode; message: string };

const refuse = (reason: ChannelRefusal): ChannelGateVerdict => ({
  allowed: false,
  reason,
  code: CHANNEL_REFUSAL_CODE[reason],
  message: CHANNEL_REFUSAL_MESSAGE[reason],
});

const consentRefusal = (
  records: readonly ChannelConsentRecord[],
  channel: ConsentChannel,
  missing: ChannelRefusal,
): ChannelRefusal | null => {
  const now = currentConsent(records, channel);
  if (now === null) return missing;
  if (!now.granted) return channel === "morning_brief" ? missing : "consent_withdrawn";
  return null;
};

/**
 * THE decision for one message to or from a person on a channel (a reply, a brief, a proactive
 * note). In order, the first that fails refuses: the platform's kill switch, the academy's AI
 * switch, the channel's ceiling,
 * the brief's ceiling, the person's eligibility, the link, the person's channel consent, the
 * person's brief consent.
 */
export function channelGate(input: ChannelGateInput): ChannelGateVerdict {
  if (input.ceiling.platformOn === false) return refuse("platform_ai_off");
  if (!input.ceiling.aiOn) return refuse("academy_ai_off");
  if (!ceilingOpen(input.ceiling, input.channel)) return refuse("channel_off");
  if (input.brief && !ceilingOpen(input.ceiling, "morning_brief")) return refuse("brief_off");
  if (!input.personEligible) return refuse("person_ai_off");
  if (!input.linked) return refuse("not_linked");
  const channelWhy = consentRefusal(input.records, input.channel, "consent_missing");
  if (channelWhy) return refuse(channelWhy);
  if (input.brief) {
    const briefWhy = consentRefusal(input.records, "morning_brief", "brief_consent_missing");
    if (briefWhy) return refuse(briefWhy);
  }
  return { allowed: true };
}

/**
 * Whether the person may switch this on now (the app's switch): only under an open ceiling, only
 * for a member eligible for AI. Switching off is always allowed (see `mayWithdraw`).
 */
export function mayGrant(
  ceiling: AcademyCeiling,
  channel: ConsentChannel,
  personEligible: boolean,
): ChannelRefusal | null {
  if (ceiling.platformOn === false) return "platform_ai_off";
  if (!ceiling.aiOn) return "academy_ai_off";
  if (!ceilingOpen(ceiling, channel))
    return channel === "morning_brief" ? "brief_off" : "channel_off";
  if (!personEligible) return "person_ai_off";
  return null;
}

/** A withdrawal is never refused: not by a closed ceiling, a flag, a role or a missing link. */
export const mayWithdraw = (): true => true;

/**
 * The children a channel message may carry: with the academy's AI switch off none (every child
 * counted); otherwise those with their guardian's AI consent, the rest counted (a count is not
 * child data).
 */
export function childrenForChannel<T>(
  children: readonly T[],
  idOf: (t: T) => string | null,
  allowed: ReadonlySet<string>,
  academyAiOn: boolean,
): { kept: T[]; withheld: number } {
  if (!academyAiOn) return { kept: [], withheld: children.length };
  return splitByConsent(children, idOf, allowed);
}

// --- STOP and unlink, typed in the channel ----------------------------------------------------

export type ChannelControl = "stop" | "unlink";

export type ControlLocale = "en" | "ar" | "ru";

/** Whole-message keywords, after `normaliseControlText`. Never a word inside a sentence. */
const CONTROL_WORDS: Readonly<Record<ChannelControl, Readonly<Record<string, ControlLocale>>>> = {
  stop: {
    stop: "en",
    "stop all": "en",
    stopall: "en",
    unsubscribe: "en",
    "opt out": "en",
    optout: "en",
    توقف: "ar",
    ايقاف: "ar",
    "الغاء الاشتراك": "ar",
    стоп: "ru",
    отписаться: "ru",
    остановить: "ru",
  },
  unlink: {
    unlink: "en",
    disconnect: "en",
    "فك الربط": "ar",
    "الغاء الربط": "ar",
    отвязать: "ru",
    отключить: "ru",
  },
};

// Arabic tashkeel and tatweel; letter forms of alef folded to bare alef.
const ARABIC_MARKS = /[ؐ-ًؚ-ٰٟۖ-ۭـ]/g;
const ALEF_FORMS = /[آأإ]/g;
const EDGE_PUNCTUATION = /^[\s\p{P}\p{S}]+|[\s\p{P}\p{S}]+$/gu;

/**
 * Text as the keyword match reads it: NFKC, invisible characters removed, Arabic marks dropped and
 * alef forms folded, lower case, punctuation and symbols trimmed from both ends, runs of spaces
 * made one.
 */
export function normaliseControlText(text: string): string {
  return text
    .normalize("NFKC")
    .replace(/[​-‏‪-‮⁠-⁩﻿]/g, "")
    .replace(ARABIC_MARKS, "")
    .replace(ALEF_FORMS, "ا")
    .toLowerCase()
    .replace(EDGE_PUNCTUATION, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** The longest message that can be a keyword: anything longer is never STOP or unlink. */
const CONTROL_MAX = 40;

/**
 * Whether a message is STOP or UNLINK (in English, Arabic or Russian), and in which language to
 * answer; null for anything else. The whole message must be the keyword: "stop the session at 5"
 * is a question for the Assistant, not a withdrawal. Nothing here ever answers "start": no text
 * gives consent.
 */
export function channelControl(
  text: string | null | undefined,
): { control: ChannelControl; locale: ControlLocale } | null {
  if (typeof text !== "string" || !text || text.length > CONTROL_MAX * 4) return null;
  const t = normaliseControlText(text);
  if (!t || t.length > CONTROL_MAX) return null;
  for (const control of ["stop", "unlink"] as const) {
    const locale = CONTROL_WORDS[control][t];
    if (locale) return { control, locale };
  }
  return null;
}

/**
 * The one reply to STOP or UNLINK. The same words whether or not the sender was linked anywhere,
 * so the reply never tells anyone whether a number has an account.
 */
export const CONTROL_REPLY: Readonly<
  Record<ChannelControl, Readonly<Record<ControlLocale, string>>>
> = {
  stop: {
    en: "Done: the Academorix Assistant won't message you here any more. You can switch it back on in the app, under Settings → AI.",
    ar: "تم: لن يراسلك مساعد أكاديموريكس هنا بعد الآن. يمكنك تشغيله مرة أخرى من التطبيق في الإعدادات ← الذكاء الاصطناعي.",
    ru: "Готово: ассистент Academorix больше не будет писать вам здесь. Включить его снова можно в приложении: Настройки → ИИ.",
  },
  unlink: {
    en: "Done: this chat is no longer linked to an Academorix account. To use the Assistant here again, link it from the app.",
    ar: "تم: لم تعد هذه المحادثة مرتبطة بحساب أكاديموريكس. لاستخدام المساعد هنا مرة أخرى، اربطها من التطبيق.",
    ru: "Готово: этот чат больше не связан с аккаунтом Academorix. Чтобы снова пользоваться ассистентом здесь, свяжите его в приложении.",
  },
};

// --- links and senders ------------------------------------------------------------------------

/** A channel link lasts this long (plan §6), then the person links again. */
export const CHANNEL_LINK_DAYS = 90;

/** A sender id as the provider means it: WhatsApp digits only, email lower case, ids trimmed. */
export function normaliseSenderId(channel: AssistantChannel, senderId: string): string {
  const s = senderId.normalize("NFKC").trim();
  if (channel === "whatsapp") return s.replace(/\D/g, "");
  if (channel === "email") return s.toLowerCase();
  return s;
}

/**
 * The stored form of a sender id: SHA-256 hex over the channel and the normalised id. The id
 * itself (a phone number, an address) is never stored with the link; the adapter has it from the
 * provider's message. An empty id has no hash.
 */
export function senderHash(channel: AssistantChannel, senderId: string): string | null {
  const id = normaliseSenderId(channel, senderId);
  if (!id) return null;
  return createHash("sha256").update(`${channel}:${id}`, "utf8").digest("hex");
}

/** What the person sees of a linked sender in the app: the last four characters, never more. */
export function senderHint(channel: AssistantChannel, senderId: string): string {
  const id = normaliseSenderId(channel, senderId);
  if (!id) return "";
  if (channel === "email") {
    const at = id.lastIndexOf("@");
    return at > 0 ? `${id.slice(0, 1)}•••${id.slice(at)}` : `•••${id.slice(-4)}`;
  }
  return `•••${id.slice(-4)}`;
}

/** A stored link, as the rules read it. */
export interface StoredChannelLink {
  channel: AssistantChannel;
  verifiedAt: number | null;
  expiresAt: number;
  revokedAt: number | null;
}

/** A link that may carry messages now: verified, unrevoked, unexpired. */
export const linkLive = (l: StoredChannelLink, now: number): boolean =>
  l.verifiedAt !== null && l.revokedAt === null && l.expiresAt > now;

// --- transcripts ------------------------------------------------------------------------------

/** Channel transcripts (the conversation on WhatsApp, Telegram, email, Apple) are kept at most 90 days. */
export const CHANNEL_TRANSCRIPT_DAYS = 90;

/**
 * The instant before which a channel transcript is purged: the platform's working-copy window,
 * but never more than 90 days (and never less than one day, for a nonsense value).
 */
export function channelTranscriptCutoff(now: Date, workingCopyDays: number): Date {
  const days = Number.isFinite(workingCopyDays)
    ? Math.min(Math.max(Math.floor(workingCopyDays), 1), CHANNEL_TRANSCRIPT_DAYS)
    : CHANNEL_TRANSCRIPT_DAYS;
  return new Date(now.getTime() - days * DAY);
}
