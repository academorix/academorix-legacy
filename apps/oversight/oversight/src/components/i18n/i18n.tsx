import {
  defineLocales,
  type Formatters,
  type LocaleDefinition,
  type LocaleSet,
  type MessageValues,
} from "@academorix/i18n";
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

import { COVERAGE, hasCatalogue, loadCatalogue } from "../../functions/catalogues.function";
import {
  APP_LOCALES,
  ariaTag,
  catalogOf,
  isPickerLocale,
  LOCALE_INFO,
  lowerInSentence,
  offeredLocales,
  pickText,
  QA_INFO,
  QA_LOCALES,
  type AppLocale,
  type PickerLocale,
} from "../../functions/locales.function";

/*
 * Oversight i18n: the product's own module catalogue (`oversight.*`) from the shared catalogue
 * package, the shared provider and formatters, in the fifteen languages of the landing page and the
 * console (registry: `locales.ts`). English ships in the entry chunk; every other language loads on
 * demand from its own file (`catalogues.ts`) and is laid over English, so a language may hold only
 * part of the catalogue and the rest shows English. A language is offered once its catalogue
 * covers 90% of English (English and Arabic always); `VITE_OVERSIGHT_ALL_LOCALES=1` offers all
 * fifteen and the two QA pseudo-locales for testing.
 *
 * The authority's profile decides which languages are offered, the time zone and the words of
 * its law: `useT()` fills every message with the profile's terms, so a screen writes
 * "{Licences} expiring" and never the word itself (`termValues` below lists what it may use).
 */

export type AppKey = keyof typeof en;
export type { AppLocale, PickerLocale } from "../../functions/locales.function";

const LOCALE_KEY = "academorix.oversight.locale";

/**
 * The QA flag that offers every language and the QA pseudo-locales: `VITE_OVERSIGHT_ALL_LOCALES=1`
 * when the app is built or served, or, on a dev server only, `academorix.oversight.allLocales=1` in
 * the browser's storage (so a test can turn it on without restarting). A production build has
 * neither.
 */
function allLocales(): boolean {
  if (import.meta.env.VITE_OVERSIGHT_ALL_LOCALES === "1") return true;
  if (!import.meta.env.DEV) return false;
  try {
    return window.localStorage.getItem("academorix.oversight.allLocales") === "1";
  } catch {
    return false;
  }
}

const DEFINITIONS = Object.fromEntries([
  ...APP_LOCALES.map((code) => {
    const l = LOCALE_INFO[code];
    return [
      code,
      {
        label: l.label,
        nativeLabel: l.nativeLabel,
        dir: l.dir,
        beta: l.beta,
      } satisfies LocaleDefinition,
    ] as const;
  }),
  ...QA_LOCALES.map(
    (code) =>
      [
        code,
        {
          label: QA_INFO[code].label,
          nativeLabel: QA_INFO[code].nativeLabel,
          catalog: QA_INFO[code].catalog,
          pseudo: code === "en-XA" ? "accent" : "bidi",
          qa: true,
        } satisfies LocaleDefinition,
      ] as const,
  ),
]) as Record<PickerLocale, LocaleDefinition>;

export const OVERSIGHT_LOCALES: LocaleSet<PickerLocale> = defineLocales(DEFINITIONS, {
  defaultLocale: "en",
});

function saved(): PickerLocale {
  try {
    const value = window.localStorage.getItem(LOCALE_KEY);
    return isPickerLocale(value) ? value : "en";
  } catch {
    return "en";
  }
}

/**
 * What the words and names need of a jurisdiction profile: the terms, the languages, the time zone
 * and the region. A signed-in session has the whole profile; before sign-in the app has only the
 * host's presentation-safe context (languages), and the public register and portal only the public
 * part of the profile their own context carries. Every other field is optional for that reason.
 */
export type ProfileFacts = Pick<
  JurisdictionProfile,
  "country" | "terms" | "languages" | "calendars" | "timeZone"
