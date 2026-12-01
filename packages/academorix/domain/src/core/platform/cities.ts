import { CITY_NAME_LOCALES, cityNameIn } from "./cities-names";
import type { SiteLocale } from "../site/site";
import type { SignupCountry } from "./signup";

/*
 * Built-in country → city list (backlog M5, owner decision 2026-11-11: no geo service; a list in
 * the code). Covers the sign-up countries. The academy's City field is a searchable list of its
 * country's cities with an "Other" choice that keeps free text, so a town missing here is never a
 * dead end. Stored values stay the plain English city name (what the field held before), so
 * nothing already saved changes; the list only offers names, in the person's language.
 *
 * Add a city by adding a row; keep `id` stable once shipped (it is what a picker selects).
 *
 * Names exist in all fifteen site languages (`names`): en, ar and ru on the row, the other twelve
 * in `cities-names.ts` (a city missing there reads in English).
 */

export interface City {
  /** Stable id: `<country>-<slug>`. */
  id: string;
  country: SignupCountry;
  /** English name; also the value stored on the branch / academy. */
  en: string;
  ar: string;
  ru: string;
  /** The name in each of the fifteen site languages (English where a language has none). */
  names: Readonly<Record<SiteLocale, string>>;
  /** The capital: prefilled for the main branch (M15). One per country. */
  capital?: true;
}

const c = (
  country: SignupCountry,
  slug: string,
  en: string,
  ar: string,
  ru: string,
  capital?: true,
): City => {
  const id = `${country.toLowerCase()}-${slug}`;
  const names: Record<string, string> = { en, ar, ru };
  for (const l of CITY_NAME_LOCALES) names[l] = cityNameIn(id, l) ?? en;
  return {
    id,
    country,
    en,
    ar,
    ru,
    names: names as Record<SiteLocale, string>,
    ...(capital ? { capital } : {}),
  };
};

