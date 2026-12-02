import {
  entityMissing,
  goTo,
  moneyErrorCode,
  setApiErrorExtension,
  uiText,
} from "@academorix/web-ui/feedback";

/*
 * The console's toast helper is the shared one (`@academorix/web-ui/feedback`, ui.md "Feedback"). What
 * stays here is the console's money wording: the sentence for a money refusal with a stable code and
 * the "Complete business details" action beside it. It registers with the shared `notify.apiError`
 * (and `errorSentence`) when this module loads, so every console file that imports `notify` from here
 * gets it. The same sentences read the same catalogue keys as before.
 */
export * from "@academorix/web-ui/feedback";

const MONEY_FALLBACK: Record<string, string> = {
  refund_destination_exceeds_paid:
    "That refund is more than was paid that way on this invoice. Refund the rest to wallet credit, or choose the way it was paid.",
  connect_account_already_linked:
    "That Stripe account is already connected to another academy. Use a separate Stripe account for each academy.",
  connect_country_unavailable:
    "Card payments aren't available in your country yet. You can still record cash and bank transfer payments.",
  invoicing_entity_incomplete:
    "Invoices can't be issued yet: your business details still need {missing}. Add them in Settings, Invoicing.",
  instalments_unavailable:
    "Instalment plans aren't available yet. Record part payments on the invoice instead.",
  payment_settled_order:
    "This payment settled an order that has already moved on, so it can't be reversed. Refund the order instead.",
  payment_already_refunded:
    "Part of this payment was already refunded, so it can't be reversed. Refund or credit the rest instead.",
  payment_unconfirmed:
    "We couldn't confirm the payment with the card provider yet. Check the invoice in a minute before trying again.",
};
const MISSING_FALLBACK = {
  legalName: "a legal name",
  address: "an address",
  taxNumber: "a valid tax number",
} as const;
const camelCode = (s: string) => s.replace(/_([a-z])/g, (_m, c: string) => c.toUpperCase());

/** The plain sentence for a money refusal with a stable code (null for any other error). */
export function moneyErrorSentence(e: unknown): string | null {
  const code = moneyErrorCode(e);
  if (!code) return null;
  const missing = entityMissing(e)
    .map((m) => uiText(`console.money.missing.${m}`, MISSING_FALLBACK[m]))
    .join(uiText("console.money.missing.and", " and "));
  return uiText(`console.money.error.${camelCode(code)}`, MONEY_FALLBACK[code]!, {
    missing: missing || uiText("console.money.missing.details", "a few details"),
  });
}

/** Where the business details are completed (Settings, Invoicing, business entities). */
export const ENTITY_SETTINGS_PATH = "/settings/invoicing";

setApiErrorExtension({
  sentence: moneyErrorSentence,
  action: (e) =>
    moneyErrorCode(e) === "invoicing_entity_incomplete"
      ? {
          label: uiText("console.money.error.completeEntity", "Complete business details"),
          onPress: () => goTo(ENTITY_SETTINGS_PATH),
        }
      : undefined,
});
