import { isValidElement, type ReactNode } from "react";
import { Text } from "react-native";

import type { FallbackRenderer } from "../react/context";

/**
 * The phone's mark for a fallback text (`I18nProvider renderFallback`): a nested `<Text>` that
 * tells the screen reader its language (`accessibilityLanguage`) and lays it out in its own
 * direction (`writingDirection`). The text inside is the translator's plain string, with no bidi
 * control character (CTO, ACA-3020): attributes, comparisons and copy-paste see the words as they
 * are. Used inside a parent `<Text>` it inherits that text's font and colour.
 */
export const markFallbackNative: FallbackRenderer = (text, { lang, dir }) => (
  <Text accessibilityLanguage={lang} style={{ writingDirection: dir }}>
    {text}
  </Text>
);

/**
 * Whether a node is a fallback text marked by `markFallbackNative` (what `useTn` / `<T>` return for
 * a key shown in the approved English). A component that treats a plain string body as its
 * description (an alert, a callout) treats this mark the same way, so the marked text keeps the
 * description's place and style.
 */
export function isFallbackMark(node: ReactNode): boolean {
  return (
    isValidElement<{ accessibilityLanguage?: unknown }>(node) &&
    node.type === Text &&
    typeof node.props.accessibilityLanguage === "string"
  );
}

/**
 * The plain text of a string or of a `markFallbackNative` mark, for an accessible name built from a
 * text the screen also draws marked; null for any other node.
 */
export function plainTextOf(node: ReactNode): string | null {
  if (typeof node === "string") return node;
  if (!isFallbackMark(node) || !isValidElement<{ children?: unknown }>(node)) return null;
  return typeof node.props.children === "string" ? node.props.children : null;
}
