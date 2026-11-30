/*
 * The source rules of check-no-fixtures, apart so a test can feed them every spelling (ACA-1622).
 *
 * An import is matched however it is written: `import … from`, `export … from`, a bare `import "…"`,
 * `import(…)` or `require(…)`, with or without a space, in single, double or back quotes, and with a
 * subpath after the entry. A deep import into the package's `src/` is any quoted string that reaches
 * it, by the package name or by a relative path (`../../../packages/oversight/api/src/…`, or `…/oversight-api/src/…` by the package name).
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
export const DEEP = new RegExp(`${QUOTE}${BODY}oversight(?:-api|/api)/src/`);
/** The browser's ways to reach the network directly. */
export const NETWORK =
  /\bfetch\s*\(|\bXMLHttpRequest\b|\bnew\s+WebSocket\b|\bnew\s+EventSource\b|\bsendBeacon\s*\(/;

/*
 * The demo-grade device proofs (a signature anyone can write, a keyless handshake code): the package's
 * `demo-proofs` entry may be imported only by `src/functions/demo/device-proofs.function.ts`, and that file only by `src/main.tsx`,
 * by `import()`, behind `isDemo`, so a production build cannot hold them (`--dist` checks the result too).
 * Any way of naming the entry or the file: a package or a relative path, any quote, import, export-from,
 * import() or require.
 */
export const DEMO_PROOFS = new RegExp(`${LEAD}${QUOTE}${BODY}demo-proofs${BODY}${QUOTE}`);
export const DEVICE_PROOFS = new RegExp(`${LEAD}${QUOTE}${BODY}device-proofs${BODY}${QUOTE}`);

/** A line that starts as a comment: a network word there is prose (imports are checked on every line). */
const COMMENT = /^\s*(\/\/|\*|\/\*)/;

/** The findings for one source line of the file `rel` (relative to the app). */
export function lineFindings(rel, line, allowed = new Set(["src/functions/backend.function.ts"])) {
  const out = [];
  if (ADAPTER.test(line) && !allowed.has(rel))
    out.push(
      "imports an adapter; only src/functions/backend.function.ts may. Use the hooks of @academorix/oversight-api/react.",
    );
  if (DEEP.test(line)) out.push("deep import into the package's src/; import it by its exports.");
  if (NETWORK.test(line) && !COMMENT.test(line))
    out.push("calls the network; a screen reads and writes through the hooks only.");
  if (!COMMENT.test(line)) {
    if (DEMO_PROOFS.test(line) && rel !== "src/functions/demo/device-proofs.function.ts")
      out.push(
        "imports the demo-grade proofs; only src/functions/demo/device-proofs.function.ts may, so a production build cannot.",
      );
    if (DEVICE_PROOFS.test(line) && !(rel === "src/main.tsx" && /import\(/.test(line)))
      out.push(
        "names the demo's device proofs; only src/main.tsx loads them, by import(), behind isDemo.",
      );
  }
  return out;
}
