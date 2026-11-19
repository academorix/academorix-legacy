import type { ChannelTestResult, FallbackChannel, WhatsAppTemplateStatus } from "@academorix/api";

/*
 * R1 13.8: pure rules for the channels card and the fallback order. The screens pass in what
 * the server answered; nothing here reads it.
 */

export type TestOutcome = "sent" | "skipped" | "failed";

/** One word for a test send's result; an unknown status is read as failed (never as sent). */
export const testOutcome = (r: Pick<ChannelTestResult, "status">): TestOutcome =>
  r.status === "sent" || r.status === "skipped" ? r.status : "failed";

/** Template states that stop WhatsApp messages from going out in that language. */
export const BLOCKING_TEMPLATE: readonly WhatsAppTemplateStatus[] = [
  "REJECTED",
  "DISABLED",
  "PAUSED",
  "MISSING",
];

export const templateBlocks = (s: WhatsAppTemplateStatus) => BLOCKING_TEMPLATE.includes(s);

/** The template languages that cannot send, for the one-line summary under the chips. */
export const blockedLanguages = (
  languages: readonly { language: string; status: WhatsAppTemplateStatus }[],
): string[] => languages.filter((l) => templateBlocks(l.status)).map((l) => l.language);

/** Channels in the fallback order that are not set up: a hop that can never deliver. */
export const unavailableFallbacks = (
  fallback: readonly FallbackChannel[],
  channels: readonly { channel: string; available: boolean }[],
): FallbackChannel[] => fallback.filter((f) => !channels.find((c) => c.channel === f)?.available);
