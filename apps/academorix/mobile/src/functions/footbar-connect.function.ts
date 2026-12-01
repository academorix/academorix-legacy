import type { ConnectionStatus } from "@academorix/domain";

/**
 * The error our Footbar callback puts on the app's return URL when the child's family consent
 * does not stand (services/academorix/coaching/wearables `FAMILY_CONSENT_CALLBACK_ERROR`): nothing was
 * exchanged or stored. `footbar-connect.test.ts` keeps the two in step.
 */
export const FOOTBAR_FAMILY_CONSENT_ERROR = "family_consent_required";

/**
 * What the connect sheet tells the guardian once Footbar hands back:
 *  - `connected`: no error came back and the server says the link is connected;
 *  - `family_consent`: the callback refused because the child's family consent does not stand;
 *  - `failed`: any other error on the return URL (cancelled, exchange failed), or the server's
 *    answer is not a connected link.
 * Only `connected` may say "connected": the server's answer decides (AGENTS rule 5).
 */
export type FootbarConnectOutcome = "connected" | "family_consent" | "failed";

export function footbarConnectOutcome(input: {
  returnedError: string | null;
  status: ConnectionStatus | null | undefined;
}): FootbarConnectOutcome {
  if (input.returnedError === FOOTBAR_FAMILY_CONSENT_ERROR) return "family_consent";
  if (input.returnedError) return "failed";
  return input.status === "connected" ? "connected" : "failed";
}

/** The `error` our callback put on the return URL (`Linking.parse(url).queryParams`), if any. */
export function footbarReturnedError(
  params: Readonly<Record<string, unknown>> | null | undefined,
): string | null {
  const v = params?.error;
  if (typeof v === "string") return v || null;
  if (Array.isArray(v)) {
    const first = v.find((x): x is string => typeof x === "string" && x.length > 0);
    return first ?? null;
  }
  return null;
}
