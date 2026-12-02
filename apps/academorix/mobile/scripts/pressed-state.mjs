/**
 * apps/academorix/docs/src/internal/standards/ui.md 5e ("every interactive element has every state"): a bare React Native
 * `Pressable` must show a pressed state. It passes with an `active:` class, a `style` function
 * (which receives `pressed`), a spread of props (its caller decides), or a `// pressed-ok: <why>`
 * comment on the line before it (a press-and-hold target, a backdrop, a full-screen tap zone).
 * Otherwise use `PressableScale` (src/components/ui/press.tsx) or add `active:opacity-70` on calm screens.
 * `PressableScale` and HeroUI `Button` draw their own pressed state and are not matched.
 */
// `=>` is allowed inside the tag so an inline arrow function does not end the match early.
const PRESSABLE = /<Pressable\b((?:=>|[^>])*?)\/?>/g;

/** 1-based lines of bare `Pressable`s in `source` that show no pressed state. */
export const barePressableLines = (source) => {
  const lines = source.split("\n");
  const out = [];
  for (const m of source.matchAll(PRESSABLE)) {
    const props = m[1];
    if (/\{\.\.\./.test(props)) continue;
    if (/\bactive:/.test(props)) continue;
    if (/\bstyle=\{\s*\(/.test(props)) continue;
    const line = source.slice(0, m.index).split("\n").length;
    if (/pressed-ok:/.test(lines[line - 2] ?? "") || /pressed-ok:/.test(lines[line - 1] ?? ""))
      continue;
    out.push(line);
  }
  return out;
};

/** `{ [path]: count }` of bare pressables per file among `files` ({ [relativePath]: source }). */
export const countBarePressables = (files) => {
  const out = {};
  for (const [rel, src] of Object.entries(files)) {
    if (!rel.endsWith(".tsx") || rel.includes(".test.")) continue;
    const n = barePressableLines(src).length;
    if (n) out[rel] = n;
  }
  return out;
};

/**
 * The files that grew or newly appeared against `baseline` ({ [path]: count }): a ratchet, so the
 * revamp cannot regress while the older sites are cleared one by one.
 */
export const pressableRegressions = (counts, baseline) =>
  Object.entries(counts)
    .filter(([rel, n]) => n > (baseline[rel] ?? 0))
    .map(([rel, n]) => `${rel}: ${n} bare Pressable(s), baseline ${baseline[rel] ?? 0}`)
    .sort();
