/**
 * The Oversight words: the `oversight` locale namespace (ADR 0084 sections 10.1 and 10.4, ADR 0085
 * section 5.3; declared by the CTO's ruling of 3 Dec 2026, ACA-3950).
 *
 * The words of the Oversight product (the authority's web console and the officials' phone), in
 * `packages/figentra/i18n/assets/lang/<locale>/oversight.json`: one flat file per language whose keys
 * already carry their `oversight.` prefix, so nothing is moved back under another key. `module`: only
 * the Oversight surfaces read it (both import the files through `@academorix/i18n/locales/<locale>/
 * oversight.json`); the Academorix console, desktop app and phone never load it. English and Arabic
 * are complete; Russian holds the words its authority reads, and `scripts/oversight-catalogs.mjs`
 * keeps the coverage manifest. Every later Oversight word goes here, never into the flat catalogue.
 *
 * `@academorix/api` (where the console's declarations take `defineLocaleNamespace` from) sits above
 * this package, so the declaration names its own identity helper, as `../common/common.locale.ts`
 * does: gen reads the literal, never runs it.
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

/** The `oversight` namespace: the Oversight product's words; its web console and phone read it. */
export const oversightLocale = defineLocaleNamespace({
  id: "oversight",
  surfaces: ["oversight"],
  visibility: "module",
  legal: [],
  movedFrom: null,
});
