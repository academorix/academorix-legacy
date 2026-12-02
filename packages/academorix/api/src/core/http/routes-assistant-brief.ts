import type {
  MorningBriefChannel,
  MorningBriefChannelOption,
  MorningBriefSettings,
} from "../platform/assistant-brief";
import type { HttpRoutes } from "./routes";

/*
 * The morning brief (ACA-2736): served by assistant. The wire carries plain strings; they are
 * narrowed to the contract's words here, and anything unknown is dropped (never shown).
 */

const CHANNELS: readonly MorningBriefChannel[] = ["email", "whatsapp", "telegram"];
const channelOf = (v: string): MorningBriefChannel | null => CHANNELS.find((c) => c === v) ?? null;
const localeOf = (v: string | null): MorningBriefSettings["locale"] =>
  v === "en" || v === "ar" || v === "ru" ? v : null;
const reasonOf = (v: string | null): MorningBriefChannelOption["reason"] =>
  v === "flag_off" || v === "not_linked" ? v : null;

interface MorningBriefWireLike {
  available: boolean;
  optedIn: boolean;
  time: string | null;
  timeZone: string | null;
  channels: string[];
  locale: string | null;
  channelOptions: { channel: string; available: boolean; reason: string | null }[];
}

/** The wire's answer in the contract's words. */
export function morningBriefOf(w: MorningBriefWireLike): MorningBriefSettings {
  const options: MorningBriefChannelOption[] = [];
  for (const o of w.channelOptions) {
    const channel = channelOf(o.channel);
    if (channel) options.push({ channel, available: o.available, reason: reasonOf(o.reason) });
  }
  return {
    available: w.available,
    optedIn: w.optedIn,
    time: w.time,
    timeZone: w.timeZone,
    channels: w.channels.flatMap((c) => {
      const x = channelOf(c);
      return x ? [x] : [];
    }),
    locale: localeOf(w.locale),
    channelOptions: options,
  };
}

export const ASSISTANT_BRIEF_ROUTES: HttpRoutes = {
  morningBrief: {
    service: "assistant",
    endpoint: "GET /assistant/brief",
    impl: (c) => async () => morningBriefOf(await c.enc.assistant.morningBrief()),
  },
  setMorningBrief: {
    service: "assistant",
    endpoint: "PUT /assistant/brief",
    impl: (c) => async (input) =>
      morningBriefOf(
        await c.enc.assistant.setMorningBrief({
          idempotencyKey: input.idempotencyKey,
          optedIn: input.optedIn,
          ...(input.time ? { time: input.time } : {}),
          ...(input.timeZone ? { timeZone: input.timeZone } : {}),
          ...(input.channels ? { channels: [...input.channels] } : {}),
          ...(input.locale ? { locale: input.locale } : {}),
        }),
      ),
  },
  stopMorningBrief: {
    service: "assistant",
    endpoint: "POST /assistant/brief/stop",
    impl: (c) => (input) =>
      c.enc.assistant.stopMorningBrief({
        t: input.t,
        ...(input.locale ? { locale: input.locale } : {}),
      }),
  },
};
