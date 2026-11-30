/**
 * apps/academorix/docs/src/internal/standards/ui.md §4 "Tokens only": a hex colour literal in a screen or component (.tsx)
 * is a finding, except where the colour is content rather than chrome. Mirrors the console's
 * `check-platform` hex rule.
 */
export const HEX_ALLOWED = [
  // why: the Studio canvas draws pitch, kit and paint colours as content
  "src/components/studio/",
  // why: PlayerCard designs are artwork (sheen, special editions), not theme chrome
  "src/components/player-card/",
  // why: academy brand marks paint the academy's own colour and pick contrast ink from it
  "src/components/brand/",
  // why: third-party sign-in marks keep the provider's own colours
  "src/components/auth/social-buttons.tsx",
  // why: QR codes stay black on white in both themes so every scanner reads them
  "src/app/safety/code.tsx",
  "src/app/security/two-factor.tsx",
  "src/app/staff/(desk)/payment.tsx",
  // why: a white glyph on a black scrim over a camera feed / photo swatch, theme-independent
  "src/components/safety/qr-scanner.tsx",
  "src/components/appearance/appearance-editor.tsx",
];

const HEX = /(?<![\w&])#[0-9a-fA-F]{6}\b|(?<![\w&])#[0-9a-fA-F]{3}\b(?![\w-])/;

/** True when `source` has a hex colour literal outside comments. */
export const hasHex = (source) => HEX.test(source.replace(/\/\/.*$|\/\*[\s\S]*?\*\//gm, ""));

/** Offending paths among `files` ({ [relativePath]: source }), sorted. */
export const findHexOffenders = (files) =>
  Object.entries(files)
    .filter(([rel]) => rel.endsWith(".tsx") && !rel.includes(".test."))
    .filter(([rel]) => !HEX_ALLOWED.some((a) => rel.startsWith(a)))
    .filter(([, src]) => hasHex(src))
    .map(([rel]) => rel)
    .sort();
