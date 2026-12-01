// The tests' reader of styles/globals.css: every rule as its at-rules, its selector, the selector's
// parts (a list split at its top-level commas) and its declarations, comments dropped. Enough for the
// help stylesheet (no strings holding braces); not a general CSS parser.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const app = join(dirname(fileURLToPath(import.meta.url)), "..");

/** A selector list split at its top-level commas: `a, :is(b, c)` → [`a`, `:is(b, c)`]. */
export function selectorParts(selector) {
  const parts = [];
  let depth = 0;
  let current = "";
  for (const ch of selector) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (ch === "," && depth === 0) {
      parts.push(current.trim());
      current = "";
    } else current += ch;
  }
  parts.push(current.trim());
  return parts.map((p) => p.replace(/\s+/g, " "));
}

/** The rules of a stylesheet's text. */
export function cssRules(css) {
  const rules = [];
  const stack = [];
  let buf = "";
  for (const ch of css.replace(/\/\*[\s\S]*?\*\//g, "")) {
    if (ch === "{") {
      stack.push(buf.trim());
      buf = "";
    } else if (ch === "}") {
      const selector = (stack.pop() ?? "").replace(/\s+/g, " ");
      const decls = new Map();
      for (const part of buf.split(";")) {
        const at = part.indexOf(":");
        if (at > 0) decls.set(part.slice(0, at).trim(), part.slice(at + 1).trim());
      }
      if (decls.size) {
        rules.push({
          at: stack.filter((s) => s.startsWith("@")),
          selector,
          parts: selectorParts(selector),
          decls,
        });
      }
      buf = "";
    } else buf += ch;
  }
  return rules;
}

/** The help stylesheet's text. */
export const helpCss = () => readFileSync(join(app, "src/styles/globals.css"), "utf8");
