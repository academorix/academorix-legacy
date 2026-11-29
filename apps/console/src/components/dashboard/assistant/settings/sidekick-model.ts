import type { SidekickTab } from "@academorix/api";

/*
 * The Sidekick's pure parts (plan ai-full-scope §4), kept free of runtime imports so
 * scripts/__tests__/sidekick.test.mjs can load them directly:
 *
 *   visibleTabs        the settings tabs exactly as the server listed them (never a role check)
 *   creditsLine        the line under a reply from the server's `done` numbers
 *   approvalEditSteps  Edit on an approval card: deny the token first, then open the flow
 */

const KNOWN: readonly SidekickTab[] = ["me", "permissions", "academy", "usage", "history"];

/** The server's tabs, in its order; anything unknown is dropped. Nothing is added client-side. */
export const visibleTabs = (server: readonly string[]): SidekickTab[] =>
  server.filter((x): x is SidekickTab => (KNOWN as readonly string[]).includes(x));

type Translate = (
  key: "ai.draftLabel.credits" | "console.ai.credits.left",
  vars: { count: number } | { remaining: string; allowance: string },
) => string;

/**
 * "4 credits · 409 of 1,000 left this month": the question's credits and what the person has
 * left, from the server's ledger (ADR 0038). Null while the server sent no credits (token pricing
 * off), so the reply shows no line.
 */
export function creditsLine(
  turn: { credits?: number | null; remaining?: number | null; allowance?: number | null },
  t: Translate,
  formatNumber: (n: number) => string,
): string | null {
  if (typeof turn.credits !== "number") return null;
  const used = t("ai.draftLabel.credits", { count: turn.credits });
  if (typeof turn.remaining !== "number" || typeof turn.allowance !== "number") return used;
  return `${used} · ${t("console.ai.credits.left", {
    remaining: formatNumber(turn.remaining),
    allowance: formatNumber(turn.allowance),
  })}`;
}

/**
 * Edit on the approval card: the token is denied first (it can never be used afterwards), then the
 * owning flow the server named opens. Null when the server named no console flow (no Edit).
 */
export function approvalEditSteps(approval: {
  token: string;
  edit?: { console: string | null } | null;
}): readonly [{ deny: string }, { open: string }] | null {
  const to = approval.edit?.console;
  if (!to || !to.startsWith("/")) return null;
  return [{ deny: approval.token }, { open: to }];
}
