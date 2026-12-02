/**
 * The platform's common words: the public `common` locale namespace (ADR 0084 sections 10.1 and
 * 10.3, ADR 0085 section 5.3, ACA-3070; approved by the CTO on 2 Dec 2026).
 *
 * Words every surface shows the same way, in `packages/figentra/i18n/assets/lang/<locale>/common.json`,
 * nested by path. It starts with `common.translationPendingReview`, the line under a legal text shown
 * in English (`src/core/pending-review.ts`). `public`: every surface's loader carries it and any module
 * may read its keys. New keys need this package's review, and a product's own words never go here
 * (ADR 0085 section 5.3, the public namespace register).
 *
 * Code still reads the words by their old dotted keys (`common.<path>`): the console's catalogue loader,
 * the i18n check and this package's catalogues (`src/core/definitions/public.ts`, which the phone reads)
 * put each back under `movedFrom`. The other `common.*` keys stay in the flat catalogue until their
 * owners move them.
 *
 * `@academorix/api` (where the console's declarations take `defineLocaleNamespace` from) sits above
 * this package, so the declaration names its own identity helper: gen reads the literal, never runs it.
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

/** The `common` namespace: shared words, public; the console, the desktop app and the phone read it. */
export const commonLocale = defineLocaleNamespace({
  id: "common",
  surfaces: ["console", "desktop", "mobile"],
  visibility: "public",
  legal: [],
  movedFrom: "common",
});
