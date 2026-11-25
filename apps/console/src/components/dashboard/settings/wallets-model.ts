import { pageGroups } from "./framework/model.ts";

/*
 * Settings → Family wallet, the server's credit rules (row 12.33). The wallet page's own card
 * keeps its page values; these are the real settings the server already holds for credits
 * (low-balance alert, expiry, excused make-up, parent funding override): the `credits` group of
 * the payments page, drawn by the Shared Renderer. They are academy-wide only (tenant scope), so
 * there is no branch switcher. Pure, so a node test imports it.
 */

export const WALLET_RULES = { page: "payments", groups: ["credits"], scope: "tenant" } as const;

/** The keys of the credit rules the console offers at the academy, in registry order. */
export const walletRuleKeys = (): string[] =>
  pageGroups(WALLET_RULES.page, WALLET_RULES.scope, WALLET_RULES.groups).flatMap((g) =>
    g.keys.map((k) => k.key as string),
  );
