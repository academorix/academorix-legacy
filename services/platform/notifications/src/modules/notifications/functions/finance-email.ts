/** Finance e-mail policy (settings audit slice 6): copy-to addresses and the invoice PDF switch. Pure. */

const FINANCE_KINDS = new Set([
  "payments.invoice_issued",
  "payments.payment_received",
  "payments.refund_decided",
]);

export interface FinanceEmailPolicy {
  /** Blind-copied on the finance mail kinds; empty for every other mail. */
  bcc: string[];
  attachPdf: boolean;
}

export function financeEmailPolicyFrom(
  entries: { key: string; value: unknown }[],
  kind: { category: string; kind: string },
  recipient: string,
): FinanceEmailPolicy {
  const v = (k: string) => entries.find((e) => e.key === k)?.value;
  const list = v("emails.finance.copyTo");
  const me = recipient.toLowerCase();
  const bcc =
    FINANCE_KINDS.has(`${kind.category}.${kind.kind}`) && Array.isArray(list)
      ? list.filter((a): a is string => typeof a === "string" && a.toLowerCase() !== me)
      : [];
  return { bcc, attachPdf: v("emails.finance.attachPdf") !== false };
}
