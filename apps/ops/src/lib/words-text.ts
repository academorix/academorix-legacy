import type { SiteWordLocale } from "@academorix/domain";

/*
 * Pure text helpers for the Website words screen (Ops → Website → Words): the cut-off preview of
 * a button and the word-level diff of draft against live. No React, no request. The rules about
 * length and placeholders are the domain's (`checkPlatformWord`, see `words-check.ts`): one source
 * for the screen and the server.
 */

/**
 * The fifteen languages of the platform's words, in the owner's order (English first, as the
 * source). The list is the domain's `SITE_WORD_LOCALES` (a runtime import would stop the unit tests
 * of this folder, which run without the package build), and the type below fails the build when
 * the domain gains or loses one without this file following.
 */
export const WORD_LOCALES = [
  "en",
  "ar",
  "hi",
  "ur",
  "bn",
  "ml",
  "fil",
  "fa",
  "ru",
  "zh-Hans",
  "fr",
  "es",
  "pt-BR",
  "de",
  "tr",
] as const satisfies readonly SiteWordLocale[];
export type WordLocale = (typeof WORD_LOCALES)[number];
export const WORD_LOCALES_MATCH_DOMAIN: Exclude<SiteWordLocale, WordLocale> extends never
  ? true
  : never = true;

/**
 * The three languages every template, policy and phrase must be complete in before it can go live
 * (the domain's `SITE_CORE_LOCALES`); the other twelve are optional and fall back to the default
 * language's words while they have gaps.
 */
export const CORE_LOCALES = ["en", "ar", "ru"] as const satisfies readonly WordLocale[];

/** Whether a language is one a publish needs complete. */
export const isCoreLocale = (l: WordLocale): boolean =>
  (CORE_LOCALES as readonly string[]).includes(l);

/** English is the source every other language is translated from. */
export const SOURCE_LOCALE: WordLocale = "en";

/** Whether a string is one of the fifteen codes. */
export const isWordLocale = (v: unknown): v is WordLocale =>
  typeof v === "string" && (WORD_LOCALES as readonly string[]).includes(v);

/** A record with one value per language. */
export function eachLocale<T>(f: (l: WordLocale) => T): Record<WordLocale, T> {
  return Object.fromEntries(WORD_LOCALES.map((l) => [l, f(l)])) as Record<WordLocale, T>;
}

/**
 * The plural form a phrase's key stands for (`org.title.few` → "few", `live.groupsMany` → "many"),
 * or null for a key that is not one form of a counted phrase. The domain's own reading of the key
 * is private; this one says the same for the wording ("French needs the many form").
 */
export function pluralFormOf(key: string): string | null {
  const dotted = /\.(zero|one|two|few|many|other)$/.exec(key)?.[1];
  if (dotted) return dotted;
  return /^live\.groups(Zero|One|Two|Few|Many|Other)$/.exec(key)?.[1]?.toLowerCase() ?? null;
}

/** Characters as a person counts them (a surrogate pair is one). */
export const lengthOf = (text: string): number => Array.from(text.trim()).length;

/** The text as a button of `limit` characters shows it: cut, with an ellipsis. */
export function cutOff(text: string, limit: number): string {
  const chars = Array.from(text.trim());
  if (chars.length <= limit) return text.trim();
  return `${chars
    .slice(0, Math.max(1, limit - 3))
    .join("")
    .trimEnd()}…`;
}

export type DiffKind = "same" | "removed" | "added";
export interface DiffPart {
  kind: DiffKind;
  text: string;
}

const tokens = (s: string): string[] => s.match(/\s+|[^\s]+/gu) ?? [];

/**
 * A word-level difference. `side: "live"` returns the live text with the words the draft drops
 * marked `removed`; `side: "draft"` returns the draft with the words it adds marked `added`.
 * Whitespace stays with the text around it, so a part can be joined back into the sentence.
 */
export function diffWords(live: string, draft: string, side: "live" | "draft"): DiffPart[] {
  const a = tokens(live);
  const b = tokens(draft);
  // Longest common subsequence of tokens.
  const lcs: number[][] = Array.from({ length: a.length + 1 }, () =>
    Array.from({ length: b.length + 1 }, () => 0),
  );
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      lcs[i]![j] =
        a[i] === b[j] ? lcs[i + 1]![j + 1]! + 1 : Math.max(lcs[i + 1]![j]!, lcs[i]![j + 1]!);
  const parts: DiffPart[] = [];
  const push = (kind: DiffKind, text: string) => {
    const last = parts[parts.length - 1];
    if (last && last.kind === kind) last.text += text;
    else parts.push({ kind, text });
  };
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      push("same", a[i]!);
      i++;
      j++;
    } else if (j < b.length && (i === a.length || lcs[i]![j + 1]! >= lcs[i + 1]![j]!)) {
      if (side === "draft") push("added", b[j]!);
      j++;
    } else {
      if (side === "live") push("removed", a[i]!);
      i++;
    }
  }
  // A mark covers words only: the spaces at its edges stay plain, the ones inside stay marked.
  const out: DiffPart[] = [];
  const add = (kind: DiffKind, text: string) => {
    if (text === "") return;
    const last = out[out.length - 1];
    if (last && last.kind === kind) last.text += text;
    else out.push({ kind, text });
  };
  for (const p of parts) {
    if (p.kind === "same") {
      add("same", p.text);
      continue;
    }
    const lead = /^\s*/.exec(p.text)![0];
    const trail = /\s*$/.exec(p.text.slice(lead.length))![0];
    add("same", lead);
    add(p.kind, p.text.slice(lead.length, p.text.length - trail.length));
    add("same", trail);
  }
  return out;
}
