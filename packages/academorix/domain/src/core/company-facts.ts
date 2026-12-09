/**
 * The company behind Academorix: one source for every surface that names it (ACA-2113).
 *
 * The website and Studio read it through `apps/academorix/landing/src/functions/marketing/site.function.ts` (`LEGAL_ENTITY`, the
 * fallback of `siteSettings.legalEntity`); the backend, emails and PDFs import it from
 * `@academorix/domain`. `apps/academorix/docs/src/internal/policies/legal/company-facts.md` describes it for people.
 *
 * Owner decision (28 Nov 2026, ACA-2547; logged on FIG-88): the legal name is the registered one,
 * "Figentra Technologies FZ-LLC" (the trade licence and the certificate of incorporation). It is
 * built from `LEGAL_FORM`, the one switch point, so every surface that names the company changes
 * with a one-line edit. Until the new licence is issued the licence number, the issuing authority
 * and the registered address stay `null`: a surface that would print them leaves the line out
 * (`companyRegistration` answers `null`), never a placeholder. Fill them in here, once, when the
 * new licence is issued.
 */

/** The registered address as the licence states it. */
export interface CompanyAddress {
  /** Street, building and unit, one line. */
  streetAddress: string;
  /** City or emirate of the seat. */
  addressLocality: string;
}

export interface CompanyFacts {
  /** The registered legal name, the same in every language (a proper noun). */
  readonly legalName: string;
  /** The trade licence number; `null` until the licence is issued. */
  readonly licenceNumber: string | null;
  /** The authority that issued the licence; `null` until the licence is issued. */
  readonly authority: string | null;
  /** The registered address; `null` until the licence is issued. */
  readonly address: CompanyAddress | null;
  /** ISO 3166-1 alpha-2 code of the country the company is in. */
  readonly countryCode: "AE";
}

/** The company's name without its legal form (a proper noun, the same in every language). */
export const COMPANY_NAME_STEM = "Figentra Technologies";

/**
 * The legal form on the registered name, the one switch point.
 * LLC conversion pending (ACA-2113); switch when the new licence is issued.
 */
export const LEGAL_FORM = "FZ-LLC";

/** The registered legal name: "Figentra Technologies FZ-LLC". */
export const LEGAL_NAME = `${COMPANY_NAME_STEM} ${LEGAL_FORM}`;

export const COMPANY_FACTS: CompanyFacts = Object.freeze({
  legalName: LEGAL_NAME,
  licenceNumber: null,
  authority: null,
  address: null,
  countryCode: "AE",
});

/**
 * Whether the company is registered for VAT: no (owner, 15 Nov 2026). The price words follow the
 * owner's VAT ruling of 29 Nov 2026 and the CTO's one-rule wording of 2 Dec 2026 (ACA-2812,
 * ACA-3112): "Prices exclude VAT; VAT is added where the law requires it.", and no "No VAT" claim
 * anywhere. While false, nothing on the landing may promise VAT or tax invoices (ACA-2946, CTO
 * 1 Dec 2026; the guard is apps/academorix/landing `scripts/live-claims.test.mjs`). Set it
 * only when the registration is issued.
 */
export const VAT_REGISTERED: boolean = false;

/**
 * The address the legal texts give for legal and privacy requests (Legal Framework v2.2; the legal
 * pages read it here, never as a literal). It stays the legal mailbox: the dedicated privacy@
 * mailbox belongs to the owner and is not activated, and is substituted here only once the owner
 * has activated and tested it.
 */
export const LEGAL_CONTACT_EMAIL = "legal@academorix.com";

/**
 * The registration details after the company's name ("licence 123, issued by …, <address>"), or
 * `null` while none is known: the caller then prints the name alone. Only facts that hold text are
 * used; nothing is guessed.
 */
export function companyRegistration(facts: CompanyFacts = COMPANY_FACTS): string | null {
  const text = (v: string | null | undefined) => (v && v.trim() ? v.trim() : null);
  const licence = text(facts.licenceNumber);
  const authority = text(facts.authority);
  const address = facts.address
    ? [text(facts.address.streetAddress), text(facts.address.addressLocality)]
        .filter(Boolean)
        .join(", ")
    : "";
  const parts = [
    licence ? `licence ${licence}` : null,
    authority ? `issued by ${authority}` : null,
    address || null,
  ].filter((p): p is string => p !== null);
  return parts.length ? parts.join(", ") : null;
}

