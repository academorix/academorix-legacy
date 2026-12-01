import { ASSET_LOCALES, type CopyLocale, type Locale } from "../i18n/locale.function";
import type { FactsLabels } from "./llms.function";

/**
 * The connecting words of the facts page (`/about/facts`) and of `/llms.txt` (GEO audit L11,
 * L14). They state nothing about the product: every fact beside them comes from the content
 * loader.
 *
 * English is authored; Arabic and Russian were approved by the owner on 2026-11-12, so the page
 * is indexable and in the sitemap in all three. A locale whose labels are added or reworded
 * without a native read goes into `FACTS_DRAFT_LOCALES`: its page is then `noindex` and out of
 * the sitemap until the read.
 *
 * Open: these belong in Sanity (`siteSettings.labels.facts`) like every other landing string —
 * kept here while the site-settings schema is being edited elsewhere (as `src/functions/share/labels.function.ts`).
 */
type LocaleKey = CopyLocale;

/**
 * Locales whose labels below still need a native read: the twelve on-demand languages have no
 * hand-written labels here (their page reads the English ones), so their facts page is `noindex`
 * and out of the sitemap.
 */
export const FACTS_DRAFT_LOCALES: readonly Locale[] = ASSET_LOCALES;

export const FACTS_PATH = "/about/facts";

export const FACTS_LABELS: Record<LocaleKey, FactsLabels> = {
  en: {
    title: "Academorix facts",
    lede: "The plain facts about Academorix in one place: what it is, who it is for, what it costs and where. Everything here is taken from the pages of this site.",
    seoDescription:
      "What Academorix is, who it is for, plans and prices by currency, countries and languages.",
    what: "What Academorix is",
    glance: "At a glance",
    who: "Who it is for",
    features: "What it does",
    sports: "Sports",
    pricing: "Plans and prices",
    pricesNote: "Prices are per month, billed monthly.",
    from: "from {prices}",
    countries: "Countries and currencies",
    countriesLede: "Prices are published for:",
    languages: "Languages",
    languagesLede: "This website is available in",
    company: "Company",
    contact: "Contact",
    pages: "Main pages",
    resources: "Docs and help",
    legal: "Legal",
    seePricing: "Full pricing",
  },
  ar: {
    title: "حقائق عن أكاديموريكس",
    lede: "الحقائق الأساسية عن أكاديموريكس في مكان واحد: ما هو، ولمن هو، وكم يكلّف وأين. كل ما هنا مأخوذ من صفحات هذا الموقع.",
    seoDescription: "ما هو أكاديموريكس، ولمن هو، والخطط والأسعار حسب العملة، والدول واللغات.",
    what: "ما هو أكاديموريكس",
    glance: "في لمحة",
    who: "لمن هو",
    features: "ماذا يفعل",
    sports: "الرياضات",
    pricing: "الخطط والأسعار",
    pricesNote: "الأسعار شهرية، بفوترة شهرية.",
    from: "ابتداءً من {prices}",
    countries: "الدول والعملات",
    countriesLede: "الأسعار منشورة لـ:",
    languages: "اللغات",
    languagesLede: "هذا الموقع متاح بـ",
    company: "الشركة",
    contact: "تواصل معنا",
    pages: "الصفحات الرئيسية",
    resources: "الشروحات والمساعدة",
    legal: "الوثائق القانونية",
    seePricing: "الأسعار كاملة",
  },
  ru: {
    title: "Факты об Academorix",
    lede: "Основные факты об Academorix в одном месте: что это, для кого, сколько стоит и где. Всё здесь взято со страниц этого сайта.",
    seoDescription: "Что такое Academorix, для кого он, тарифы и цены по валютам, страны и языки.",
    what: "Что такое Academorix",
    glance: "Коротко",
    who: "Для кого",
    features: "Что он делает",
    sports: "Виды спорта",
    pricing: "Тарифы и цены",
    pricesNote: "Цены указаны за месяц при помесячной оплате.",
    from: "от {prices}",
    countries: "Страны и валюты",
    countriesLede: "Цены опубликованы для:",
    languages: "Языки",
    languagesLede: "Сайт доступен на языках:",
    company: "Компания",
    contact: "Контакты",
    pages: "Основные страницы",
    resources: "Документация и помощь",
    legal: "Правовые документы",
    seePricing: "Все цены",
  },
};
