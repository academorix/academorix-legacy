import { healthSignals, type HealthLike } from "./dashboard.function.ts";

/*
 * The Ops top bar's status chip (board OpsHome "All systems normal"): one word for the platform,
 * from the same health answer and the same signals the dashboard's "Needs attention" list uses, so
 * the chip and the list never disagree. Pure. Unknown (still loading, or the read failed) shows no
 * chip at all: the shell never claims "normal" without an answer.
 */

export type ShellStatus = "normal" | "maintenance" | "warning" | "failing";

/** A failure wins, then platform maintenance, then any other warning. */
export function shellStatus(health: HealthLike | null | undefined): ShellStatus | null {
  if (!health) return null;
  const signals = healthSignals(health);
  if (signals.some((s) => s.severity === "danger")) return "failing";
  if (signals.some((s) => s.kind === "maintenance")) return "maintenance";
  return signals.length > 0 ? "warning" : "normal";
}

/** The chip's colour role per status (the word beside it carries the meaning, never the colour alone). */
export const SHELL_STATUS_COLOR = {
  normal: "success",
  maintenance: "warning",
  warning: "warning",
  failing: "danger",
} as const satisfies Record<ShellStatus, "success" | "warning" | "danger">;
