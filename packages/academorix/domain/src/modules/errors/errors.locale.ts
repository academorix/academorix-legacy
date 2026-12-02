/**
 * The error contract's words: the public `errors` locale namespace (ADR 0084 sections 10.1 and 10.3,
 * ADR 0085 sections 5.3 and 5.5 rule 4, ACA-3070; approved by the CTO on 2 Dec 2026).
 *
 * The client text of the stable error codes (`ERROR_CODES`, `src/core/errors/error-codes.error.ts`), in
 * `packages/academorix/domain/assets/lang/<locale>/errors.json`, one entry per code. It starts with the
 * six codes promo2-wb added: the four pickup-code refusals (`safety_pickup_*`) and the two consent
 * refusals for an athlete whose age can't be read (`safety_consent_age_unreadable`,
 * `wearables_consent_age_unreadable`). The other `error.code.*` keys stay in the flat catalogue until
 * their move. `public`: every surface's loader carries it, so the console and the phone read one source.
 * New keys need this module's review (a code joins `ERROR_CODES` first), and a product's own words never
 * go here (ADR 0085 section 5.3, the public namespace register).
 *
 * Code still reads a message by its old dotted key (`error.code.<code>`): the console's catalogue
 * loader, the i18n check and `@academorix/i18n`'s catalogues (`src/core/definitions/public.ts` there,
 * which the phone reads) put each back under `movedFrom`. The two consent refusals refuse a request and
 * nothing is agreed to (legal-detector.json cleared them as error messages), so `legal` is empty.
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

/** The `errors` namespace: error-code messages, public; the console, the desktop app and the phone read it. */
export const errorsLocale = defineLocaleNamespace({
  id: "errors",
  surfaces: ["console", "desktop", "mobile"],
  visibility: "public",
  legal: [],
  movedFrom: "error.code",
});
