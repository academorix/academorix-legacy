/**
 * The one Academorix column of the compare pages (ACA-3056, CTO option B for ACA-2795): every
 * cell is derived from development's own sources, never typed per page, so no compare page can
 * say more about Academorix than the product's configuration does today, and every page says the
 * same thing.
 *
 * Sources (nothing else decides a cell):
 *
 *   - prices: price tokens (`{{price:plan.<plan>.month}}`) and plan-value tokens
 *     (`{{plan:trial.days}}`, `{{plan:<plan>.fee_pct}}`), filled by the loader's `withPriceTokens`
 *     from the public catalogue (the price book in code as the fallback); no figure is typed here;
 *   - the plans, their order, "from" pricing and the trial plan: `plan-facts.function.ts`;
 *   - VAT: "Prices exclude VAT; VAT is added where the law requires it." (the VAT rule, ACA-3112;
 *     never a claim that VAT is waived; `VAT_REGISTERED` stays false in `@academorix/domain/company-facts`);
 *   - sign-up: open unless the public catalogue says `signup.inviteOnly` (the same switch the
 *     loader's sign-up gate reads); the trial line shows only while sign-up is open;
 *   - the phone apps: a feature families or coaches reach through the phone apps reads "Yes" only
 *     while both store listings are set (`STORE_URLS`), and "Coming" otherwise;
 *   - add-ons and channels production cannot run: `production-config.function.ts` (`isAddOnComing`,
 *     `isChannelNotConfigured`); video analysis reads "Coming" while its add-on is `soon`;
 *   - integrations: `INTEGRATIONS` in `@academorix/domain` (connectable, or `soon`);
 *   - where data is stored: `DATA_LOCATION` (`@academorix/domain/company-facts`, legal v2.2),
 *     the long form and the consented-processing clause, never a region of its own.
 *
 * A "Coming" cell says no more than that: it never describes how a feature will work once it is
 * on. Competitors are never named here: this module speaks only for Academorix.
 *
 * Words: the English text below is the key; `compare-words.constant.ts` holds the Arabic (the
 * brand is written أكاديموريكس there; ACA-3094 moved it out of the flat `public/i18n/ar.json`). A page reads the column through
 * `src/functions/marketing/compare-column.function.ts` (`getAcademorixColumn`), which translates
 * with the locale's dictionary and then fills the tokens. Pure: the facts and the words come in as
 * arguments, so a test can flip one fact and see the cell follow.
 */
import { DATA_LOCATION, type DataLocationWords } from "@academorix/domain/company-facts";
import { INTEGRATIONS, type IntegrationId } from "@academorix/domain";

import { intlTag, type Locale } from "../../../functions/i18n/locale.function";
import {
  ACADEMY_PLAN_IDS,
  ACADEMY_PLANS,
  TRIAL_PLAN,
  isAddOnComing,
  type AcademyPlanId,
} from "../../../functions/marketing/plan-facts.function";
import { isChannelNotConfigured } from "../../../functions/marketing/production-config.function";
import { STORE_URLS } from "../../../functions/marketing/site.function";
import { planValue } from "../prices/plan-tokens.constant";
import { price } from "../prices/tokens.constant";

/** One row of the comparison table, by its topic key. */
export type CompareTopic =
  | "whatItIs"
  | "platforms"
  | "languages"
  | "pricing"
  | "cardPayments"
  | "paymentReminders"
  | "attendance"
  | "guardianMessages"
  | "severalChildren"
  | "safePickup"
  | "medical"
  | "familyAccessLog"
  | "branches"
  | "playerDevelopment"
  | "video"
  | "hosting"
  | "compliance"
  | "integrations";

/** Every topic, in the order a page prints the rows. */
export const COMPARE_TOPICS = [
  "whatItIs",
  "platforms",
  "languages",
  "pricing",
  "cardPayments",
  "paymentReminders",
  "attendance",
  "guardianMessages",
  "severalChildren",
  "safePickup",
  "medical",
  "familyAccessLog",
  "branches",
  "playerDevelopment",
  "video",
  "hosting",
  "compliance",
  "integrations",
] as const satisfies readonly CompareTopic[];

/** The two levels a cell is printed in: on for academies today, or below that. */
export type CompareStatus = "yes" | "coming";

/** The legend word of each level (the English key; the dictionary translates it). */
export const COMPARE_LEGEND: Readonly<Record<CompareStatus, string>> = {
  yes: "Yes",
  coming: "Coming",
};

/** One Academorix cell of the comparison table. */
export interface OurCell {
  /** The level the cell is written in; null for a descriptive row (what it is, pricing, hosting). */
  readonly status: CompareStatus | null;
  /** The cell's words, as the page prints them (price and plan tokens filled by the reader). */
  readonly text: string;
  /** The public Academorix page that supports the cell (a site path, never a code path). */
  readonly publicSource: string;
  /**
   * True when the words are the approved English of a legal text shown on a page in another
   * language (where data is stored: rule 18 of the landing's AGENTS.md). The element that draws
   * the cell then takes `legalLangAttrs(locale)`.
   */
  readonly legalEnglish: boolean;
}

