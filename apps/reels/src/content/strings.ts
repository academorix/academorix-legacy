/**
 * Figentra file contract:
 * Purpose: the campaign's fixed lines (trial offer, prices, launch date) in EN and AR — the facts every composition
 *          repeats. Feature copy lives in content/features/*.json, never here.
 * Scope: apps/reels content.
 * Owner: docs-governance
 * Secrets: forbidden
 */
import type { Lang } from "../brand/theme";

/** Launch facts. Prices are AED per month, whole dirhams (display only; billing owns the real amounts). */
export const LAUNCH = {
  date: "2026-11-02",
  url: "academorix.com/pricing",
  trialDays: 15,
  plans: [
    { key: "starter", price: 249 },
    { key: "pro", price: 449 },
    { key: "business", price: 799 },
  ],
  founding: { plan: "pro", price: 249, months: 12 },
} as const;

export type PlanKey = (typeof LAUNCH.plans)[number]["key"];

type Strings = {
  trialCta: string;
  trialTerms: string;
  launchDate: string;
  launchDateShort: string;
  comingSoon: string;
  sampleData: string;
  daysToGo: (n: number) => string;
  dayLabel: (n: number) => string;
  perMonth: string;
  currency: string;
  plan: Record<PlanKey, string>;
  foundingTag: string;
  foundingTerms: string;
  mostPopular: string;
};

// Arabic is reviewed by a native writer before publishing (see README "Arabic review").
export const STRINGS: Record<Lang, Strings> = {
  en: {
    trialCta: "Start your free Pro trial",
    trialTerms: "15 days free, no card",
    launchDate: "Monday 2 November",
    launchDateShort: "2 Nov",
    comingSoon: "Your academy, in one place.", // teaser.json post
    sampleData: "Demo academy · sample data",
    daysToGo: (n) => (n === 1 ? "Tomorrow" : `${n} days to go`),
    dayLabel: (n) => (n === 1 ? "day" : "days"),
    perMonth: "/ month",
    currency: "AED",
    plan: { starter: "Starter", pro: "Pro", business: "Business" },
    foundingTag: "Founding offer",
    foundingTerms: "Pro at AED 249 a month for your first 12 months",
    mostPopular: "Most chosen",
  },
  ar: {
    trialCta: "ابدأ تجربة Pro المجانية",
    trialTerms: "15 يوم مجاناً، بدون بطاقة",
    launchDate: "الاثنين 2 نوفمبر",
    launchDateShort: "2 نوفمبر",
    comingSoon: "أكاديميتك كلها، في مكان واحد.", // teaser.json post
    sampleData: "أكاديمية تجريبية · بيانات تجريبية",
    daysToGo: (n) => (n === 1 ? "غدًا" : `باقي ${n} أيام`),
    dayLabel: (n) => (n === 1 ? "يوم" : "أيام"),
    perMonth: "/ شهريًا",
    currency: "درهم",
    plan: { starter: "Starter", pro: "Pro", business: "Business" },
    foundingTag: "عرض المؤسسين",
    foundingTerms: "باقة Pro بـ 249 درهمًا شهريًا لأول 12 شهرًا",
    mostPopular: "الأكثر اختيارًا",
  },
};
