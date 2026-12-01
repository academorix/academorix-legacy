/**
 * AGENTS.md rule 6 + apps/academorix/docs/src/internal/standards/ui.md: every raw pressable carries an explicit VoiceOver /
 * TalkBack role and label, so screen readers announce what it does even when its child is an
 * icon or a long sentence. A tag that spreads props (`{...rest}`) is skipped: its caller labels it.
 * HeroUI `Button` is not listed — it announces its own `Button.Label`. The compound parts of
 * `PressableFeedback` (`.Highlight`, `.Ripple`, `.Scale`) are visual layers of the pressable
 * around them, not pressables, so they are skipped.
 */
// `=>` is allowed inside the tag so an inline arrow function does not end the match early.
const PRESSABLE =
  /<(Pressable|PressableFeedback|TouchableOpacity|TouchableHighlight)\b(?!\.)((?:=>|[^>])*?)\/?>/g;

/** `line missing` entries (1-based) for pressables in `source` lacking a role or a label. */
export const unlabelledPressableLines = (source) => {
  const out = [];
  for (const m of source.matchAll(PRESSABLE)) {
    const props = m[2];
    if (/\{\.\.\./.test(props)) continue;
    const missing = [
      /\baccessibilityRole=|\brole=/.test(props) ? null : "role",
      /\baccessibilityLabel=|\baria-label=/.test(props) ? null : "label",
    ].filter(Boolean);
    if (missing.length) {
      out.push(`${source.slice(0, m.index).split("\n").length} ${missing.join("+")}`);
    }
  }
  return out;
};

/** `path:line missing` offenders among `files` ({ [relativePath]: source }), sorted. */
export const findUnlabelledPressables = (files) =>
  Object.entries(files)
    .filter(([rel]) => rel.endsWith(".tsx") && !rel.includes(".test."))
    .flatMap(([rel, src]) => unlabelledPressableLines(src).map((l) => `${rel}:${l}`))
    .sort();
