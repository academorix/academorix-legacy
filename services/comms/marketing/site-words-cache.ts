import type { SiteWordsExtras } from "@academorix/domain";

/*
 * The composed words of an academy, kept 60 s in this process (site-words.ts). Its own file so the
 * policies and the trial terms can drop an academy's entry the moment they change without importing
 * the module that imports them.
 */
export const wordsMemo = new Map<string, { at: number; value: SiteWordsExtras }>();
export const WORDS_MEMO_MS = 60_000;
export const WORDS_MEMO_MAX = 500;

/** Drop an academy's composed words at once (its words, trial, VAT note or policies changed). */
export function dropWordsExtras(tenantId: string): void {
  for (const k of wordsMemo.keys()) if (k.startsWith(`${tenantId}|`)) wordsMemo.delete(k);
}
