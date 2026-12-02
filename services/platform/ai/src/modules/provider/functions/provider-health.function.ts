import type { ModelStatus } from "./provider-status.function";

/*
 * The Ops health line per AI provider (AI-D10, ACA-1389): one word for the operator from what
 * is already known (the kill switch, the provider's operator flag, whether its secret is set and
 * the last recorded model outcome with its time). Never calls a provider and never carries a key
 * or the provider's text. Pure, tested on its own.
 */
export type ProviderHealth =
  /** `ai.engine` is off: no provider is called at all. */
  | "engine_off"
  /** The provider's operator flag is off (Bedrock while `ai.provider.bedrock` is off). */
  | "not_allowed"
  /** Its secret is not set. */
  | "not_configured"
  /** Nothing recorded yet (no real call and no check since the record expired). */
  | "unchecked"
  /** The last call or check worked, within `STALE_AFTER_MS`. */
  | "healthy"
  /** The last call or check worked, but longer ago than `STALE_AFTER_MS`. */
  | "stale"
  /** The last lasting outcome was a refusal: key rejected, no credit or model not callable. */
  | "failing";

/** A working outcome older than this reads "stale": run the model check again. */
export const STALE_AFTER_MS = 24 * 60 * 60 * 1000;

export function providerHealth(p: {
  engineOn: boolean;
  allowed: boolean;
  configured: boolean;
  status: ModelStatus;
  checkedAt: string | null;
  now: Date;
}): ProviderHealth {
  if (!p.engineOn) return "engine_off";
  if (!p.allowed) return "not_allowed";
  if (!p.configured) return "not_configured";
  if (p.status === "unknown" || p.checkedAt === null) return "unchecked";
  if (p.status !== "callable") return "failing";
  const at = Date.parse(p.checkedAt);
  if (Number.isNaN(at)) return "unchecked";
  return p.now.getTime() - at > STALE_AFTER_MS ? "stale" : "healthy";
}