> &
  Partial<JurisdictionProfile>;

const ProfileContext = createContext<ProfileFacts | null>(null);
/** The host's languages from the public sign-in context (before any profile is known). */
const HostLanguagesContext = createContext<readonly string[] | null>(null);

/** The public register and portal hand the host the public part of their authority's profile. */
const PublishProfileContext = createContext<(profile: ProfileFacts | null) => void>(() => {});

/**
 * Publishes the public profile of the page to the host (terms, region, time zone) for as long as
 * the page is mounted, while no session holds the whole one.
 */
export function usePublishProfile(profile: ProfileFacts | null | undefined): void {
  const publish = useContext(PublishProfileContext);
  useEffect(() => {
    if (!profile) return undefined;
    publish(profile);
    return () => publish(null);
  }, [profile, publish]);
}

/** The languages of a profile that the picker offers (all fifteen with the dev flag). */
function offeredFor(
  profile: ProfileFacts | null,
  languages: readonly string[] | null = null,
): readonly PickerLocale[] {
  return offeredLocales({
    profileLanguages: profile?.languages ?? languages,
    coverage: COVERAGE,
    all: allLocales(),
  });
}

export function OversightI18n({
  profile: sessionProfile,
  languages = null,
  children,
}: {
  /** The signed-in session's whole profile, or `null` before sign-in. */
  profile: JurisdictionProfile | null;
  /** The host's languages from the public sign-in context, for the page before any session. */
  languages?: readonly string[] | null;
  children: ReactNode;
}) {
  const [published, publish] = useState<ProfileFacts | null>(null);
  const profile: ProfileFacts | null = sessionProfile ?? published;
  const [chosen, setChosen] = useState<PickerLocale>(saved);
  // A catalogue per language that has finished loading (`null`: no file, or it failed: English shows).
  const [catalogs, setCatalogs] = useState<Record<string, Record<string, string> | null>>({
    en,
  });

  // A language the authority does not offer is not used: fall back to its first one we have.
  const offered = useMemo(() => offeredFor(profile, languages), [profile, languages]);
  const locale: PickerLocale = offered.includes(chosen) ? chosen : (offered[0] ?? "en");
  const catalog = catalogOf(locale);

  useEffect(() => {
    if (catalog in catalogs || !hasCatalogue(catalog)) return;
    let live = true;
    void loadCatalogue(catalog).then((c) => {
      if (live) setCatalogs((prev) => ({ ...prev, [catalog]: c }));
    });
    return () => {
      live = false;
    };
  }, [catalog, catalogs]);

  const setLocale = useCallback((l: PickerLocale) => {
    setChosen(l);
    try {
      window.localStorage.setItem(LOCALE_KEY, l);
    } catch {
      /* storage blocked: the choice lasts for this tab */
    }
  }, []);

  // The page switches language (and direction) once the words are in; until then English shows.
  const ready = catalog === "en" || !hasCatalogue(catalog) || catalog in catalogs;
  const providerCatalogs = useMemo(
    () => ({
      en,
      ...(catalog !== "en" && catalogs[catalog] ? { [catalog]: catalogs[catalog]! } : {}),
    }),
    [catalog, catalogs],
  );

  return (
    <PublishProfileContext.Provider value={publish}>
      <HostLanguagesContext.Provider value={languages}>
        <ProfileContext.Provider value={profile}>
          <I18nProvider
            syncDocument
            gregorianOnly
            catalogs={providerCatalogs}
            locale={ready ? locale : "en"}
            locales={OVERSIGHT_LOCALES}
            // Latin digits in every language; the profile's region only when it gives one.
            region={profile?.country ?? null}
            timeZone={profile?.timeZone ?? null}
            onLocaleChange={setLocale}
          >
            {/* React Aria's own words (Dismiss, the drop zone) follow the language; digits stay Latin. */}
            <AriaLocale locale={ariaTag(ready ? locale : "en", profile?.country)}>
              {children}
            </AriaLocale>
          </I18nProvider>
        </ProfileContext.Provider>
      </HostLanguagesContext.Provider>
    </PublishProfileContext.Provider>
  );
}

