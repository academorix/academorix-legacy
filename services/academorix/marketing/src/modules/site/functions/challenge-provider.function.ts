import { assertFakesAllowed, fakeProviders } from "#lib/provider-mode";
import { challengeSiteverifyBody } from "../actions/challenge-siteverify";

/*
 * The visitor check on the website's forms (Cloudflare Turnstile, plan sites-builder R6) behind one
 * provider port, like every other provider integration (ADR 0017: "every new provider integration
 * ships with its fake", one override seam per registry: `overrideChallengeProvider` /
 * `restoreChallengeProviders`, refused outside `encore test` and previews).
 *
 *   live    the real Turnstile `siteverify` (the secret is `TurnstileSecretKey`, set by a human, read
 *           by site-forms.ts through `readAppSecret`). Our server sends the secret and the token only,
 *           never the visitor's IP address (data minimisation, ACA-2952, `challenge-siteverify.ts`); the
 *           widget in the browser still reaches Cloudflare, the one exception to residency recorded in
 *           ADR 0021 section 8.
 *   preview a recording fake that passes every visitor (a preview has no Turnstile secret and sends
 *           nothing real); the recorded checks are for assertions.
 *   tests   `fakeChallenge()`: records the checks and passes or fails them as the test says.
 */

export interface ChallengeProvider {
  id: "turnstile" | "fake";
  /**
   * True when the visitor passed. Never throws: a provider that can't answer fails the visitor. `ip`
   * is for the fakes' records only; the real adapter never sends it to Cloudflare.
   */
  verify(input: { token: string; ip: string }): Promise<boolean>;
}

const TURNSTILE_VERIFY = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

/** The real adapter; the secret comes from the caller (encore's `secret()` lives in the service file). */
export const turnstile = (secretKey: string): ChallengeProvider => ({
  id: "turnstile",
  async verify({ token }) {
    if (!token || token.length > 2048) return false;
    try {
      const body = challengeSiteverifyBody({ secret: secretKey, token });
      const res = await fetch(TURNSTILE_VERIFY, {
        method: "POST",
        body,
        signal: AbortSignal.timeout(5_000),
      });
      if (!res.ok) return false;
      return ((await res.json()) as { success?: boolean }).success === true;
    } catch {
      return false;
    }
  },
});

/** The preview environment's provider: passes every visitor, records nothing outside the process. */
export const previewChallenge: ChallengeProvider = { id: "fake", verify: async () => true };

let override: ChallengeProvider | null = null;

/** The one test seam: swap the provider. Refuses outside `encore test` and previews. */
export function overrideChallengeProvider(impl: ChallengeProvider): void {
  assertFakesAllowed("overrideChallengeProvider");
  override = impl;
}

/** Restore the override (call in `afterAll`; `fakeChallenge().restore` does the same). */
export const restoreChallengeProviders = (): void => {
  override = null;
};

/**
 * The provider this environment uses: an installed fake, else the preview fake in a preview, else the
 * real Turnstile when a secret is set, else null (no check configured: local runs and tests pass,
 * every deployed environment refuses; the caller decides).
 */
export function challengeProvider(secretKey: string | null | undefined): ChallengeProvider | null {
  if (override) return override;
  if (fakeProviders()) return previewChallenge;
  return secretKey ? turnstile(secretKey) : null;
}

export interface ChallengeCheck {
  token: string;
  ip: string;
}

/**
 * Laravel-style fake for `encore test`: records every check and answers with `passes` (default: the
 * token `token` passes, anything else fails). `failNext()` fails the next check whatever the token.
 */
export function fakeChallenge(passes: (token: string) => boolean = (t) => t === "token") {
  const records: ChallengeCheck[] = [];
  let failures = 0;
  overrideChallengeProvider({
    id: "fake",
    async verify(input) {
      records.push(input);
      if (failures > 0) {
        failures -= 1;
        return false;
      }
      return passes(input.token);
    },
  });
  return {
    sent: (): readonly ChallengeCheck[] => records,
    failNext(n = 1) {
      failures += n;
    },
    assertChecked(m: { token?: string; ip?: string } = {}) {
      if (
        !records.some(
          (r) =>
            (m.token === undefined || r.token === m.token) && (m.ip === undefined || r.ip === m.ip),
        )
      )
        throw new Error(`expected a visitor check matching ${JSON.stringify(m)}, none made`);
    },
    assertNothingChecked() {
      if (records.length) throw new Error(`expected no visitor check, ${records.length} made`);
    },
    restore: restoreChallengeProviders,
  };
}
