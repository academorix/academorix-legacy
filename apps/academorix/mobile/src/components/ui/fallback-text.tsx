/**
 * @file fallback-text.tsx
 * @description ACA-3020: draws `text` (the catalogue text of key `k`) through the app's fallback
 * mark, a nested `<Text>` with `accessibilityLanguage` and `writingDirection` when the key shows
 * the approved English a catalogue leaves out (`legal-fallback.keys`), plain otherwise. Driven by
 * the key, so a key the list adds is marked with no change here. For a shared piece whose prop is a
 * string (it also names the piece for a screen reader or a test id): the piece keeps the string
 * for those and draws `<FallbackText k={key} text={text} />` where the words show.
 */

import { useMarkFallback } from "@academorix/i18n/native";

/**
 * The words of one key, marked when they show the fallback language.
 *
 * @param props.k - the catalogue key `text` came from.
 * @param props.text - the translated text (`t(k, values)`).
 * @returns the text, or its mark.
 */
export function FallbackText({ k, text }: { k: string; text: string }) {
  const mark = useMarkFallback();
  return <>{mark(k, text)}</>;
}
