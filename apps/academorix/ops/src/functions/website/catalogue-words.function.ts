import { defineStrings } from "./i18n.function";

/*
 * Ops > Website: the words of a catalogue key in the approvals diff. A key is dotted
 * (`plans.pro.monthly.AED`); each segment that names a thing (a group, a billing period, a kind
 * of amount) is a word here, in English and Arabic, and the names of a plan or an add-on come from
 * the product (`names.ts`, the catalogue itself). A segment with no word is read as words
 * (`humanId`), never shown raw.
 */
export const catalogueWordStrings = defineStrings(
  {
    plans: "Plans",
    addOns: "Add-ons",
    packs: "Packs",
    meters: "Meters",
    trial: "Trial",
    foundingOffers: "Founding offer",
    monthly: "Monthly",
    yearly: "Yearly",
    annual: "Yearly",
    amount: "Price",
    setup: "Set-up",
    perUnit: "Per unit",
    prices: "Price",
    units: "Units",
    overage: "Overage",
    per: "Per",
    days: "Days",
    plan: "Plan",
    maxGrants: "Places",
    lockMonths: "Free months",
    noticeDays: "Notice days",
    trialDays: "Trial days",
    trialPlan: "Trial plan",
  },
  {
    plans: "الباقات",
    addOns: "الإضافات",
    packs: "الحزم",
    meters: "العدّادات",
    trial: "التجربة",
    foundingOffers: "عرض المؤسسين",
    monthly: "شهريًا",
    yearly: "سنويًا",
    annual: "سنويًا",
    amount: "السعر",
    setup: "التجهيز",
    perUnit: "للوحدة",
    prices: "السعر",
    units: "الوحدات",
    overage: "الاستهلاك الإضافي",
    per: "لكل",
    days: "الأيام",
    plan: "الباقة",
    maxGrants: "الأماكن",
    lockMonths: "الأشهر المجانية",
    noticeDays: "أيام الإشعار",
    trialDays: "أيام التجربة",
    trialPlan: "باقة التجربة",
  },
);