/** The legal name (`LEGAL_NAME`), followed by its registration details when they are known. */
export function companyLine(facts: CompanyFacts = COMPANY_FACTS): string {
  const registration = companyRegistration(facts);
  return registration ? `${facts.legalName}, ${registration}` : facts.legalName;
}

/**
 * Where academy data lives, in words: the one source of every sentence on the website, the Studio
 * seed and the academy websites that says where data is stored (CTO ruling 28 Nov 2026, ACA-2543).
 *
 * It says what the legal text in force says (v1.0.5, the owner-signed interim EU hosting package of
 * 3 Dec 2026, FIG-88, ACA-3137): academy data is stored in Helsinki, Finland, for now, while the Gulf
 * locations (the UAE, Bahrain and Saudi Arabia) are paused due to current circumstances, and it
 * returns to the Gulf when service there resumes; some AI and video processing runs in the EU or
 * the US, with consent. Until 3 Dec 2026 it was Qatar (Doha), as legal v2.2 says (owner-approved
 * 27 Nov 2026; a successor of v2.2 takes the interim words before any release). Every other region
 * is planned (`DATA_REGION_REGISTRY`, the rollout dates of
 * `apps/academorix/landing/src/constants/marketing/regions/rollout.constant.ts`). Marketing never says anything about where data lives
 * that the legal texts do not, so a page builds its sentence from these words instead of typing a
 * place, and served copy names no region in place of it
 * (`apps/academorix/landing/scripts/__tests__/data-location-copy.test.mjs`).
 *
 * The Arabic and Russian forms are the words the `ar` / `ru` dictionaries build their translations
 * from; the twelve on-demand languages show English until a native reader translates them.
 */
export interface DataLocationWords {
  /** The place as a name: "Finland (Helsinki)". */
  readonly place: string;
  /** The country alone, for what leaves it: "Finland". */
  readonly country: string;
  /** The place inside a sentence: "in Finland (Helsinki)". */
  readonly short: string;
  /** Outside the country: "outside Finland". (Russian: the accusative, for "what leaves" it.) */
  readonly outside: string;
  /** A title or label: "Stored in Finland (Helsinki)". */
  readonly label: string;
  /** The long form, whole sentences: "Academy data is stored in Finland (Helsinki), for now. It returns ..." */
  readonly long: string;
  /** The consented-processing clause, a whole sentence. */
  readonly processing: string;
}

export const DATA_LOCATION: {
  readonly en: DataLocationWords;
  readonly ar: DataLocationWords;
  readonly ru: DataLocationWords;
} = Object.freeze({
  en: Object.freeze({
    place: "Finland (Helsinki)",
    country: "Finland",
    short: "in Finland (Helsinki)",
    outside: "outside Finland",
    label: "Stored in Finland (Helsinki)",
    long: "Academy data is stored in Finland (Helsinki), for now. It returns to the Gulf when service there resumes.",
    processing: "Some AI and video processing runs in the EU or the US, with consent.",
  }),
  ar: Object.freeze({
    place: "فنلندا (هلسنكي)",
    country: "فنلندا",
    short: "في فنلندا (هلسنكي)",
    outside: "خارج فنلندا",
    label: "مخزّنة في فنلندا (هلسنكي)",
    long: "تُخزَّن بيانات الأكاديمية حالياً في فنلندا (هلسنكي)، وتعود إلى الخليج حين تُستأنف الخدمة فيه.",
    processing:
      "وتجري بعض عمليات المعالجة بالذكاء الاصطناعي ومعالجة الفيديو في الاتحاد الأوروبي أو الولايات المتحدة، بعد الموافقة.",
  }),
  ru: Object.freeze({
    place: "Финляндия (Хельсинки)",
    country: "Финляндию",
    short: "в Финляндии (Хельсинки)",
    outside: "за пределами Финляндии",
    label: "Хранятся в Финляндии (Хельсинки)",
    long: "Данные академии пока хранятся в Финляндии (Хельсинки). Они вернутся в страны Залива, когда там возобновится работа сервиса.",
    processing: "Часть обработки ИИ и видео выполняется в ЕС или США при наличии согласия.",
  }),
});
