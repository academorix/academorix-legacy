/*
 * Pure rules for the usage meters (R1-73): which state a meter is in, from the server's own
 * counts. Counts only: the server prices packs and overage; nothing here computes money.
 */

export type MeterState = "ok" | "near" | "usedUp" | "overAllowance" | "atCap";

export interface MeterInput {
  used: number;
  /** The plan's allowance (null = no plan limit). */
  allowance: number | null;
  /** The academy's own cap (null or 0 = none). */
  cap: number | null;
  /** Purchased credits / videos left. */
  packsLeft: number;
}

export interface MeterView {
  state: MeterState;
  tone: "default" | "warning" | "danger";
  /** Units used beyond the plan allowance (drawn from packs). 0 when none. */
  overAllowance: number;
  /** The cap that applies, or null. */
  cap: number | null;
  /** Whole-unit percentage of the cap used (capped at 100), null with no cap. */
  capPercent: number | null;
}

export function meterView(m: MeterInput): MeterView {
  const cap = m.cap !== null && m.cap > 0 ? m.cap : null;
  const overAllowance = m.allowance !== null && m.used > m.allowance ? m.used - m.allowance : 0;
  const limit = cap !== null && (m.allowance === null || cap < m.allowance) ? cap : m.allowance;
  let state: MeterState = "ok";
  if (cap !== null && m.used >= cap) state = "atCap";
  else if (overAllowance > 0) state = "overAllowance";
  else if (m.allowance !== null && m.allowance > 0 && m.used >= m.allowance) state = "usedUp";
  else if (limit !== null && limit > 0 && m.used * 100 >= limit * 80) state = "near";
  const tone =
    state === "atCap" || state === "usedUp" ? "danger" : state === "ok" ? "default" : "warning";
  return {
    state,
    tone,
    overAllowance,
    cap,
    capPercent: cap === null ? null : Math.min(100, Math.floor((m.used * 100) / cap)),
  };
}
