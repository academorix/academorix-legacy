/*
 * Retiring the pasted connector token (ACA-2726; threat CD, finding F-AI-06 in
 * apps/academorix/docs/src/internal/security/threat-model-ai-surface.md). Pure: the endpoints pass what they read.
 *
 * Before OAuth, a family connected an outside assistant to the billing tools by pressing Allow in
 * the app and pasting the token it showed once into the assistant, which then sent it on every
 * call to the session endpoint `POST /assistant/mcp` as `X-Academorix-Connector` (mcp/legacy.ts).
 * A pasted token is a bearer value bound to no audience, and Claude.ai and ChatGPT can't use one.
 *
 * Where an academy connects outside assistants with OAuth (this environment serves the
 * authorization server and `ai.oauth` is on for the academy; production stays dark until the
 * switch-on gates), the pasted token is retired:
 *
 *   - no new token is minted (`mayMintPastedToken`): the app's sheet is the OAuth consent screen;
 *   - a token minted before keeps working until its grant expires (90 days at most) or is revoked,
 *     and only through its live grant: the session alone never reaches the tools there any more;
 *   - after that every message is refused with "connect with OAuth": the header path is gone for
 *     that academy (`legacyMcpPath`), and the expired grants are purged 30 days later.
 *
 * Where OAuth is not on (production today), nothing changes: `ai.connectors.consent` decides as it
 * did, so no production behaviour moves before the switch-on.
 */

/** The stable code `POST /assistant/connectors/grants` answers once the pasted token is retired. */
export const PASTED_TOKEN_RETIRED = "assistant_connector_token_retired";

export interface LegacyPathFacts {
  /** OAuth is how outside assistants connect in this academy (served here and `ai.oauth` on). */
  retired: boolean;
  /** `ai.connectors.consent` is on for the academy (the pre-OAuth consent). */
  consentOn: boolean;
  /**
   * The caller sent the token of one of their own live (unexpired, unrevoked) grants in this
   * academy. Looked up only while `retired` or `consentOn` (`needsGrant`).
   */
  grant: boolean;
}

export type LegacyPathVerdict =
  | { ok: true; via: "session" | "grant" }
  | { ok: false; refusal: "consent_required" | "connect_with_oauth" };

/** Whether the session endpoint needs a live grant at all (so the grant lookup can be skipped). */
export const needsGrant = (f: Pick<LegacyPathFacts, "retired" | "consentOn">): boolean =>
  f.retired || f.consentOn;

/**
 * How one message (anything but ping and notifications) may reach the billing tools on the session
 * endpoint: through the person's live grant, through the session alone (only while neither OAuth
 * nor the consent is on, exactly as before), or not at all.
 */
export function legacyMcpPath(f: LegacyPathFacts): LegacyPathVerdict {
  if (!needsGrant(f)) return { ok: true, via: "session" };
  if (f.grant) return { ok: true, via: "grant" };
  return { ok: false, refusal: f.retired ? "connect_with_oauth" : "consent_required" };
}

/** Whether `POST /assistant/connectors/grants` may mint a pasted token. */
export const mayMintPastedToken = (f: Pick<LegacyPathFacts, "retired">): boolean => !f.retired;

/**
 * Whether Connected apps may list and revoke the caller's pasted-token grants
 * (`GET` and `DELETE /assistant/connectors/grants`): wherever a kept token can still work. That is
 * the consent on, or the token retired: with OAuth on and the consent off, an old token still
 * reaches the tools through its live grant (`legacyMcpPath`), so the person must still see and
 * revoke it. Consent and minting stay behind the consent (and minting behind `mayMintPastedToken`).
 */
export const mayManageGrants = (f: Pick<LegacyPathFacts, "retired" | "consentOn">): boolean =>
  needsGrant(f);
