import type { SubmitExpenseInput } from "@academorix/api";
import { expenseVat, type ExpensePolicy, type FileRef } from "@academorix/domain";

import { registerRequestKeyReset } from "../../functions/request-keys.function";
import { parseMinor } from "../commerce/amount";
import { FIRST_CHECKOUT_ATTEMPT, type CheckoutAttempt } from "../shop/checkout-attempt";

/*
 * The pure rules of "New expense claim" (a staff member's own reimbursement). Money is integer minor
 * units everywhere: the typed text becomes minor units by string and integer steps only (`parseMinor`),
 * the VAT split is the shared `expenseVat` (the one rounding rule the server uses), and no figure is
 * ever computed with a float. The server stays the judge: these checks only decide whether Submit is
 * worth pressing, and what to say next to it.
 */

/** The first thing missing or wrong, in the order the form is read; null = ready to send. */
export type ExpenseProblem =
  | "branch"
  | "category"
  | "amount"
  | "vat"
  | "date"
  | "dateFuture"
  | "description"
  | "receipt";

/** Arabic-Indic and Persian digits and separators, typed on a local keyboard, as plain ASCII. */
export function normaliseAmountText(text: string): string {
  return text
    .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x06f0))
    .replace(/٫/g, ".")
    .replace(/٬/g, ",");
}

/**
 * The typed total as integer minor units (a VAT-inclusive amount), or null when it is empty, not a
 * number for this currency (too many decimals, junk) or not above zero.
 */
export function amountToMinor(text: string, currency: string): number | null {
  const minor = parseMinor(normaliseAmountText(text), currency);
  return minor !== null && minor > 0 ? minor : null;
}

/** A device's local calendar day as `YYYY-MM-DD` (never `toISOString`, which can shift a day). */
export function localDay(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** A VAT rate in basis points as the percentage text: 500 gives "5", 1500 "15", 750 "7.5". */
export function bpsLabel(bps: number): string {
  const whole = Math.trunc(bps / 100);
  const rest = bps % 100;
  if (rest === 0) return String(whole);
  const frac = String(rest).padStart(2, "0").replace(/0$/, "");
  return `${whole}.${frac}`;
}

export interface ExpenseFields {
  branchId: string | null;
  categoryId: string | null;
  /** The typed VAT-inclusive total. */
  amountText: string;
  currency: string;
  /** The chosen VAT rate in basis points; null until one is chosen (none is assumed). */
  vatRateBps: number | null;
  /** `YYYY-MM-DD`. */
  incurredOn: string;
  description: string;
  /** Whether a receipt is chosen (picked or uploaded). */
  hasReceipt: boolean;
}

/**
 * Everything that stops a send, in reading order. The receipt rule uses the academy's own limit from
 * the finance setup (`policy.receiptRequiredOverMinor`), never a number of ours.
 */
export function expenseProblems(
  f: ExpenseFields,
  today: string,
  policy: Pick<ExpensePolicy, "receiptRequiredOverMinor">,
): ExpenseProblem[] {
  const out: ExpenseProblem[] = [];
  if (!f.branchId) out.push("branch");
  if (!f.categoryId) out.push("category");
  const minor = amountToMinor(f.amountText, f.currency);
  if (minor === null) out.push("amount");
  if (f.vatRateBps === null) out.push("vat");
  if (!DAY.test(f.incurredOn)) out.push("date");
  else if (f.incurredOn > today) out.push("dateFuture");
  if (f.description.trim().length < 3) out.push("description");
  if (minor !== null && minor > policy.receiptRequiredOverMinor && !f.hasReceipt)
    out.push("receipt");
  return out;
}

/** Submit is live only when nothing is missing, the phone is online and no send is running. */
export function canSubmitExpense(input: {
  problems: readonly ExpenseProblem[];
  online: boolean;
  pending: boolean;
}): boolean {
  return input.problems.length === 0 && input.online && !input.pending;
}

/** What the server would split a VAT-inclusive total into (its own function); null when not ready. */
export function vatPreview(
  totalMinor: number | null,
  vatRateBps: number | null,
): { netMinor: number; vatMinor: number } | null {
  if (totalMinor === null || vatRateBps === null) return null;
  return expenseVat(totalMinor, vatRateBps);
}

/** An uploaded file as the finance contract's `FileRef` (the upload engine's shape differs). */
export function receiptRef(file: {
  id: string;
  name: string;
  mime: string;
  sizeBytes: number;
}): FileRef {
  return { fileId: file.id, name: file.name, contentType: file.mime, sizeBytes: file.sizeBytes };
}

/**
 * The receipt photo's local copy that must be deleted when the claim sheet goes away (F43): the one
 * still on the phone when the claim was not sent (dismissed, abandoned, a failed send left behind). Once
 * the claim went through the copy was deleted at that moment, so there is nothing more; a stored
 * reference (`fil_...`) or no photo is not a local file. Never the uploaded file on the server.
 */
export function receiptToDiscard(scan: string | null, claimSent: boolean): string | null {
  if (claimSent || !scan) return null;
  return scan.startsWith("file://") ? scan : null;
}

/** The request without its idempotency key. Own staff reimbursement: the payee is the member. */
export function expenseRequest(input: {
  branchId: string;
  categoryId: string;
  staffId: string;
  description: string;
  incurredOn: string;
  totalMinor: number;
  vatRateBps: number;
  receipt: FileRef | null;
}): Omit<SubmitExpenseInput, "idempotencyKey"> {
  return {
    branchScopeId: input.branchId as SubmitExpenseInput["branchScopeId"],
    categoryId: input.categoryId as SubmitExpenseInput["categoryId"],
    payee: { kind: "staff", staffId: input.staffId as never },
    description: input.description.trim(),
    incurredOn: input.incurredOn as SubmitExpenseInput["incurredOn"],
    totalMinor: input.totalMinor,
    vatRateBps: input.vatRateBps,
    receipt: input.receipt,
  };
}

/**
 * What identifies one send, for the idempotency key (`attemptFor` in the shop's checkout-attempt):
 * the same body keeps its key after an answer that never came; any change makes a new one.
 */
export function expenseBody(req: Omit<SubmitExpenseInput, "idempotencyKey">): string {
  return JSON.stringify([
    req.branchScopeId,
    req.categoryId,
    req.payee,
    req.description,
    req.incurredOn,
    req.totalMinor,
    req.vatRateBps,
    // Whether a receipt goes with it, not which file: every upload is a new file id, and a claim
    // sent again after a closed sheet (or a lost answer) must keep its key so it is filed once (the
    // server answers a repeated key with the first claim, whatever the second body held).
    req.receipt !== null,
  ]);
}

/**
 * The last attempt lives here, not in a component: a sheet closed and reopened still finds the key
 * of a claim that may exist. It is reused only for the same body (`attemptFor`).
 */
const expenseAttemptStore: { current: CheckoutAttempt } = {
  current: FIRST_CHECKOUT_ATTEMPT,
};

// Forgotten with the rest of the person's state at sign-out (src/functions/request-keys.function.ts).
registerRequestKeyReset(() => {
  expenseAttemptStore.current = FIRST_CHECKOUT_ATTEMPT;
});

export const lastExpenseAttempt = (): CheckoutAttempt => expenseAttemptStore.current;
export const rememberExpenseAttempt = (a: CheckoutAttempt): void => {
  expenseAttemptStore.current = a;
};
