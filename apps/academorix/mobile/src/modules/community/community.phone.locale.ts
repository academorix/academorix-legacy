/**
 * The phone's community words: the `community.phone` locale namespace (ADR 0084 sections 2 and 10.1,
 * ACA-3070; ACA-3280 first).
 *
 * Starts with the photo-consent words of Stories and the composer (ACA-3280): the "child without a
 * photo yes" report reason, its thank-you line, the photo-consent note and the "can't be in photos"
 * warning for an athlete marked as in the picture. They live in
 * `apps/academorix/mobile/assets/lang/<locale>/community.phone.json`, nested by path. The other
 * `mobile.community.*` keys stay in the flat catalogue until the phone wave moves them here.
 *
 * Code reads each word by its dotted key under `movedFrom` (`mobile.community.<path>`): the phone's
 * catalogues (`src/functions/module-words.function.ts`) and the i18n check put the file back under it.
 *
 * The phone does not depend on `@academorix/api`'s declaration helpers, so the declaration names its
 * own identity helper: gen reads the literal, never runs it.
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

/** The `community.phone` namespace: the phone's community words, loaded by the phone only. */
export const communityPhoneLocale = defineLocaleNamespace({
  id: "community.phone",
  surfaces: ["mobile"],
  visibility: "module",
  legal: [],
  movedFrom: "mobile.community",
});
