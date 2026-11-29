/*
 * The onboarding fees step's answers → the settings commerce reads (money audit J-L6). Pure, so
 * `scripts/__tests__/money-follow-ups.test.mjs` runs it without React.
 */

/** The step's method ids → the `payments.methods` ids commerce checks on every pay path. */
const SETTING_METHOD: Record<string, string> = {
  card: "card",
  apple_pay: "applePay",
  bank_transfer: "bankTransfer",
  cash: "cash",
};

/**
 * `payments.methods` from the step's answers. Offline = cash and bank transfer only. The methods
 * the step does not ask about keep their defaults: wallet credit and the desk terminal stay on, and
 * a pay link (a card payment in the browser) follows cards.
 */
export function paymentMethodsSetting(methods: readonly string[], offline: boolean): string[] {
  const chosen = offline
    ? ["cash", "bankTransfer"]
    : methods.flatMap((m) => {
        const id = SETTING_METHOD[m];
        return id ? [id] : [];
      });
  const out = new Set(chosen);
  if (out.has("card")) out.add("payLink");
  out.add("terminal");
  out.add("wallet");
  return [...out];
}
