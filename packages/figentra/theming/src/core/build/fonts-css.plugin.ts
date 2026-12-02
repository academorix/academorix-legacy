/*
 * The vetted-font rules for the generated stylesheet (R1-38c). The run time sets one attribute on
 * `:root` (`data-academy-font="<id>"`); these rules map each vetted id to the font variables, so the
 * stylesheets' own `:root:lang(ar)` rules stay in the cascade (an inline variable would beat them).
 *
 *  - `:root[data-academy-font="id"]`            sets the Latin stacks (and the two Arabic variables);
 *  - `:root[data-academy-font="id"]:lang(ar)`   (for EVERY face) puts the Arabic stacks on
 *    `--font-sans` / `--font-display`, one class more specific than the id rule above. The id rule
 *    is as specific as the stylesheet's `:root:lang(ar)` and comes later, so without this rule a
 *    face without Arabic would replace the Arabic stack in Arabic (lead verdict Z6); for such a face
 *    the Arabic stacks are the baseline's.
 * Pure: the caller (scripts/build.ts) writes the text into the generated file.
 */

import { fontStacks, type FontSet } from "../fonts";
import { FONT_ATTRIBUTE } from "../web/vars";

const attr = (id: string) => `:root[${FONT_ATTRIBUTE}="${id.replace(/["\\\\]/g, "\\$&")}"]`;

export function fontsCss(fonts: FontSet): string {
  const out: string[] = [
    "/* Vetted academy fonts: generated from the vetted font list (src/core/build/fonts-css.plugin.ts). */",
  ];
  for (const f of fonts.list) {
    const s = fontStacks(fonts, f.id);
    out.push(
      `${attr(f.id)} {\n  --font-sans: ${s.sans};\n  --font-display: ${s.display};\n  --font-arabic: ${s.arabic};\n  --font-arabic-display: ${s.arabicDisplay};\n}`,
    );
    out.push(
      `${attr(f.id)}:lang(ar) {\n  --font-sans: ${s.arabic};\n  --font-display: ${s.arabicDisplay};\n}`,
    );
  }
  return out.join("\n\n") + "\n";
}
