/**
 * The Media day readiness words: the `mediaday.readiness` locale namespace (ADR 0084 sections 2 and 10.1,
 * ACA-3070; ACA-867 slice 2, ported by ACA-3952).
 *
 * One word per readiness of a set member (`MEDIADAY_READINESS_DISPLAY` in
 * `src/core/coaching/mediaday-set.ts`: Ready, Waiting for the family, No reference photo, Declined, Below
 * the minimum age, Left out), in `packages/academorix/domain/assets/lang/<locale>/mediaday.readiness.json`
 * (en, ar and ten more). They were written for the flat catalogue on 2 Dec and land here because the flat
 * catalogue is frozen. Code still reads a word by its dotted key (`mediaday.readiness.<word>`, the
 * display map's `labelKey`); the catalogue loaders and the i18n check put each back under `movedFrom`.
 * Other languages fall back to English. Media day stays behind the `mediaday` module flag (off).
 *
 * `@academorix/api` (where the console's declarations take `defineLocaleNamespace` from) imports this
 * package, so the declaration names its own identity helper: gen reads the literal, never runs it.
 */

/** The shape gen reads (`LocaleNamespaceContribution` in `@academorix/api`). */
interface LocaleNamespaceDeclaration {
  readonly id: string;
  readonly surfaces: readonly string[];
  readonly visibility: "module" | "public";
  readonly legal: readonly { readonly key: string; readonly rule: string }[];
  readonly movedFrom?: string | null;
}

/** Identity: `academorix gen contributions` reads the literal object it is called with. */
const defineLocaleNamespace = (d: LocaleNamespaceDeclaration): LocaleNamespaceDeclaration => d;

/** The `mediaday.readiness` namespace: set member readiness words; the console, desktop and phone read it. */
export const mediadayReadinessLocale = defineLocaleNamespace({
  id: "mediaday.readiness",
  surfaces: ["console", "desktop", "mobile"],
  visibility: "module",
  legal: [],
  movedFrom: "mediaday.readiness",
});
