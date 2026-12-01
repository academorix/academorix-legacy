import { parseDayPassQr, parseDisplayId, type DayPassId } from "@academorix/domain";

/*
 * What a code scanned (or typed by a HID scanner) at the desk is: a day pass to let in, or a
 * record (a member's card QR `<origin>/r/<token>`, or a display id like ATH-000123) to open.
 * Pickup codes stay in the release flow. The server decides validity in both cases.
 */
export type DeskScan = { kind: "dayPass"; id: DayPassId } | { kind: "record"; input: string };

export function parseDeskScan(raw: string): DeskScan | null {
  const value = raw.trim();
  const pass = parseDayPassQr(value);
  if (pass) return { kind: "dayPass", id: pass };
  if (parseDisplayId(value)) return { kind: "record", input: value.toUpperCase() };
  const token = /\/r\/([\w.~-]+)\/?$/.exec(value)?.[1];
  return token ? { kind: "record", input: token } : null;
}
