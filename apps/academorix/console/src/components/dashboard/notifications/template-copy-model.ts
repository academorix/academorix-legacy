import type { CopyChannel } from "@academorix/api";
import type { NotificationChannel } from "@academorix/domain";

/*
 * Backlog 2.47: pure helpers for the notification wording editor (template-copy-sheet.tsx).
 * Languages match the server's list (`COPY_LOCALES` in services/platform/notifications/src/modules/notifications/services/copy.service.ts).
 */

export const COPY_LOCALES = ["en", "ar", "ru"] as const;
export type CopyLocale = (typeof COPY_LOCALES)[number];

const EDITABLE: readonly CopyChannel[] = ["push", "email", "sms", "whatsapp"];

/** The channels of a template an academy can reword (in-app keeps the standard text). */
export const editableChannels = (channels: readonly NotificationChannel[]): CopyChannel[] =>
  EDITABLE.filter((c) => channels.includes(c));

/** Appends a `{{name}}` slot, separated by one space from what is already typed. */
export const insertVariable = (text: string, name: string): string => {
  const slot = `{{${name}}}`;
  if (!text) return slot;
  return /\s$/.test(text) ? `${text}${slot}` : `${text} ${slot}`;
};

/** Fills `{{name}}` slots with samples (a live preview before saving); unknown slots stay as typed. */
export const fillSample = (text: string, samples: Readonly<Record<string, string>>): string =>
  text.replace(/\{\{\s*([A-Za-z][A-Za-z0-9_]*)\s*\}\}/g, (slot, name: string) =>
    Object.hasOwn(samples, name) ? samples[name]! : slot,
  );
