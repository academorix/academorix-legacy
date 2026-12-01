/**
 * The language button's accessible name starts with its visible text, the language's own name
 * (WCAG 2.5.3, ACA-2265): "English: Choose a language". The button is `LanguageSwitch` in
 * src/components/preferences/preferences.tsx (LANGUAGE-SWITCHER-SPEC.md), drawn as the site's quiet field (ACA-2350).
 */
export function languageButtonLabel(current: string | undefined, choose: string): string {
  return current ? `${current}: ${choose}` : choose;
}
