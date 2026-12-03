/**
 * Security finding F-11 (ACA-2214): the reason written into the family's access log for a medical
 * read is never the client's text as-is. The log always leads with the server's own basis (on duty,
 * medical staff, the access rule's reason); whatever the client sent is cleaned (control and
 * formatting characters dropped, whitespace collapsed), capped and shown in quotes after a fixed
 * label, so a family never reads a staff member's free text as the official reason.
 */
import { isMedicalReadReason, type MedicalReadReason } from "@academorix/domain";

/** Longest client note kept, in characters (code points). */
export const READ_NOTE_MAX = 80;

/** The client's note cleaned and capped, or undefined when nothing is left. */
export function cleanReadNote(note: string | undefined): string | undefined {
  if (!note) return undefined;
  const flat = note
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, " ")
    .replace(/["“”]/g, "'")
    .replace(/\s+/g, " ")
    .trim();
  if (!flat) return undefined;
  const chars = [...flat];
  return chars.length > READ_NOTE_MAX ? `${chars.slice(0, READ_NOTE_MAX - 1).join("")}…` : flat;
}

/** The reason recorded for a read: the server's basis first, the client's note marked as such. */
export function readReason(basis: string, note: string | undefined): string {
  const clean = cleanReadNote(note);
  return clean ? `${basis} · note from the reader: "${clean}"` : basis;
}

/**
 * ACA-3500: what a medical read carries as its picked reason, or why it is refused. A code that is
 * not one of the listed reasons is refused for everyone ("unknown"). A read that needs a reason
 * (`medicalReadReasonNeeded`: medical staff, someone else's child) keeps the code it sent; without
 * one it is refused ("required") only while the flag says so, and answered as before otherwise. A
 * read that needs none logs its own basis, so a code it sent is dropped. The flag fails closed
 * (CTO 3 Dec): when `required` cannot answer (it throws), the reason is asked for.
 *
 * @param code - the `reasonKind` the client sent, if any.
 * @param needed - whether this read needs a reason.
 * @param required - reads `care.medicalReadReason` (asked only when a needed reason is missing).
 */
export async function readReasonOutcome(
  code: string | undefined,
  needed: boolean,
  required: () => Promise<boolean>,
): Promise<ReadReasonOutcome> {
  const sent = code ?? "";
  if (sent !== "" && !isMedicalReadReason(sent)) return { ok: false, refusal: "unknown" };
  if (!needed) return { ok: true, picked: null };
  if (isMedicalReadReason(sent)) return { ok: true, picked: sent };
  let ask: boolean;
  try {
    ask = await required();
  } catch {
    ask = true;
  }
  return ask ? { ok: false, refusal: "required" } : { ok: true, picked: null };
}

/**
 * ACA-3500, fail closed (CTO 3 Dec): whether `care.medicalReadReason` asks for a reason, from the
 * flag store's answer. Only a store that was read and says off lets a read without a reason through;
 * a store that could not be read (the call failed, or config served its catalogue defaults) asks.
 *
 * @param read - config's `platformCapabilityFlag` answer, or "unreadable" when the call failed.
 */
export function readReasonRequiredFrom(
  read: { on: boolean; source: "store" | "defaults" } | "unreadable",
): boolean {
  if (read === "unreadable" || read.source !== "store") return true;
  return read.on === true;
}

/** The reason a read carries, or why it is refused (`readReasonOutcome`). */
export type ReadReasonOutcome =
  | { ok: true; picked: MedicalReadReason | null }
  | { ok: false; refusal: "unknown" | "required" };
