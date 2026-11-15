import type { SiteWordLocale } from "@academorix/domain";

/*
 * Pure text helpers for the Website words screen (Ops → Website → Words): the cut-off preview of
 * a button and the word-level diff of draft against live. No React, no request. The rules about
 * length and placeholders are the domain's (`checkPlatformWord`, see `words-check.ts`): one source
 * for the screen and the server.
 */

export const WORD_LOCALES = ["en", "ar", "ru"] as const satisfies readonly SiteWordLocale[];
export type WordLocale = (typeof WORD_LOCALES)[number];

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