export const CITIES: readonly City[] = [
  // United Arab Emirates
  c("AE", "abu-dhabi", "Abu Dhabi", "أبوظبي", "Абу-Даби", true),
  c("AE", "dubai", "Dubai", "دبي", "Дубай"),
  c("AE", "sharjah", "Sharjah", "الشارقة", "Шарджа"),
  c("AE", "ajman", "Ajman", "عجمان", "Аджман"),
  c("AE", "umm-al-quwain", "Umm Al Quwain", "أم القيوين", "Умм-эль-Кайвайн"),
  c("AE", "ras-al-khaimah", "Ras Al Khaimah", "رأس الخيمة", "Рас-эль-Хайма"),
  c("AE", "fujairah", "Fujairah", "الفجيرة", "Фуджейра"),
  c("AE", "al-ain", "Al Ain", "العين", "Эль-Айн"),
  c("AE", "khor-fakkan", "Khor Fakkan", "خورفكان", "Хор-Факкан"),
  c("AE", "kalba", "Kalba", "كلباء", "Кальба"),
  c("AE", "dibba", "Dibba", "دبا", "Дибба"),
  c("AE", "madinat-zayed", "Madinat Zayed", "مدينة زايد", "Мадинат-Заид"),
  c("AE", "ruwais", "Ruwais", "الرويس", "Рувайс"),
  // Saudi Arabia
  c("SA", "riyadh", "Riyadh", "الرياض", "Эр-Рияд", true),
  c("SA", "jeddah", "Jeddah", "جدة", "Джидда"),
  c("SA", "mecca", "Mecca", "مكة المكرمة", "Мекка"),
  c("SA", "medina", "Medina", "المدينة المنورة", "Медина"),
  c("SA", "dammam", "Dammam", "الدمام", "Даммам"),
  c("SA", "khobar", "Khobar", "الخبر", "Эль-Хубар"),
  c("SA", "dhahran", "Dhahran", "الظهران", "Дахран"),
  c("SA", "taif", "Taif", "الطائف", "Таиф"),
  c("SA", "tabuk", "Tabuk", "تبوك", "Табук"),
  c("SA", "buraidah", "Buraidah", "بريدة", "Бурайда"),
  c("SA", "abha", "Abha", "أبها", "Абха"),
  c("SA", "khamis-mushait", "Khamis Mushait", "خميس مشيط", "Хамис-Мушайт"),
  c("SA", "hail", "Hail", "حائل", "Хаиль"),
  c("SA", "jazan", "Jazan", "جازان", "Джизан"),
  c("SA", "najran", "Najran", "نجران", "Наджран"),
  c("SA", "al-ahsa", "Al Ahsa", "الأحساء", "Эль-Хаса"),
  c("SA", "jubail", "Jubail", "الجبيل", "Джубайль"),
  c("SA", "yanbu", "Yanbu", "ينبع", "Янбу"),
  c("SA", "al-qatif", "Al Qatif", "القطيف", "Эль-Катиф"),
  // Bahrain
  c("BH", "manama", "Manama", "المنامة", "Манама", true),
  c("BH", "muharraq", "Muharraq", "المحرق", "Мухаррак"),
  c("BH", "riffa", "Riffa", "الرفاع", "Риффа"),
  c("BH", "hamad-town", "Hamad Town", "مدينة حمد", "Мадинат-Хамад"),
  c("BH", "isa-town", "Isa Town", "مدينة عيسى", "Мадинат-Иса"),
  c("BH", "sitra", "Sitra", "سترة", "Ситра"),
  c("BH", "budaiya", "Budaiya", "البديع", "Будайя"),
  c("BH", "zallaq", "Zallaq", "الزلاق", "Заллак"),
  // Kuwait
  c("KW", "kuwait-city", "Kuwait City", "مدينة الكويت", "Эль-Кувейт", true),
  c("KW", "hawalli", "Hawalli", "حولي", "Хавалли"),
  c("KW", "salmiya", "Salmiya", "السالمية", "Сальмия"),
  c("KW", "farwaniya", "Farwaniya", "الفروانية", "Эль-Фарвания"),
  c("KW", "jahra", "Jahra", "الجهراء", "Эль-Джахра"),
  c("KW", "ahmadi", "Ahmadi", "الأحمدي", "Эль-Ахмади"),
  c("KW", "mubarak-al-kabeer", "Mubarak Al-Kabeer", "مبارك الكبير", "Мубарак-эль-Кабир"),
  c("KW", "fahaheel", "Fahaheel", "الفحيحيل", "Эль-Фахахиль"),
  // Oman
  c("OM", "muscat", "Muscat", "مسقط", "Маскат", true),
  c("OM", "seeb", "Seeb", "السيب", "Эс-Сиб"),
  c("OM", "salalah", "Salalah", "صلالة", "Салала"),
  c("OM", "sohar", "Sohar", "صحار", "Сохар"),
  c("OM", "nizwa", "Nizwa", "نزوى", "Низва"),
  c("OM", "sur", "Sur", "صور", "Сур"),
  c("OM", "ibri", "Ibri", "عبري", "Ибри"),
  c("OM", "barka", "Barka", "بركاء", "Барка"),
  c("OM", "rustaq", "Rustaq", "الرستاق", "Эр-Рустак"),
  c("OM", "duqm", "Duqm", "الدقم", "Дукм"),
  // Qatar
  c("QA", "doha", "Doha", "الدوحة", "Доха", true),
  c("QA", "al-rayyan", "Al Rayyan", "الريان", "Эр-Райян"),
  c("QA", "al-wakrah", "Al Wakrah", "الوكرة", "Эль-Вакра"),
  c("QA", "al-khor", "Al Khor", "الخور", "Эль-Хаур"),
  c("QA", "lusail", "Lusail", "لوسيل", "Лусаил"),
  c("QA", "umm-salal", "Umm Salal", "أم صلال", "Умм-Салаль"),
  c("QA", "mesaieed", "Mesaieed", "مسيعيد", "Месайид"),
  c("QA", "dukhan", "Dukhan", "دخان", "Духан"),
];

/** Any of the fifteen site languages (the picker offers a name in the person's own language). */
export type CityLocale = SiteLocale;

/** The country's cities, capital first, then by name in `locale`. */
export function citiesOf(country: string | null | undefined, locale: CityLocale = "en"): City[] {
  const code = (country ?? "").toUpperCase();
  return CITIES.filter((x) => x.country === code).sort((a, b) =>
    a.capital ? -1 : b.capital ? 1 : a.names[locale].localeCompare(b.names[locale], locale),
  );
}

/** The country's capital (the main branch's prefilled city), or null for an unlisted country. */
export function capitalOf(country: string | null | undefined): City | null {
  const code = (country ?? "").toUpperCase();
  return CITIES.find((x) => x.country === code && x.capital) ?? null;
}

/**
 * The listed city a stored value names (any language, any case, surrounding spaces ignored), or
 * null: then the field shows "Other" with the free text kept as typed.
 */
export function cityByName(
  country: string | null | undefined,
  name: string | null | undefined,
): City | null {
  const code = (country ?? "").toUpperCase();
  const n = (name ?? "").trim().toLocaleLowerCase();
  if (!n) return null;
  return (
    CITIES.find(
      (x) => x.country === code && Object.values(x.names).some((v) => v.toLocaleLowerCase() === n),
    ) ?? null
  );
}

/** A city's name in `locale`. */
export const cityName = (city: City, locale: CityLocale): string => city.names[locale];
