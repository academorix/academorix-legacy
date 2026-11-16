import { defineLocales, type Formatters, type MessageValues } from "@academorix/i18n";
import en from "@academorix/i18n/locales/en/oversight.json";
import { I18nProvider, useI18n as useBaseI18n } from "@academorix/i18n/react";
import { I18nProvider as AriaLocale } from "@heroui/react";
import type { JurisdictionProfile, LocalizedText } from "@academorix/oversight-api";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

/*
 * Oversight i18n: the product's own module catalogue (`oversight.*`, English and Arabic) from the
 * shared catalogue package, the shared provider and formatters. English ships in the entry chunk;
 * Arabic loads on demand. Russian is a known gap of the beta (AGENTS.md).
 *
 * The authority's profile decides which languages are offered, the time zone and the words of
 * its law: `useT()` fills every message with the profile's terms, so a screen writes
 * "{Licences} expiring" and never the word itself (`termValues` below lists what it may use).
 */

export type AppKey = keyof typeof en;
export type AppLocale = "en" | "ar";

const LOCALE_KEY = "academorix.oversight.locale";

export const OVERSIGHT_LOCALES = defineLocales(
  {
    en: { label: "English", nativeLabel: "English" },
    ar: { label: "Arabic", nativeLabel: "العربية" },
  },
  { defaultLocale: "en" },
);

const LOADERS: Partial<Record<AppLocale, () => Promise<Record<string, string>>>> = {
  ar: () => import("@academorix/i18n/locales/ar/oversight.json").then((m) => m.default),
};

function saved(): AppLocale {
  try {
    return window.localStorage.getItem(LOCALE_KEY) === "ar" ? "ar" : "en";
  } catch {
    return "en";
  }
}

const ProfileContext = createContext<JurisdictionProfile | null>(null);

export function OversightI18n({
  profile,
  children,
}: {
  /** The host authority's profile, or `null` before it is known. */
  profile: JurisdictionProfile | null;
  children: ReactNode;
}) {
  const [chosen, setChosen] = useState<AppLocale>(saved);
  const [catalogs, setCatalogs] = useState<Record<string, Record<string, string>>>({ en });

  // A language the authority does not work in is not offered: fall back to its first one we have.
  const offered = useMemo(
    () => OVERSIGHT_LOCALES.codes.filter((c) => !profile || profile.languages.includes(c)),
    [profile],
  );
  const locale: AppLocale = offered.includes(chosen) ? chosen : (offered[0] ?? "en");

  useEffect(() => {
    const load = LOADERS[locale];
    if (!load || catalogs[locale]) return;
    void load().then((c) => setCatalogs((prev) => ({ ...prev, [locale]: c })));
  }, [locale, catalogs]);

  const setLocale = useCallback((l: AppLocale) => {
    setChosen(l);
    try {
      window.localStorage.setItem(LOCALE_KEY, l);
    } catch {
      /* storage blocked: the choice lasts for this tab */
    }
  }, []);

  return (
    <ProfileContext.Provider value={profile}>
      <I18nProvider
        syncDocument
        catalogs={catalogs}
        locale={catalogs[locale] ? locale : "en"}
        locales={OVERSIGHT_LOCALES}
        region={profile ? `${locale}-${profile.country}` : null}
        timeZone={profile?.timeZone ?? null}
        onLocaleChange={setLocale}
      >
        {/* React Aria's own words (Dismiss, the drop zone) follow the language; digits stay Latin. */}
        <AriaLocale
          locale={`${locale}-${profile?.country ?? (locale === "ar" ? "AE" : "US")}-u-nu-latn`}
        >
          {children}
        </AriaLocale>
      </I18nProvider>
    </ProfileContext.Provider>
  );
}

/** The host authority's jurisdiction profile (`null` only before the first answer). */
export function useProfile(): JurisdictionProfile | null {
  return useContext(ProfileContext);
}

/** The languages this authority offers, of the ones the app has a catalogue for. */
export function useOfferedLocales(): readonly AppLocale[] {
  const profile = useProfile();
  return OVERSIGHT_LOCALES.codes.filter((c) => !profile || profile.languages.includes(c));
}

const lower = (text: string, locale: string) => (locale === "en" ? text.toLowerCase() : text);

/**
 * The words a message may use besides its own values. Each term has the forms `{licence}`,
 * `{licences}`, `{Licence}`, `{Licences}`, `{theLicence}`, `{theLicences}`; the licence term also
 * has `{licensed}`, `{Licensed}` and `{licensing}` (the field, as in a job title); the inspection
 * term also has `{inspector}`, `{inspectors}`, `{Inspector}` and `{Inspectors}` (who carries it out). `{area}` / `{areas}` are the profile's smallest geographic
 * level, `{unit}` / `{units}` its word for an office, `{minCount}` its floor for small numbers,
 * `{rateBase}` the base a rate about children needs, `{thousand}` the number 1,000 in the
 * authority's grouping.
 */
