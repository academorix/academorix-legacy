/**
 * apps/academorix/docs/src/internal/standards/ui.md section 5 (what, why, action): a failed load names what did not load, so every
 * `QueryState` / `QueryPending` passes its own `title` (the generic "Couldn't load" is the fallback,
 * not the goal). A tag with a prop spread passes (its caller decides). The scan balances `{}` and
 * quotes, so a prop like `skeleton={<Skeleton />}` does not end the tag early.
 */
const OPEN = /<(QueryState|QueryPending)\b/g;

/** 1-based lines of `QueryState` / `QueryPending` tags in `source` that pass no `title`. */
export const untitledQueryLines = (source) => {
  const out = [];
  for (const m of source.matchAll(OPEN)) {
    let i = m.index + m[0].length;
    let depth = 0;
    let quote = null;
    let end = -1;
    for (; i < source.length; i++) {
      const c = source[i];
      if (quote) {
        if (c === "\\") i++;
        else if (c === quote) quote = null;
        continue;
      }
      if (c === '"' || c === "'" || c === "`") quote = c;
      else if (c === "{") depth++;
      else if (c === "}") depth--;
      else if (c === ">" && depth === 0) {
        end = i;
        break;
      }
    }
    if (end < 0) continue;
    const props = source.slice(m.index + m[0].length, end);
    if (/\{\.\.\./.test(props) || /\btitle=/.test(props)) continue;
    out.push(source.slice(0, m.index).split("\n").length);
  }
  return out;
};

/** `{ [path]: count }` of untitled tags per file among `files` ({ [relativePath]: source }). */
export const countUntitled = (files) => {
  const out = {};
  for (const [rel, src] of Object.entries(files)) {
    if (!rel.endsWith(".tsx") || rel.includes(".test.") || rel === "src/components/ui/screen.tsx")
      continue;
    const n = untitledQueryLines(src).length;
    if (n) out[rel] = n;
  }
  return out;
};

/** The files that grew or newly appeared against `baseline` ({ [path]: count }): a ratchet. */
export const titleRegressions = (counts, baseline) =>
  Object.entries(counts)
    .filter(([rel, n]) => n > (baseline[rel] ?? 0))
    .map(([rel, n]) => `${rel}: ${n} untitled failed-load state(s), baseline ${baseline[rel] ?? 0}`)
    .sort();
