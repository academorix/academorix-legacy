/*
 * The source rules of check-no-fixtures, apart so a test can feed them every spelling (ACA-1622).
 *
 * An import is matched however it is written: `import … from`, `export … from`, a bare `import "…"`,
 * `import(…)` or `require(…)`, with or without a space, in single, double or back quotes, and with a
 * subpath after the entry. A deep import into the package's `src/` is any quoted string that reaches
 * it, by the package name or by a relative path (`../../../packages/…/oversight-api/src/…`).
 */

const QUOTE = "[\"'`]";
const BODY = "[^\"'`]*";
/** The ways a module is named in code: from, import(, import , require(. */
const LEAD = "(?:\\bfrom\\s*|\\bimport\\s*\\(\\s*|\\bimport\\s+|\\brequire\\s*\\(\\s*)";

/** The fixture or HTTP adapter, by its package entry (or a subpath of it). */
export const ADAPTER = new RegExp(
  `${LEAD}${QUOTE}@academorix/oversight-api/(?:fixture|http)(?:/${BODY})?${QUOTE}`,
);
/** Any string that reaches into the package's src/, by name or by a relative path. */
export const DEEP = new RegExp(`${QUOTE}${BODY}oversight-api/src/`);
/** The browser's ways to reach the network directly. */
export const NETWORK =
  /\bfetch\s*\(|\bXMLHttpRequest\b|\bnew\s+WebSocket\b|\bnew\s+EventSource\b|\bsendBeacon\s*\(/;

/** A line that starts as a comment: a network word there is prose (imports are checked on every line). */
const COMMENT = /^\s*(\/\/|\*|\/\*)/;

/** The findings for one source line of the file `rel` (relative to the app). */
export function lineFindings(rel, line, allowed = new Set(["src/lib/backend.ts"])) {
  const out = [];
  if (ADAPTER.test(line) && !allowed.has(rel))
    out.push(
      "imports an adapter; only src/lib/backend.ts may. Use the hooks of @academorix/oversight-api/react.",
    );
  if (DEEP.test(line)) out.push("deep import into the package's src/; import it by its exports.");
  if (NETWORK.test(line) && !COMMENT.test(line))
    out.push("calls the network; a screen reads and writes through the hooks only.");
  return out;
}
