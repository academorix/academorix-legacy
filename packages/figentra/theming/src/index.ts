/*
 * @academorix/theming — the pure core. Renderers: `./web`, `./native`, `./email`.
 * Definitions (vetted fonts, presets) are passed in by the app; this package names no academy,
 * typeface or product.
 */
export * from "./core/color";
export * from "./core/tokens";
export * from "./core/findings";
export * from "./core/input";
export * from "./core/contrast";
export {
  accentFamily,
  BAND_MAX_L,
  bandFor,
  darkVariant,
  deriveAccent,
  foregroundFor,
  inkFor,
  keylineFor,
  LIGHT_ACCENT,
  linkFor,
  DARK_MIN_L,
} from "./core/derive";
export * from "./core/compute";
export * from "./core/accent-gate";
export * from "./core/logo";
export * from "./core/palette";
export { NATIVE_COLOR_ROLES } from "./core/baseline";
export * from "./core/semantic";
export * from "./core/status";
export * from "./core/programmes";
export * from "./fonts";
export * from "./presets";
