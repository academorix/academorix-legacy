/*
 * The baseline the compute starts from: the semantic tokens of `./semantic` (the one source of
 * truth). Native colour roles: every token, so a tenant theme recolours each of them at runtime.
 */
import { SEMANTIC_TOKENS_BY_MODE } from "./semantic";
import { TOKEN_NAMES, type ColorMode, type TokenName } from "./tokens";

export const BASELINE_DECLARED: Record<
  ColorMode,
  Partial<Record<TokenName, string>>
> = SEMANTIC_TOKENS_BY_MODE;

/** Colour roles the native theme declares as `--color-<role>` (assets/css/native.css). */
export const NATIVE_COLOR_ROLES: readonly TokenName[] = TOKEN_NAMES;
