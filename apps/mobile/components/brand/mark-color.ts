import { SEMANTIC_TOKENS_BY_MODE, toHex, toOklch } from "@academorix/theming";
import { useThemeColor } from "heroui-native";
import { useUniwind } from "uniwind";

/**
 * The Academorix mark's own colour for the current mode (grass volt on paper, volt on night): the
 * baseline `mark` token, never the theme's runtime mark variable, which the tenant runtime rewrites
 * with an academy's accent (row 20.4) — the product's mark never takes an academy's brand. Hex,
 * because the token is oklch and react-native-svg on Android can't parse it.
 */
export function useBrandMarkColor(): string {
  const { theme } = useUniwind();
  const foreground = useThemeColor("foreground");
  const token = SEMANTIC_TOKENS_BY_MODE[theme === "dark" ? "dark" : "light"].mark;
  return token ? toHex(toOklch(token)) : foreground;
}
