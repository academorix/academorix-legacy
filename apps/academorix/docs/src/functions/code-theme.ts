/**
 * The Help Centre's code colours as one Shiki theme written from tokens (Help Centre style v2, "Code
 * in articles" and "Code on developer pages"; apps/academorix/docs/src/internal/standards/ui.md "Code panel"). Every colour is a
 * CSS variable the help stylesheet sets per place, so the same highlighted HTML reads as the light
 * well in an article and as the Night panel on a developer page, in both themes, with no colour
 * written here: the command or keyword (`--help-code-kw`, volt bold on the Night panel), strings
 * (`--help-code-string`, a soft lime there), comments (`--help-code-comment`, muted italic) and the
 * rest (`--help-code-text`). Shiki keeps a `var(…)` colour as it is (its CSS-variables theme does
 * the same). Plain TypeScript, so source.config.ts can load it as it is.
 */
export const HELP_CODE_THEME = {
  name: "help-code",
  colors: {
    "editor.background": "var(--help-code-bg)",
    "editor.foreground": "var(--help-code-text)",
  },
  tokenColors: [
    { settings: { foreground: "var(--help-code-text)" } },
    {
      scope: [
        "keyword",
        "storage",
        "entity.name.function",
        "support.function",
        "entity.name.command",
        "support.function.builtin.shell",
        "keyword.operator.new",
      ],
      settings: { foreground: "var(--help-code-kw)", fontStyle: "bold" },
    },
    {
      scope: ["string", "string.quoted", "punctuation.definition.string"],
      settings: { foreground: "var(--help-code-string)" },
    },
    {
      scope: ["comment", "punctuation.definition.comment"],
      settings: { foreground: "var(--help-code-comment)", fontStyle: "italic" },
    },
    {
      scope: ["support.type.property-name", "meta.object-literal.key", "variable.parameter"],
      settings: { foreground: "var(--help-code-text)" },
    },
  ],
};
