import type {
  MorningBriefChannel,
  MorningBriefChannelOption,
  MorningBriefSettings,
} from "@academorix/api";

/*
 * The morning brief's settings card (ACA-2736), the pure part: the times a person can pick, their
 * time zone, the brief's language from the app's, the channel rows (each disabled with the
 * server's reason) and the schedule a change saves. The server decides everything else.
 */

/** Quarter hours from 05:00 to 21:45 (the server refuses anything else). */
export const BRIEF_TIMES: readonly string[] = Array.from(
  { length: (21 * 60 + 45 - 5 * 60) / 15 + 1 },
  (_, i) => {
    const m = 5 * 60 + i * 15;
    return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  },
);

/** The time a brief starts at when the person first switches it on. */
export const DEFAULT_BRIEF_TIME = "07:00";

/** The device's IANA time zone (the brief comes at the chosen time there). */
export function deviceTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

/** The brief's language from the app's (en, ar or ru; the rest read English). */
export const briefLocaleOf = (appLocale: string): "en" | "ar" | "ru" =>
  appLocale.startsWith("ar") ? "ar" : appLocale.startsWith("ru") ? "ru" : "en";

export interface BriefChannelRow {
  channel: MorningBriefChannel;
  selected: boolean;
  disabled: boolean;
  /** Why it can't be picked, when it can't. */
  reason: "flag_off" | "not_linked" | null;
}

const ORDER: readonly MorningBriefChannel[] = ["email", "whatsapp", "telegram"];

/**
 * One row per extra channel, in a fixed order. A channel the server says is unavailable is
 * disabled with its reason; one already chosen stays shown as chosen so it can be cleared.
 */
export function briefChannelRows(
  s: Pick<MorningBriefSettings, "channels" | "channelOptions">,
): BriefChannelRow[] {
  return ORDER.map((channel) => {
    const option: MorningBriefChannelOption | undefined = s.channelOptions.find(
      (o) => o.channel === channel,
    );
    const selected = s.channels.includes(channel);
    const available = option?.available ?? false;
    return {
      channel,
      selected,
      disabled: !available && !selected,
      reason: available ? null : (option?.reason ?? "flag_off"),
    };
  });
}

/** What switching on, changing the time or the channels saves (the device zone and app language). */
export function briefScheduleOf(
  s: Pick<MorningBriefSettings, "time" | "channels" | "channelOptions">,
  change: { time?: string; channels?: readonly MorningBriefChannel[] },
  env: { timeZone: string; appLocale: string },
): {
  optedIn: true;
  time: string;
  timeZone: string;
  channels: MorningBriefChannel[];
  locale: "en" | "ar" | "ru";
} {
  const time =
    change.time && BRIEF_TIMES.includes(change.time) ? change.time : (s.time ?? DEFAULT_BRIEF_TIME);
  const asked = change.channels ?? s.channels;
  // Only channels the server offers now: a chosen one it no longer offers is dropped on save.
  const allowed = new Set(
    briefChannelRows(s)
      .filter((r) => r.reason === null)
      .map((r) => r.channel),
  );
  return {
    optedIn: true,
    time,
    timeZone: env.timeZone,
    channels: ORDER.filter((c) => asked.includes(c) && allowed.has(c)),
    locale: briefLocaleOf(env.appLocale),
  };
}
