// The canvas's tokens are `lab()` colours, and a mix of them in oklch has no hue (`oklch(0.95 0.008 none)`): the
// browser keeps the chroma and reads the missing hue as 0, a PINK tint (the pink pay card, the pink breadcrumb bar
// and the pale pink rings of the owner's list, A6). The same mix in oklab has no hue to lose and gives the colour
// the canvas meant. `hueSafeMixes(css)` rewrites every `color-mix(in oklch, ...)` to oklab; land-live.mjs applies
// it to the stylesheet it writes, and
//   node scripts/hue-safe-mix.mjs <file.css>
// applies it to a stylesheet already written (the same result, without the design canvas).
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const START = "color-mix(in oklch,";

export function hueSafeMixes(css) {
  let out = "";
  let at = 0;
  for (;;) {
    const i = css.indexOf(START, at);
    if (i === -1) return out + css.slice(at);
    // the matching close parenthesis of this color-mix (its arguments hold var(...) calls)
    let depth = 0;
    let end = -1;
    for (let j = i + "color-mix".length; j < css.length; j++) {
      if (css[j] === "(") depth++;
      else if (css[j] === ")" && --depth === 0) {
        end = j;
        break;
      }
    }
    if (end === -1) return out + css.slice(at);
    const call = css.slice(i, end + 1);
    out += css.slice(at, i) + call.replace("in oklch", "in oklab");
    at = end + 1;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url) && process.argv[2]) {
  const file = process.argv[2];
  const before = readFileSync(file, "utf8");
  const after = hueSafeMixes(before);
  if (after !== before) writeFileSync(file, after);
  console.log(`${file}: ${after === before ? "unchanged" : "rewritten"}`);
}
