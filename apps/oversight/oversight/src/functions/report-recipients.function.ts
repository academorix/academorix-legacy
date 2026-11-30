import type { ReportRecipient, ReportRecipientInput } from "@academorix/oversight-api";

/*
 * Who a schedule sends to, as the schedule sheet works on it, with no React (the node test runs this
 * file as it is). The server's line carries recipients as it reads them back (`ReportRecipient`: an
 * official with a name, a role with how many hold it, an address); a write sends them as it was
 * written (`ReportRecipientInput`). Nothing here decides who may receive a report: the server answers
 * `recipients` (the list) or `recipients.<index>` (one of them) and the sheet marks that one.
 */

/** One recipient, the same one however it was written (an address is lower case, trimmed). */
export const recipientKey = (r: ReportRecipientInput): string =>
  r.kind === "official"
    ? `official:${r.id}`
    : r.kind === "role"
      ? `role:${r.role}`
      : `address:${r.address.trim().toLowerCase()}`;

/** The saved recipients, as the form's own list. */
export function recipientsToInput(list: readonly ReportRecipient[]): ReportRecipientInput[] {
  return list.map((r) =>
    r.kind === "official"
      ? { kind: "official" as const, id: r.official.id }
      : r.kind === "role"
        ? { kind: "role" as const, role: r.role }
        : { kind: "address" as const, address: r.address },
  );
}

/** Whether two lists are the same recipients (order does not matter). */
export function sameRecipients(
  a: readonly ReportRecipientInput[],
  b: readonly ReportRecipientInput[],
): boolean {
  if (a.length !== b.length) return false;
  const keys = new Set(a.map(recipientKey));
  return b.every((r) => keys.has(recipientKey(r)));
}

export type AddResult =
  | { ok: true; list: readonly ReportRecipientInput[] }
  | { ok: false; reason: "empty" | "duplicate" | "too_many" };

/** Adds a recipient to the end of the list: nothing is added twice, nothing is added past the limit. */
export function addRecipient(
  list: readonly ReportRecipientInput[],
  next: ReportRecipientInput,
  max: number,
): AddResult {
  const clean: ReportRecipientInput =
    next.kind === "address" ? { kind: "address", address: next.address.trim() } : next;
  if (clean.kind === "address" && clean.address === "") return { ok: false, reason: "empty" };
  const key = recipientKey(clean);
  if (list.some((r) => recipientKey(r) === key)) return { ok: false, reason: "duplicate" };
  if (list.length >= max) return { ok: false, reason: "too_many" };
  return { ok: true, list: [...list, clean] };
}

/** Takes the recipient at `index` off the list. */
export const removeRecipientAt = (
  list: readonly ReportRecipientInput[],
  index: number,
): readonly ReportRecipientInput[] => list.filter((_, i) => i !== index);

/** What the server's field errors say about the list: it as a whole, and which recipients (by place). */
export interface RecipientErrors {
  list: boolean;
  at: ReadonlySet<number>;
}

const AT = /^recipients\.(\d+)$/;

export function recipientErrors(fields: readonly string[]): RecipientErrors {
  const at = new Set<number>();
  let list = false;
  for (const f of fields) {
    if (f === "recipients") list = true;
    else {
      const m = AT.exec(f);
      if (m) at.add(Number(m[1]));
    }
  }
  return { list, at };
}

/**
 * The places of the recipients the server named, after the list was changed: an index no longer
 * stands for the same recipient once one was removed before it, so a removal moves them down.
 */
export function errorsAfterRemoval(errors: RecipientErrors, removed: number): RecipientErrors {
  const at = new Set<number>();
  for (const i of errors.at) if (i !== removed) at.add(i > removed ? i - 1 : i);
  return { list: errors.list, at };
}

/** A role is offered while it is not chosen; an official too. */
export const notChosen = <T>(
  all: readonly T[],
  chosen: readonly ReportRecipientInput[],
  keyOf: (item: T) => string,
): readonly T[] => {
  const taken = new Set(chosen.map(recipientKey));
  return all.filter((item) => !taken.has(keyOf(item)));
};