/** The whole column: one cell per topic. */
export type AcademorixColumn = Readonly<Record<CompareTopic, OurCell>>;

/** What production can do today, as the column reads it. */
export interface ColumnFacts {
  /** The iPhone app's App Store listing is set (`NEXT_PUBLIC_APP_STORE_URL`). */
  readonly iphoneListed: boolean;
  /** The Android app's Google Play listing is set (`NEXT_PUBLIC_PLAY_STORE_URL`). */
  readonly androidListed: boolean;
  /** Self-serve sign-up is open (the public catalogue does not say `signup.inviteOnly`). */
  readonly signupOpen: boolean;
}

/**
 * The facts this build knows: the store listings from the build environment, sign-up open (the
 * reader replaces `signupOpen` with the public catalogue's answer on every render).
 */
export const BUILD_FACTS: ColumnFacts = Object.freeze({
  iphoneListed: STORE_URLS.appStore !== undefined,
  androidListed: STORE_URLS.googlePlay !== undefined,
  signupOpen: true,
});

/** A translation lookup: the English key in, the locale's words out (English when it has none). */
export type Words = (english: string) => string;

/** English: every key is its own words. */
export const ENGLISH_WORDS: Words = (english) => english;

/** How an integration is named in the integrations cell (the English key of each). */
export const INTEGRATION_WORDS: Readonly<Record<IntegrationId, string>> = {
  stripe: "Stripe for card payments",
  unifonic: "Unifonic for texts",
  twilio: "Twilio for texts",
  calendar: "calendar feeds",
  footbar: "Footbar trackers for football",
  whatsapp: "WhatsApp",
  resend: "your own email sender",
  webhooks: "webhooks",
  accounting: "accounting tools",
  xbotgo: "XbotGo cameras",
};

/** Every English key of the column: the words `compare-words.constant.ts` translates. */
export const COMPARE_WORDS = {
  whatItIs:
    "Software for sports academies: a web console for staff, and apps for coaches, families and athletes. Works for many sports.",
  platforms: "Web console: {console}. iPhone app: {iphone}. Android app: {android}.",
  languages: "Every screen works in Arabic, right to left.",
  pricing: "Prices are published per academy and per month: {plans}.",
  planPrice: "{plan} {price}",
  planFrom: "{plan} from {price}",
  vat: "Prices exclude VAT; VAT is added where the law requires it.",
  trial: "{days}-day free trial on {plan}, no card needed.",
  cards:
    "Families pay invoices by card through the academy's own Stripe account, once the academy connects it.",
  cardFee: "Academorix adds a fee to each card payment: {fees}.",
  planFee: "{fee}% on {plan}",
  reminders: "Staff send reminders for overdue invoices.",
  attendance:
    "Coaches take the register in the app, including offline; marks sync when the signal returns.",
  guardianMessages: "A guardian is copied on every thread between staff and an athlete under 18.",
  severalChildren: "One guardian account holds several children.",
  safePickup:
    "Children are released only to people their guardians approved, checked with a one-time code.",
  medical:
    "Guardians see their child's medical card. A coach sees it only while on duty for a session with the child, from 30 minutes before to 30 minutes after. Every read is logged.",
  familyAccessLog: "Families read an access log of who viewed their child's data.",
  branches:
    "Staff access is scoped to the branches and teams they work in. The branches each plan includes are on the pricing page.",
  playerDevelopment: "Player cards with attributes for the athlete's sport.",
  video: "Video analysis, as an add-on.",
  compliance:
    "We do not currently hold ISO/IEC 27001 or SOC 2 certification. Our Trust Center shows the certifications we plan to pursue.",
  worksWith: "Works with {list}.",
  comingList: "Coming: {list}.",
} as const;

/** `{name}` placeholders (never a `{{token}}`), filled after translation. */
const PLACEHOLDER = /(?<!\{)\{([a-zA-Z]+)\}(?!\})/g;

/** `template` with its `{name}` placeholders filled from `values` (an unknown name stays). */
export const fill = (template: string, values: Readonly<Record<string, string>>): string =>
  template.replace(PLACEHOLDER, (raw, name: string) => values[name] ?? raw);

/** "A, B and C" in the page's language. */
function listOf(items: readonly string[], locale: Locale): string {
  return new Intl.ListFormat(intlTag(locale), { style: "long", type: "conjunction" }).format(items);
}

/** Where data is stored, in the page's words: Arabic is natively reviewed; every other is English. */
export function placeWords(locale: Locale): { words: DataLocationWords; legalEnglish: boolean } {
  if (locale === "ar") return { words: DATA_LOCATION.ar, legalEnglish: false };
  return { words: DATA_LOCATION.en, legalEnglish: locale !== "en" };
}

