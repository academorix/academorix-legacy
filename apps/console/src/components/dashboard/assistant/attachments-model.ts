import { ASSISTANT_ATTACHMENT_ACCEPT, type AttachmentFormat } from "@academorix/api";

/*
 * The console composer's attachments (ACA-1513), the parts that are the console's own: sizes and
 * percents through the console's number formatter, the native picker's filter, and the dropped
 * files that filter would drop without a word. Everything else (chips, refusals, what a question
 * carries) is `@academorix/api` assistant-attachments, shared with the mobile sheet.
 */

/** The console's number formatter (`formatNumber` in `../datetime`), passed in for the tests. */
export type NumberFormat = (n: number, o?: Intl.NumberFormatOptions) => string;

const KB = 1024;
const MB = 1024 * KB;

/** "2.4 MB", "830 kB", "40 %": the person's language decides the unit's and the sign's look. */
export function consoleAttachmentFormat(fmt: NumberFormat): AttachmentFormat {
  return {
    size: (bytes) =>
      bytes >= MB
        ? fmt(bytes / MB, {
            style: "unit",
            unit: "megabyte",
            unitDisplay: "short",
            maximumFractionDigits: 1,
          })
        : fmt(Math.max(1, Math.round(bytes / KB)), {
            style: "unit",
            unit: "kilobyte",
            unitDisplay: "short",
            maximumFractionDigits: 0,
          }),
    percent: (whole) => fmt(whole / 100, { style: "percent", maximumFractionDigits: 0 }),
  };
}

/** The native picker's filter: the server's types, never wider. */
export const ATTACH_ACCEPT = ASSISTANT_ATTACHMENT_ACCEPT.join(",");

/**
 * The dropped files the drop zone's filter leaves out (its rule: the browser's type, matched
 * exactly). The composer adds them anyway, so each one shows as a refused chip saying why instead
 * of vanishing.
 */
export function outsideAccept<F extends { type: string }>(files: readonly F[]): F[] {
  return files.filter((file) => !ASSISTANT_ATTACHMENT_ACCEPT.includes(file.type.toLowerCase()));
}
