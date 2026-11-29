import { Text } from "react-native";

import type { FallbackRenderer } from "../react/context";

/**
 * The phone's mark for a fallback text (`I18nProvider renderFallback`): a nested `<Text>` that
 * tells the screen reader its language (`accessibilityLanguage`) and lays it out in its own
 * direction. The translator's plain-text isolate stays in the string, because a nested Text's
 * `writingDirection` is not honoured on every platform.
 */
export const markFallbackNative: FallbackRenderer = (text, { lang, dir }) => (
  <Text accessibilityLanguage={lang} style={{ writingDirection: dir }}>
    {text}
  </Text>
);
