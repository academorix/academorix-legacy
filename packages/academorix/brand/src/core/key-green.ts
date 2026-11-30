/*
 * Key green (backlog O14b, ACA-1289). The brand has no key-green colour of its own: key green IS the
 * mark token, `--mark` in tokens.css. On light it is the deep volt (`--mark: var(--grass-volt)`,
 * `--grass-volt: var(--volt-700)`); on dark it is volt itself (`--mark: var(--volt)`).
 *
 * Code reads `var(--mark)` (or `--brand-mark` from @academorix/theming). The hex values below exist
 * only for the few places that cannot read a CSS variable: a page's boot splash before its stylesheet
 * arrives, e-mail, OG images, native app config. Each such copy is listed in `KEY_GREEN_COPIES`, and
 * `key-green.test.mjs` fails when a copy, these hex values and the tokens drift apart.
 */

/** Key green per colour mode: the token it is, and its sRGB hex (gamut-clamped, lower case). */
export const KEY_GREEN = {
  light: { token: "--mark", primitive: "--volt-700", hex: "#3a7411" },
  dark: { token: "--mark", primitive: "--volt", hex: "#b5ff56" },
} as const;

export type KeyGreenMode = keyof typeof KEY_GREEN;

/** A hard-coded copy of key green: a repo path and the exact text it must contain. */
export interface KeyGreenCopy {
  readonly path: string;
  readonly mode: KeyGreenMode;
  /** The text the file carries, with `{hex}` where the colour sits (matched case-insensitively). */
  readonly pattern: string;
  readonly why: string;
}

/** Every hard-coded copy of key green in the repo (paths from the repo root). */
export const KEY_GREEN_COPIES: readonly KeyGreenCopy[] = [
  {
    path: "packages/academorix/brand/src/core/splash.ts",
    mode: "light",
    pattern: "--boot-mark:var(--brand-mark,{hex})}",
    why: "boot splash before the stylesheet",
  },
  {
    path: "packages/academorix/brand/src/core/splash.ts",
    mode: "dark",
    pattern:
      "html.dark .boot-splash{background:var(--background,#090b08);color:var(--foreground,#f9fbf5);--boot-mark:var(--brand-mark,{hex})}",
    why: "boot splash before the stylesheet",
  },
  {
    path: "apps/academorix/ops/index.html",
    mode: "light",
    pattern: "--boot-mark:var(--brand-mark,{hex})}",
    why: "operator boot splash",
  },
  {
    path: "apps/academorix/ops/index.html",
    mode: "dark",
    pattern:
      "html.dark .boot-splash{background:var(--background,#090b08);color:var(--foreground,#f9fbf5);--boot-mark:var(--brand-mark,{hex})}",
    why: "operator boot splash",
  },
  {
    path: "apps/academorix/console/index.html",
    mode: "light",
    pattern: "--boot-mark:var(--brand-mark,{hex})}",
    why: "console boot splash",
  },
  {
    path: "apps/academorix/console/index.html",
    mode: "dark",
    pattern:
      "html.dark .boot-splash{background:var(--background,#090b08);color:var(--foreground,#f9fbf5);--boot-mark:var(--brand-mark,{hex})}",
    why: "console boot splash",
  },
  {
    path: "packages/academorix/emails/src/core/tokens.ts",
    mode: "light",
    pattern: 'volt700: "{hex}"',
    why: "e-mail clients read no CSS variables",
  },
  {
    path: "packages/academorix/emails/src/core/tokens.ts",
    mode: "dark",
    pattern: 'volt: "{hex}"',
    why: "e-mail clients read no CSS variables",
  },
  {
    path: "packages/academorix/domain/src/core/avatars/default-avatars.ts",
    mode: "light",
    pattern: '{ token: "--volt-700", hex: "{hex}" }',
    why: "avatar SVGs are drawn with literal fills",
  },
  {
    path: "packages/academorix/domain/src/core/avatars/default-avatars.ts",
    mode: "dark",
    pattern: '{ token: "--volt", hex: "{hex}" }',
    why: "avatar SVGs are drawn with literal fills",
  },
  {
    path: "apps/academorix/landing/src/functions/marketing/og/tokens.function.ts",
    mode: "dark",
    pattern: 'volt: "{hex}"',
    why: "OG images render without the stylesheet",
  },
  {
    path: "apps/academorix/mobile/src/app.json",
    mode: "dark",
    pattern: '"backgroundColor": "{hex}"',
    why: "Android adaptive icon background",
  },
  {
    path: "apps/academorix/mobile/src/app.json",
    mode: "dark",
    pattern: '"color": "{hex}"',
    why: "Android notification accent",
  },
];