/** True while an integration can be connected and, for a message channel, production can send. */
function integrationLive(id: IntegrationId): boolean {
  const entry = INTEGRATIONS.find((i) => i.id === id);
  if (!entry || entry.soon) return false;
  return id === "whatsapp" ? !isChannelNotConfigured("whatsapp") : true;
}

/**
 * Every Academorix cell in `locale`, from `facts` and the locale's `words` (English when absent).
 * The column is total: every topic of `COMPARE_TOPICS` has a cell. Price and plan tokens are left
 * in the text for the reader to fill.
 */
export function academorixColumn(
  facts: ColumnFacts = BUILD_FACTS,
  locale: Locale = "en",
  words: Words = ENGLISH_WORDS,
): AcademorixColumn {
  const t = words;
  const W = COMPARE_WORDS;
  const label = (status: CompareStatus) => t(COMPARE_LEGEND[status]);
  const plan = (id: AcademyPlanId) => t(ACADEMY_PLANS[id].name);
  const cell = (
    status: CompareStatus | null,
    text: string,
    publicSource: string,
    legalEnglish = false,
  ): OurCell => Object.freeze({ status, text, publicSource, legalEnglish });
  const yes = (sentence: string, publicSource: string) =>
    cell("yes", `${label("yes")}. ${t(sentence)}`, publicSource);
  const coming = (publicSource: string) => cell("coming", `${label("coming")}.`, publicSource);

  // A feature families or coaches reach through the phone apps: on only while both stores list them.
  const appsListed = facts.iphoneListed && facts.androidListed;
  const appFeature = (sentence: string, publicSource: string) =>
    appsListed ? yes(sentence, publicSource) : coming(publicSource);

  const plans = listOf(
    ACADEMY_PLAN_IDS.map((id) =>
      fill(t(ACADEMY_PLANS[id].priceFrom ? W.planFrom : W.planPrice), {
        plan: plan(id),
        price: price(`plan.${id}.month`),
      }),
    ),
    locale,
  );
  const pricing = [
    fill(t(W.pricing), { plans }),
    t(W.vat),
    ...(facts.signupOpen
      ? [fill(t(W.trial), { days: planValue("trial.days"), plan: plan(TRIAL_PLAN) })]
      : []),
  ].join(" ");

  const fees = listOf(
    ACADEMY_PLAN_IDS.map((id) =>
      fill(t(W.planFee), { fee: planValue(`${id}.fee_pct`), plan: plan(id) }),
    ),
    locale,
  );
  const cardPayments = integrationLive("stripe")
    ? cell("yes", `${label("yes")}. ${t(W.cards)} ${fill(t(W.cardFee), { fees })}`, "/integrations")
    : coming("/integrations");

  const live = INTEGRATIONS.map((i) => i.id).filter(integrationLive);
  const soon = INTEGRATIONS.map((i) => i.id).filter((id) => !integrationLive(id));
  const integrations = cell(
    live.length ? "yes" : "coming",
    [
      ...(live.length
        ? [
            fill(t(W.worksWith), {
              list: listOf(
                live.map((id) => t(INTEGRATION_WORDS[id])),
                locale,
              ),
            }),
          ]
        : []),
      ...(soon.length
        ? [
            fill(t(W.comingList), {
              list: listOf(
                soon.map((id) => t(INTEGRATION_WORDS[id])),
                locale,
              ),
            }),
          ]
        : []),
    ].join(" "),
    "/integrations",
  );

  const place = placeWords(locale);
  const cells: Record<CompareTopic, OurCell> = {
    whatItIs: cell(null, t(W.whatItIs), "/"),
    platforms: cell(
      appsListed ? "yes" : "coming",
      fill(t(W.platforms), {
        console: label("yes"),
        iphone: label(facts.iphoneListed ? "yes" : "coming"),
        android: label(facts.androidListed ? "yes" : "coming"),
      }),
      "/download",
    ),
    languages: yes(W.languages, "/"),
    pricing: cell(null, pricing, "/pricing"),
    cardPayments,
    paymentReminders: yes(W.reminders, "/pricing"),
    attendance: appFeature(W.attendance, "/"),
    guardianMessages: appFeature(W.guardianMessages, "/safety"),
    severalChildren: appFeature(W.severalChildren, "/"),
    safePickup: appFeature(W.safePickup, "/safety"),
    medical: appFeature(W.medical, "/safety"),
    familyAccessLog: appFeature(W.familyAccessLog, "/safety"),
    branches: yes(W.branches, "/pricing"),
    playerDevelopment: yes(W.playerDevelopment, "/"),
    video: isAddOnComing("video_analysis") ? coming("/ai") : yes(W.video, "/ai"),
    hosting: cell(
      null,
      `${place.words.long} ${place.words.processing}`,
      "/trust",
      place.legalEnglish,
    ),
    compliance: cell(null, t(W.compliance), "/trust"),
    integrations,
  };
  return Object.freeze(cells);
}

/** The Academorix cell of one row (what a page's row key resolves to). */
export const ourCell = (topic: CompareTopic, column: AcademorixColumn): OurCell => column[topic];
