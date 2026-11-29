/*
 * The Figentra Pay switch (ACA-1411, product boundaries PBND-5): which processor takes an academy's
 * card payments behind the `PaymentProvider` seam (stripe.ts). Pure (no Encore runtime), so the
 * settings registry, `pnpm academorix gen settings` and plain Vitest import it.
 *
 *   `payments.processor`   Ops > Platform settings, operators only (settings write.ts: roster
 *                          capability `platform_config`, second factor, a typed reason, one row in
 *                          the operator trail). Default `stripe` in every environment.
 *   readiness              `FIGENTRA_PAY_READINESS` below: the four conditions the owner accepted
 *                          on 17 Nov (product boundaries; decision log FIG-88, ACA-1411). Every one
 *                          is false. Flipping one is a reviewed code change and the owner's call;
 *                          no operator and no request can turn it on.
 *
 * While any condition is false the switch refuses `figentra_pay` twice: the setting's validator
 * refuses to store it, and a stored value read back is taken as `stripe` (`effectivePaymentProcessor`),
 * so a value written by any other path still never routes a payment to Figentra Pay.
 */

export const PAYMENT_PROCESSORS = ["stripe", "figentra_pay"] as const;
export type PaymentProcessorId = (typeof PAYMENT_PROCESSORS)[number];

/** The processor in every environment until the owner switches: Stripe. */
export const DEFAULT_PAYMENT_PROCESSOR: PaymentProcessorId = "stripe";

/** The platform setting that selects the processor. */
export const PAYMENT_PROCESSOR_KEY = "payments.processor";

/**
 * The four conditions (owner, 17 Nov 2026) Figentra Pay must meet before Academorix may switch to
 * it, in the owner's words: it is live; it is proven against a provider's test environment; it
 * signs in across repositories; it collects our platform fee.
 */
export const FIGENTRA_PAY_CONDITIONS = [
  "live",
  "provenAgainstProviderTestEnvironment",
  "signsInAcrossRepositories",
  "collectsPlatformFee",
] as const;
export type FigentraPayCondition = (typeof FIGENTRA_PAY_CONDITIONS)[number];
export type FigentraPayReadiness = Readonly<Record<FigentraPayCondition, boolean>>;

/**
 * Where Figentra Pay stands against the four conditions. All false: Figentra Pay (products/pay,
 * target 1 Mar 2027) is not live. Only the owner flips a condition, in a reviewed change that
 * names the evidence; the switch stays refused until all four are true.
 */
export const FIGENTRA_PAY_READINESS: FigentraPayReadiness = {
  live: false,
  provenAgainstProviderTestEnvironment: false,
  signsInAcrossRepositories: false,
  collectsPlatformFee: false,
};

/** The conditions still unmet (empty when Figentra Pay may be selected). */
export const unmetFigentraPayConditions = (
  readiness: FigentraPayReadiness = FIGENTRA_PAY_READINESS,
): FigentraPayCondition[] => FIGENTRA_PAY_CONDITIONS.filter((c) => readiness[c] !== true);

/** Whether all four conditions are met. */
export const figentraPayReady = (readiness: FigentraPayReadiness = FIGENTRA_PAY_READINESS) =>
  unmetFigentraPayConditions(readiness).length === 0;

export const isPaymentProcessor = (v: unknown): v is PaymentProcessorId =>
  typeof v === "string" && (PAYMENT_PROCESSORS as readonly string[]).includes(v);

/** The refusal when Figentra Pay is chosen before it is ready (a message an operator can act on). */
export const FIGENTRA_PAY_NOT_READY =
  "Figentra Pay cannot be selected until it meets the four conditions the owner accepted on 17 Nov " +
  "(live, proven against a provider's test environment, signs in across repositories, collects " +
  "the platform fee); card payments stay on Stripe";

/**
 * The `payments.processor` validator: a known processor, and Figentra Pay only when all four
 * conditions are met. Null when the value may be stored.
 */
export function paymentProcessorProblem(
  v: unknown,
  readiness: FigentraPayReadiness = FIGENTRA_PAY_READINESS,
): string | null {
  if (!isPaymentProcessor(v)) return "Choose Stripe or Figentra Pay";
  if (v === "figentra_pay" && !figentraPayReady(readiness)) return FIGENTRA_PAY_NOT_READY;
  return null;
}

/**
 * The processor payments use from a stored value: the value when it may be stored, else Stripe
 * (unset, unknown, unreadable, or Figentra Pay while it is not ready). Never loosens the rule.
 */
export function effectivePaymentProcessor(
  stored: unknown,
  readiness: FigentraPayReadiness = FIGENTRA_PAY_READINESS,
): PaymentProcessorId {
  return isPaymentProcessor(stored) && paymentProcessorProblem(stored, readiness) === null
    ? stored
    : DEFAULT_PAYMENT_PROCESSOR;
}

/**
 * The adapter for `processor`: each adapter is built only when it is the one chosen, so the
 * unchosen processor is never contacted.
 */
export function adapterFor<T>(
  processor: PaymentProcessorId,
  adapters: { readonly stripe: () => T; readonly figentraPay: () => T },
): T {
  return processor === "figentra_pay" ? adapters.figentraPay() : adapters.stripe();
}
