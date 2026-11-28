// Academorix file contract:
// Purpose: turns a notification body (an Assistant draft may carry markdown) into one plain line for a preview.
// Boundary: pure string work; never renders markup, never adds anything that was not in the text.
// Runtime: node --test

/**
 * A body as a one-line preview: heading, quote and list marks dropped, bold / italic / strike /
 * code marks removed (a cut-off "**Title…" too), links reduced to their words, bullets ("•")
 * and line breaks read as " · ". Plain text stays as it is. The full text is still the inbox
 * entry's; this is only what a row shows (ui.md "Assistant answers": the model's text is never
 * shown as markup).
 */
export function plainPreview(text: string): string {
  return text
    .split(/\r?\n/)
    .map((line) =>
      line
        .replace(/^\s{0,3}#{1,6}\s+/, "")
        .replace(/^\s*>\s?/, "")
        .replace(/^\s*(?:[-*+•·▪◦]|\d{1,3}[.)])\s+/, "")
        .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
        .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
        .replace(/(\*\*|__)(.+?)\1/g, "$2")
        .replace(/(^|[\s(])\*(?=\S)([^*\n]*?\S)\*(?=[\s).,;:!?]|$)/g, "$1$2")
        .replace(/~~(.+?)~~/g, "$1")
        .replace(/`([^`]*)`/g, "$1")
        .replace(/\*\*|__|~~|`/g, "")
        .replace(/\s*[•▪◦]\s*/g, " · ")
        .replace(/\s+/g, " ")
        .trim()
        .replace(/^·\s*|\s*·$/g, ""),
    )
    .filter(Boolean)
    .join(" · ");
}