function termValues(
  profile: JurisdictionProfile | null,
  locale: AppLocale,
  word: (key: string, fallback: string) => string,
): MessageValues {
  const terms = profile?.terms ?? {
    licence: "licence",
    inspection: "inspection",
    case: "case",
    warning: "warning",
    bands: "standards",
  };
  const out: Record<string, string | number> = {
    minCount: profile?.minCount ?? 6,
    rateBase: profile?.rateBase ?? 20,
  };
  const text = (t: LocalizedText) => t[locale] ?? t.en;
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

  for (const name of ["licence", "inspection", "case", "warning"] as const) {
    const base = `oversight.term.${name}.${terms[name]}`;
    const custom = profile?.termOverrides?.[name];
    const one = custom ? text(custom.one) : word(`${base}.one`, name);
    const many = custom ? text(custom.many) : word(`${base}.many`, `${name}s`);
    out[name] = one;
    out[`${name}s`] = many;
    out[cap(name)] = custom ? cap(one) : word(`${base}.cap`, cap(one));
    out[`${cap(name)}s`] = custom ? cap(many) : word(`${base}.capMany`, cap(many));
    out[`the${cap(name)}`] = custom ? one : word(`${base}.the`, `the ${one}`);
    out[`the${cap(name)}s`] = custom ? many : word(`${base}.theMany`, `the ${many}`);
  }
  // The person who carries out an inspection takes the word of the authority's term for it.
  const visit = `oversight.term.inspection.${terms.inspection}`;
  out.inspector = word(`${visit}.person`, "inspector");
  out.inspectors = word(`${visit}.people`, "inspectors");
  out.Inspector = word(`${visit}.personCap`, "Inspector");
  out.Inspectors = word(`${visit}.peopleCap`, "Inspectors");
  out.licensed = word(`oversight.term.licence.${terms.licence}.done`, "licensed");
  out.Licensed = word(`oversight.term.licence.${terms.licence}.doneCap`, "Licensed");
  out.licensing = word(`oversight.term.licence.${terms.licence}.field`, "licensing");

  const leaf = profile?.levels[profile.levels.length - 1];
  const area = leaf ? text(leaf.label) : word("oversight.term.area.one", "area");
  const areas = leaf ? text(leaf.labelPlural) : word("oversight.term.area.many", "areas");
  out.area = lower(area, locale);
  out.areas = lower(areas, locale);
  out.Area = area;
  out.Areas = areas;
  const unit = profile
    ? text(profile.organisation.unitLabel)
    : word("oversight.term.unit.one", "office");
  const units = profile
    ? text(profile.organisation.unitLabelPlural)
    : word("oversight.term.unit.many", "offices");
  out.unit = lower(unit, locale);
  out.units = lower(units, locale);
  out.Unit = unit;
  out.Units = units;
  return out;
}

export interface OversightI18nValue {
  locale: AppLocale;
  dir: "ltr" | "rtl";
  setLocale: (locale: AppLocale) => void;
  /** A message of the catalogue, with the authority's terms filled in. */
  t: (key: AppKey, values?: MessageValues) => string;
  /** For keys built at runtime (`oversight.role.${role}`): the message, or the fallback. */
  td: (key: string, fallback: string, values?: MessageValues) => string;
  /** A name the authority keeps in both languages, in the active one. */
  text: (value: LocalizedText) => string;
  /** A catalogue word put inside a sentence: lower case where the language has case. */
  inSentence: (word: string) => string;
  format: Formatters;
  /** The band word of the authority's set ("Meets standards" or "Compliant"). */
  band: (band: string) => string;
}

export function useI18n(): OversightI18nValue {
  const base = useBaseI18n<AppLocale, AppKey>();
  const profile = useProfile();
  return useMemo(() => {
    const locale = base.locale;
    const terms = {
      ...termValues(profile, locale, (key, fallback) => base.t.dynamic(key, fallback)),
      // "per 1,000" is written with the authority's own digit grouping, like every other number.
      thousand: base.format.number(1000),
    };
    return {
      locale,
      dir: base.dir,
      setLocale: base.setLocale,
      t: (key, values) => base.t(key, { ...terms, ...values }),
      td: (key, fallback, values) => base.t.dynamic(key, fallback, { ...terms, ...values }),
      text: (value) => value[locale] ?? value.en,
      inSentence: (word) => lower(word, locale),
      format: base.format,
      band: (band) =>
        base.t.dynamic(`oversight.band.${profile?.terms.bands ?? "standards"}.${band}`, band),
    };
  }, [base, profile]);
}

export function useT(): OversightI18nValue["t"] {
  return useI18n().t;
}
