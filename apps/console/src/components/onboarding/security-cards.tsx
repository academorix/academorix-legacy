import { PasskeysCard, TwoFactorCard } from "@/routes/me-security";

/*
 * The two ways to protect an account, enrolled in place (map S14): the passkey card, then the
 * two-step card, side by side from `lg` and stacked below. One method is enough: once either is set
 * up, the other is not offered here (it stays in Sign-in and security). Both journeys' security
 * steps use it, so a person never leaves the journey to enrol.
 */
export function SecurityCards({ passkeys, totp }: { passkeys: number; totp: boolean }) {
  const showPasskey = !(totp && passkeys === 0);
  const showTwoFactor = !(passkeys > 0 && !totp);
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {showPasskey ? <PasskeysCard once /> : null}
      {showTwoFactor ? <TwoFactorCard /> : null}
    </div>
  );
}
