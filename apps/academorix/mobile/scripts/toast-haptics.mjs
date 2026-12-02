/**
 * Row 4.24 / AGENTS.md rule 7: every confirmation (a success or danger toast) is felt as well as
 * seen. A raw `toast.show({ variant: "success" | "danger" })` needs a haptic (`@/src/functions/haptics.function`) call in the
 * few lines before it; `toastSuccess` / `toastFailure` (src/components/commerce/feedback.ts) do both.
 */
const SHOW = /^toast\.show\(\s*\{[^}]*?variant:\s*"(success|danger)"/;
const BEFORE = 8; // lines above the toast that may hold its haptic

/**
 * 1-based lines of success / danger toasts in `source` with no haptic just before them. The
 * window stops at the previous toast, so an `onSuccess` haptic never covers the `onError` toast.
 */
export const silentToastLines = (source) => {
  const lines = source.split("\n");
  // A file-local helper that fires a haptic (`const success = () => void Haptics…`) counts too.
  const helpers = [
    ...source.matchAll(/(?:const|function)\s+(\w+)\s*=?[^\n]*\n?[^\n]*Haptics\.\w+Async\(/g),
  ].map((m) => m[1]);
  const haptic = new RegExp(`Haptics\\.\\w+Async\\(${helpers.map((h) => `|\\b${h}\\(`).join("")}`);
  const out = [];
  let prev = 0; // 1-based line of the previous toast.show of any variant
  for (const m of source.matchAll(/toast\.show\(/g)) {
    const line = source.slice(0, m.index).split("\n").length;
    const start = Math.max(prev, line - 1 - BEFORE);
    prev = line;
    if (!SHOW.test(source.slice(m.index))) continue;
    if (!haptic.test(lines.slice(start, line).join("\n"))) out.push(line);
  }
  return out;
};

/** `path:line` offenders among `files` ({ [relativePath]: source }), sorted. */
export const findSilentToasts = (files) =>
  Object.entries(files)
    .filter(([rel]) => rel.endsWith(".tsx") && !rel.includes(".test."))
    .flatMap(([rel, src]) => silentToastLines(src).map((l) => `${rel}:${l}`))
    .sort();
