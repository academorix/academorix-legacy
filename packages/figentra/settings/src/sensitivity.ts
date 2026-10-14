import type { SettingDefinition } from "./define";

/*
 * Sensitivity (spec 049, Requirements 4.2 and 5). A `secret` is write-only: clients and audit
 * see only whether it is set. A `pii` value is masked in audit diffs.
 */

export const isSecret = (def: Pick<SettingDefinition, "sensitivity">): boolean =>
  def.sensitivity === "secret";

/** What a client sees for a secret key instead of its value. */
export interface SecretStatus {
  set: boolean;
  setAt: string | null;
  setBy: string | null;
}

/** Mask a value for an audit diff: secret → "set" / "cleared", pii → "••••" + last 2. */
export function maskForAudit(def: Pick<SettingDefinition, "sensitivity">, value: unknown): unknown {
  if (value === undefined) return null;
  if (def.sensitivity === "secret") return value === null ? "cleared" : "set";
  if (def.sensitivity === "pii") {
    if (value === null) return null;
    const s = typeof value === "string" ? value : JSON.stringify(value);
    return s.length <= 2 ? "••••" : `••••${s.slice(-2)}`;
  }
  return value;
}
