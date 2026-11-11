/*
 * What the fees step does about Stripe Connect and a second factor (backlog R5 / S3). The buttons
 * are never disabled for it. The decision only picks what to show above them:
 *   ready  nothing extra: press the button, the server answers;
 *   enrol  the account has no passkey and no two-step: show the enrolment cards in place;
 *   prove  the account has a factor but the server still refused Connect for a second factor:
 *          say so and offer the verification prompt.
 * The server stays the judge: `refused` is only ever the server's own refusal, never a guess.
 */

export type StripeGate = "ready" | "enrol" | "prove";

export function stripeGate(input: {
  passkeys: number;
  totp: boolean;
  /** The last Connect call was refused with the second-factor-required error. */
  refused: boolean;
}): StripeGate {
  if (!(input.passkeys > 0 || input.totp)) return "enrol";
  return input.refused ? "prove" : "ready";
}