/**
 * The jurisdiction profile the words and names read: the whole one once signed in, the public part
 * on the register and the portal, `null` on the sign-in page (which needs none: its context carries
 * the languages, the brand and the methods).
 */
export function useProfile(): ProfileFacts | null {
  return useContext(ProfileContext);
}

/**
 * The languages this authority offers whose catalogue is complete enough (English and Arabic
 * always; all fifteen and the QA pseudo-locales with `VITE_OVERSIGHT_ALL_LOCALES=1`).
 */
export function useOfferedLocales(): readonly PickerLocale[] {
  const profile = useProfile();
  const hostLanguages = useContext(HostLanguagesContext);
  return useMemo(() => offeredFor(profile, hostLanguages), [profile, hostLanguages]);
}

const lower = lowerInSentence;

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
  profile: ProfileFacts | null,
  locale: PickerLocale,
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
  const text = (t: LocalizedText) => pickText(t, locale);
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

  const leaf = profile?.levels?.[profile.levels.length - 1];
  const area = leaf ? text(leaf.label) : word("oversight.term.area.one", "area");
  const areas = leaf ? text(leaf.labelPlural) : word("oversight.term.area.many", "areas");
  out.area = lower(area, locale);
  out.areas = lower(areas, locale);
  out.Area = area;
  out.Areas = areas;
  const unit = profile?.organisation
    ? text(profile.organisation.unitLabel)
    : word("oversight.term.unit.one", "office");
  const units = profile?.organisation
    ? text(profile.organisation.unitLabelPlural)
    : word("oversight.term.unit.many", "offices");
  out.unit = lower(unit, locale);
  out.units = lower(units, locale);
  out.Unit = unit;
  out.Units = units;
  return out;
}

export interface OversightI18nValue {
  /** The language the words are read in (a QA pseudo-locale reads English). */
  locale: AppLocale;
  /** What is picked: a language or a QA pseudo-locale. */
  picked: PickerLocale;
  dir: "ltr" | "rtl";
  setLocale: (locale: PickerLocale) => void;
  /** A message of the catalogue, with the authority's terms filled in. */
  t: (key: AppKey, values?: MessageValues) => string;
  /** For keys built at runtime (`oversight.role.${role}`): the message, or the fallback. */
  td: (key: string, fallback: string, values?: MessageValues) => string;
  /** A name the authority keeps in its languages, in the active one (Urdu and Persian read the Arabic one; else English). */
  text: (value: LocalizedText) => string;
  /** A catalogue word put inside a sentence: lower case where the language has case. */
  inSentence: (word: string) => string;
  format: Formatters;
  /** The band word of the authority's set ("Meets standards" or "Compliant"). */
  band: (band: string) => string;
}

export function useI18n(): OversightI18nValue {
  const base = useBaseI18n<PickerLocale, AppKey>();
  const profile = useProfile();
  return useMemo(() => {
    const picked = base.locale;
    const locale = catalogOf(picked);
    const terms = {
      ...termValues(profile, picked, (key, fallback) => base.t.dynamic(key, fallback)),
      // "per 1,000" is written with the authority's own digit grouping, like every other number.
      thousand: base.format.number(1000),
    };
    return {
      locale,
      picked,
      dir: base.dir,
      setLocale: base.setLocale,
      t: (key, values) => base.t(key, { ...terms, ...values }),
      td: (key, fallback, values) => base.t.dynamic(key, fallback, { ...terms, ...values }),
      text: (value) => pickText(value, picked),
      inSentence: (word) => lower(word, picked),
      format: base.format,
      band: (band) =>
        base.t.dynamic(`oversight.band.${profile?.terms.bands ?? "standards"}.${band}`, band),
    };
  }, [base, profile]);
}

export function useT(): OversightI18nValue["t"] {
  return useI18n().t;
}
