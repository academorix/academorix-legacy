// The design canvas writes its frame rules with physical sides (`left: 0; right: 0`, `left: 50%` with
// a negative `margin-left`), and the site ships in Arabic: packages/academorix/cli/src/core/scripts/check/check-rtl.script.mjs fails a
// physical side unless it is marked `rtl-physical: <reason>`. `rtlSafeFrames(css)` rewrites the
// generated stylesheet so the check passes for the right reason:
//
// - a side that is the same in both directions becomes logical: `left: V; right: V` ->
//   `inset-inline: V`; a box centred with `left: 50%` and `margin-left: -W/2` (its `width` W) or
//   with `transform: translateX(-50%)` (no width) -> `inset-inline: 0; margin-inline: auto`
//   (with `width: fit-content` for the translate one). The box lands where it did in either
//   direction.
// - a side that is genuinely physical keeps it and gets the comment, with the reason: a box
//   anchored with `transform-origin: 0 0` (a frame scaled from its top-left corner;
//   transform-origin has no logical form), an `auto !important` reset of the physical position
//   the generated markup sets inline, or a selector in PHYSICAL below.
// - anything else is left as it is, so the check names it: make it logical in the canvas, or add
//   its selector to PHYSICAL with the reason.
//
// land-live.mjs applies it to the stylesheets it writes, and
//   node scripts/rtl-safe-frames.mjs <file.css>
// applies it to a stylesheet already written (the same result, without the design canvas).
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { comment, parse } from "postcss";

/** Frame parts whose side is physical by nature: a selector fragment -> the reason. */
export const PHYSICAL = new Map([
  [".fr-btns i", "the phone's hardware buttons sit on fixed physical sides of the device"],
  [".pay-card", "the generated markup places this card with an inline physical left"],
]);

const SIDE =
  /^(?:left|right)$|^(?:margin|padding|border|scroll-margin|scroll-padding)-(?:left|right)(?:-[a-z]+)?$/;
const ORIGIN_TOP_LEFT = /^(?:0(?:px)?|left)\s+(?:0(?:px)?|top)\b/;
const px = (v) => {
  const m = /^(-?\d+(?:\.\d+)?)px$/.exec(v.trim());
  return m ? Number(m[1]) : null;
};

const mark = (decl, reason) => {
  const next = decl.next();
  if (next?.type === "comment" && next.text.startsWith("rtl-physical:")) return;
  // the comment follows the declaration's own semicolon, so it stays on the declaration's line
  decl.parent.raws.semicolon = true;
  decl.after(comment({ text: `rtl-physical: ${reason}`, raws: { before: " " } }));
};

function rewriteRule(rule) {
  const decls = rule.nodes.filter((n) => n.type === "decl");
  if (!decls.some((d) => SIDE.test(d.prop))) return;
  const props = decls.map((d) => d.prop);
  // a property set twice in one rule is the canvas's own fallback: leave the rule to the check
  if (new Set(props).size !== props.length) return;
  const get = (p) => decls.find((d) => d.prop === p);
  const value = (d) => (d ? `${d.value}${d.important ? " !important" : ""}` : null);
  const left = get("left");
  const right = get("right");

  if (left && right && value(left) === value(right)) {
    left.prop = "inset-inline";
    right.remove();
  } else if (left && !right && left.value === "50%" && !left.important) {
    const marginLeft = get("margin-left");
    const width = get("width");
    const transform = get("transform");
    const half = marginLeft ? px(marginLeft.value) : null;
    const full = width ? px(width.value) : null;
    if (half !== null && full !== null && half < 0 && full === -2 * half && !get("margin-right")) {
      left.value = "0";
      left.prop = "inset-inline";
      marginLeft.prop = "margin-inline";
      marginLeft.value = "auto";
    } else if (
      !marginLeft &&
      !width &&
      transform?.value.replace(/\s+/g, "") === "translateX(-50%)"
    ) {
      left.value = "0";
      left.prop = "inset-inline";
      transform.remove();
      left.after({ prop: "width", value: "fit-content" });
      left.after({ prop: "margin-inline", value: "auto" });
    }
  }

  const origin = get("transform-origin");
  const anchored = origin && ORIGIN_TOP_LEFT.test(origin.value.trim());
  const named = [...PHYSICAL].find(([fragment]) => rule.selector.includes(fragment));
  for (const d of rule.nodes.filter((n) => n.type === "decl" && SIDE.test(n.prop))) {
    if (anchored) mark(d, "scaled from transform-origin 0 0 (no logical form)");
    else if (d.important && d.value === "auto")
      mark(d, "resets the physical position the generated markup sets inline");
    else if (named) mark(d, named[1]);
  }
}

export function rtlSafeFrames(css) {
  const root = parse(css);
  root.walkRules(rewriteRule);
  return root.toString();
}

if (process.argv[1] === fileURLToPath(import.meta.url) && process.argv[2]) {
  const file = process.argv[2];
  const before = readFileSync(file, "utf8");
  const after = rtlSafeFrames(before);
  if (after !== before) writeFileSync(file, after);
}
