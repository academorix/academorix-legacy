/*
 * The Academorix AI morning brief (ACA-2736, services/academorix/assistant/src/modules/ai_consent/functions/brief, flag
 * `ai.morningBrief`, off in production): a daily brief per member, opt-in, at a time they choose,
 * by role. The server decides whether it is available and which channels can carry it; the
 * academy and the member are always the session's. Every brief ends with an opt-out link that
 * opens `/ai/brief/stop?t=<token>`; the page passes `t` as it came.
 */

/** A channel the brief can be added to (the app's own copy is always on). */
export type MorningBriefChannel = "email" | "whatsapp" | "telegram";

export interface MorningBriefChannelOption {
  channel: MorningBriefChannel;
  available: boolean;
  /** Why not: the academy hasn't turned it on, or the member hasn't linked it yet. */
  reason: "flag_off" | "not_linked" | null;
}

export interface MorningBriefSettings {
  /** The academy's switch is on and the member may have one (server-decided). */
  available: boolean;
  optedIn: boolean;
  /** "07:30" in `timeZone`; null when off. */
  time: string | null;
  timeZone: string | null;
  channels: MorningBriefChannel[];
  /** en | ar | ru; null when off. */
  locale: "en" | "ar" | "ru" | null;
  channelOptions: MorningBriefChannelOption[];
}

export interface SetMorningBriefInput {
  idempotencyKey: string;
  optedIn: boolean;
  /** A quarter hour between 05:00 and 21:45 (required to switch it on). */
  time?: string;
  /** IANA time zone, e.g. "Asia/Dubai" (required to switch it on). */
  timeZone?: string;
  channels?: MorningBriefChannel[];
  locale?: "en" | "ar" | "ru";
}

export interface StopMorningBriefInput {
  /** The opt-out token from the brief's link. */
  t: string;
  /** The reader's language for the fixed words. */
  locale?: string;
}

export interface StopMorningBriefResult {
  /** stopped: off now; already: it was off; closed: not this member's brief in this academy. */
  outcome: "stopped" | "already" | "closed";
  /** The server's fixed words for the outcome. */
  message: string;
}

export interface AssistantBriefApi {
  /** `GET /assistant/brief` — my morning brief here and the channels that can carry it. */
  morningBrief(): Promise<MorningBriefSettings>;
  /** `PUT /assistant/brief` — switch it on (time, zone, channels, language) or off. */
  setMorningBrief(input: SetMorningBriefInput): Promise<MorningBriefSettings>;
  /**
   * `POST /assistant/brief/stop` — the opt-out link of any brief. No idempotency key: a second
   * press answers "already off", never repeats the first outcome.
   */
  stopMorningBrief(input: StopMorningBriefInput): Promise<StopMorningBriefResult>;
}
