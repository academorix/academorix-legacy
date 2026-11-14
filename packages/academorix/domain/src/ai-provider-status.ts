/*
 * What Settings → AI says about a provider (console and mobile alike), from the server's answer
 * only: whether its secret is set and the model status recorded from the last real call or check
 * (services/platform/ai `modelStatusOf`: callable, key_rejected, no_credit, not_callable, or
 * unknown before any). "Ready" only after a call or a check that worked; a secret that is merely
 * set, with nothing recorded yet, is "Not checked yet". Pure, tested on its own.
 */

export type AiProviderStatusKind =
  | "not_configured"
  | "key_rejected"
  | "no_credit"
  | "model_unavailable"
  | "ready"
  | "not_checked";

export interface AiProviderStatusInput {
  /** The provider's secret is set (or the test fake answers). */
  configured: boolean;
  /** The recorded model status: callable | not_callable | key_rejected | no_credit | unknown. */
  modelStatus: string;
}

export function aiProviderStatusKind(p: AiProviderStatusInput): AiProviderStatusKind {
  if (!p.configured) return "not_configured";
  switch (p.modelStatus) {
    case "callable":
      return "ready";
    case "key_rejected":
      return "key_rejected";
    case "no_credit":
      return "no_credit";
    case "not_callable":
      return "model_unavailable";
    default:
      // "unknown", or anything a newer server sends: never shown as ready.
      return "not_checked";
  }
}

/** A status that a member can fix by checking again (nothing recorded, or a problem). */
export const aiProviderNeedsCheck = (k: AiProviderStatusKind): boolean =>
  k !== "ready" && k !== "not_configured";
