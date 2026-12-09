/**
 * The region display's words: the `residency` locale namespace (ADR 0084 section 10.1, ACA-3070;
 * ACA-3137 wave h2, the owner's display of 3 Dec 2026, FIG-88).
 *
 * The names and status words of the regions /trust, residency.json and the Ops banner show while a
 * cell runs on interim EU hosting (`residencyDisplay`, `src/core/platform/residency-display.ts`):
 * "European Union (Helsinki, Finland)", Active (temporary); the UAE, Bahrain and Saudi Arabia, "Paused due to
 * current circumstances"; and the banner line "Interim EU hosting (Milan, eu-south-1)". The region names,
 * the status words and `fallback.line` are the owner's SIGNED words (interim EU hosting package, 3 Dec
 * 2026), pinned by `src/core/platform/__tests__/residency-signed-words.test.ts`: change them only with a
 * new signature. In
 * `packages/academorix/domain/assets/lang/<locale>/residency.json`, nested by path. English and
 * Arabic are written; every other language falls back to English until it is translated. A new
 * namespace: its words never lived in the flat catalogues, so there is no `movedFrom`. No legal or
 * consent sentence lives here (a place, a status, a label), so `legal` is empty.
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

/** The `residency` namespace: the interim region display's words; the landing, Ops and the docs read it. */
export const residencyLocale = defineLocaleNamespace({
  id: "residency",
  surfaces: ["web", "ops", "docs"],
  visibility: "module",
  legal: [],
  movedFrom: null,
});
