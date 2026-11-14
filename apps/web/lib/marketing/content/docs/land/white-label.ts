/**
 * Documents of the "white-label" area in the 2026-11 redesign (part of the local snapshot, the seed of
 * the Sanity dataset): the page `/white-label` (LandWhiteLabelMotionP1–P3, the corrected version of
 * LandWhiteLabelP1–P2). The page is new: no earlier document had this slug.
 *
 * Numbers come from code. Which plan includes a brand add-on, which plan it needs and whether it is
 * on sale are read from the price book (`@academorix/domain` `ADD_ONS`); a priced add-on that is not
 * on sale yet reads "Coming soon" and never shows a price (D28, pricing review 2026-11-14). When an
 * add-on goes on sale its price appears here from the same book. Plan prices and the trial come
 * from the price book and `TRIAL_*`.
 */
import {
  ACADEMY_PLAN_IDS,
  ACADEMY_PLANS,
  ADD_ONS,
  TRIAL_DAYS,
  TRIAL_PLAN,
  formatMoney,
  quotableVersionAt,
  quotedMonthlyMinor,
  type AcademyPlanId,
  type AddOnId,
  type AddOnOnPlan,
} from "@academorix/domain";

import { DEMO_HREF, START_TRIAL_HREF } from "../../../site";
import type { AnyDoc, PageDoc, WlAppItem, WlMock, WlPause } from "../../schema";

/* ─── Price book reads ──────────────────────────────────────────────────────────────────── */

const NAME = (plan: AcademyPlanId) => ACADEMY_PLANS[plan].name;

const andList = (names: string[]): string =>
  names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

const aed = (minor: number) => formatMoney({ amountMinor: minor, currency: "AED" });

/** Brand add-ons an academy uses today where its plan includes them. */
const WORKS_TODAY: ReadonlySet<AddOnId> = new Set<AddOnId>(["basic_look", "own_domain"]);

const onSale = (id: AddOnId) => ADD_ONS[id].launchState === "live";

const plansWhere = (id: AddOnId, kind: AddOnOnPlan["kind"]): AcademyPlanId[] =>
  ACADEMY_PLAN_IDS.filter((p: AcademyPlanId) => ADD_ONS[id].perPlan[p].kind === kind);

/** "a month" or "a month, billed yearly", from how the add-on is billed. */
const per = (id: AddOnId) =>
  ADD_ONS[id].billing === "year" ? "a month, billed yearly" : "a month";

/** The add-on's price on a plan, or null when it is not sold there or not on sale yet. */
const priceOn = (id: AddOnId, plan: AcademyPlanId): string | null => {
  const on = ADD_ONS[id].perPlan[plan];
  if (on.kind !== "price" || !onSale(id)) return null;
  const setup = on.setup ? `, plus ${aed(on.setup.AED)} once to set up` : "";
  return `${aed(on.amount.AED)} ${per(id)}${setup}`;
};

/** A brand add-on's terms as a card shows them: a lead line and a few facts. */
function terms(id: AddOnId): Pick<WlAppItem, "lead" | "facts"> {
  const def = ADD_ONS[id];
  const included = plansWhere(id, "included").map(NAME);
  const sold = plansWhere(id, "price");
  const needs =
    def.minimumPlan && def.minimumPlan !== "starter"
      ? `Needs ${NAME(def.minimumPlan)} or higher`
      : "";
  const prices = sold.map((p) => priceOn(id, p)).filter((p): p is string => Boolean(p));
  if (prices.length) {
    return {
      lead: prices[0]!,
      facts: [
        `On ${andList(sold.map(NAME))}`,
        included.length ? `Included on ${andList(included)}` : "",
        needs,
      ].filter(Boolean),
    };
  }
  if (WORKS_TODAY.has(id) && included.length) {
    return {
      lead: `Included on ${andList(included)}`,
      facts: [sold.length ? `Coming soon on ${andList(sold.map(NAME))}` : "", needs].filter(
        Boolean,
      ),
    };
  }
  return {
    lead: "Coming soon",
    facts: [
      included.length ? `Included on ${andList(included)} when it arrives` : "",
      sold.length ? `An add-on on ${andList(sold.map(NAME))}, priced before it goes on sale` : "",
      needs,
    ].filter(Boolean),
  };
}

/** How a brand add-on stands on one plan, in words: never a price for something not on sale. */
function cell(id: AddOnId, plan: AcademyPlanId): { text: string; muted?: boolean } {
  const def = ADD_ONS[id];
  const on = def.perPlan[plan];
  switch (on.kind) {
    case "not_sold":
      return def.minimumPlan
        ? { text: `Needs ${NAME(def.minimumPlan)}`, muted: true }
        : { text: "Not available", muted: true };
    case "contract":
      return { text: "By contract" };
    case "included":
      return { text: WORKS_TODAY.has(id) ? "Included" : "Included, coming soon" };
    case "price":
      return { text: priceOn(id, plan) ?? "Add-on, coming soon" };
  }
}

const row = (feature: string, id: AddOnId) => ({
  feature,
  cells: ACADEMY_PLAN_IDS.map((p: AcademyPlanId) => cell(id, p)),
});

/** "AED 249 a month on Starter, AED 449 on Pro, …" from the price book in force today. */
const PLAN_PRICES = (() => {
  const version = quotableVersionAt(new Date(), "high", "AED")?.version;
  if (version === undefined) return "";
  const price = (plan: AcademyPlanId) => {
    const minor = quotedMonthlyMinor({ book: "high", version, currency: "AED" }, plan);
    return minor === null ? null : aed(minor);
  };
  const parts = ACADEMY_PLAN_IDS.map((p: AcademyPlanId, i: number) => {
    const value = price(p);
    if (!value) return null;
    const from = p === "enterprise" ? "from " : "";
    return i === 0 ? `${value} a month on ${NAME(p)}` : `${from}${value} on ${NAME(p)}`;
  }).filter((p): p is string => Boolean(p));
  return parts.length ? `Plans start at ${andList(parts)}, before VAT.` : "";
})();

const TRIAL_LABEL = `Start ${TRIAL_DAYS}-day free trial`;

/* ─── The fictional academy in the pictures ─────────────────────────────────────────────── */

const SITE: NonNullable<WlMock["site"]> = {
  name: "Elite Sports Academy",
  initial: "E",
  sharedUrl: "elitesports.academorix.site",
  url: "join.elitesports.example",
  nav: ["Programmes", "Timetable", "Branches", "Fees", "Contact"],
  action: "Book a free trial",
  secondary: "See the timetable",
  sports: "Football · Swimming · Tennis · Karate",
  title: "Sport for every child, at three branches",
  body: "Football, swimming, tennis and karate for ages 4 to 18 at Downtown Sports Park, Marina Aquatics Centre and Al Ain.",
  programmes: [
    {
      sport: "Football",
      title: "U10 Football",
      meta: "Ages 8 to 10 · Mon and Wed",
      price: "AED 450",
      per: "a month",
      link: "Book a trial",
    },
    {
      sport: "Swimming",
      title: "Swim Level 2",
      meta: "Ages 6 to 9 · Sat",
      price: "AED 380",
      per: "a month",
      link: "Book a trial",
    },
    {
      sport: "Tennis",
      title: "Junior Tennis Group",
      meta: "Ages 9 to 12 · Tue and Thu",
      price: "AED 520",
      per: "a month",
      link: "Book a trial",
    },
  ],
  priceNote: "Prices include VAT.",
  footer: "© 2026 Elite Sports Academy · Privacy · Terms",
  powered: "Powered by Academorix",
};

const EMAIL: NonNullable<WlMock["email"]> = {
  sharedFrom: "Elite Sports Academy via Academorix",
  sharedAddress: "notifications@academorix.com",
  from: "Elite Sports Academy",
  address: "news@mail.elitesports.example",
  subject: "Your invoice for November",
  body: "AED 450.00 for U10 Football is due on 30 November. Pay by card in the app.",
  action: "View invoice",
  footer: "Elite Sports Academy · Downtown Sports Park",
};

const INVOICE: NonNullable<WlMock["invoice"]> = {
  title: "Invoice",
  number: "INV-2026-0412",
  due: "Due 30 Nov 2026",
  lines: [
    { label: "U10 Football · November", amount: "AED 428.57" },
    { label: "VAT 5%", amount: "AED 21.43" },
  ],
  totalLabel: "Total",
  total: "AED 450.00",
  footer: "Elite Sports Academy · TRN on file",
};

const APP: NonNullable<WlMock["app"]> = {
  findTitle: "Find your academy",
  findBody: "Type your academy's web address. You'll find it in emails from your academy.",
  fieldLabel: "Academy address",
  fieldValue: "elite.academorix.com",
  findAction: "Continue to sign in",
  place: "Downtown Sports Park",
  greeting: "Good afternoon",
  nextLabel: "Next session",
  session: "U10 Football · Mon 16:30",
  where: "Downtown Sports Park, Pitch 1",
  going: "Going",
  payLabel: "To pay",
  bill: "November fees",
  amount: "AED 450.00",
  billNote: "VAT included · due 30 Nov",
  payAction: "Pay now",
};

const pause = (what: string): WlPause => ({
  label: `Pause the ${what}`,
  pause: "Pause",
  play: "Play",
});

/* ─── The page ──────────────────────────────────────────────────────────────────────────── */

const WHITE_LABEL: PageDoc = {
  _type: "page",
  _id: "page.white-label",
  slug: "white-label",
  path: "/white-label",
  title: "White label",
  seo: {
    title: "White label: your academy's name on everything",
    description:
      "Your own web address, email sender and app, with no Powered by Academorix. See your colour on your site, what stays Academorix and why, and each brand add-on by plan.",
  },
  sections: [
    {
      _type: "wlHero",
      _key: "hero",
      eyebrow: "White label",
      title: "Your academy's name on everything",
      titleMark: "everything",
      body: "Your own web address, your own email sender and your own app, with no Powered by Academorix. Families see your academy. Academorix stays in the background, except in the few places where it keeps them safe.",
      action: { label: "Try your colour", href: "#try" },
      link: { label: "See the prices", href: "#apps" },
      status: "coming",
      statusNote:
        "Your own domain works today. White label, the own email sender and the branded store app are on the way.",
      stepsLabel: "Where the brand changes, in order",
      steps: [
        {
          key: "website",
          label: "Website",
          alt: "Your academy website switching from the standard look with Powered by Academorix to your crest and colour on your own address",
        },
        {
          key: "app",
          label: "App",
          alt: "The family app switching from Find your academy, powered by Academorix, to the academy's own home screen in its colours",
        },
        {
          key: "email",
          label: "Email",
          alt: "An invoice email switching from Elite Sports Academy via Academorix to your own sender address and colours",
        },
        {
          key: "invoice",
          label: "Invoice",
          alt: "An invoice PDF switching from Powered by Academorix to your crest and colour",
        },
      ],
      pause: pause("brand switch"),
      mock: { site: SITE, email: EMAIL, invoice: INVOICE, app: APP },
    },
    {
      _type: "wlLooks",
      _key: "looks",
      anchor: "looks",
      tone: "muted",
      eyebrow: "Looks",
      title: "Three looks, in your colours",
      titleMark: "colours",
      lede: "Pick Bold, Clean or Night. Your logo and colours come from your academy's brand, checked for contrast, and the site follows each visitor's light or dark setting.",
      checks: [
        "Change the look at any time; your words and sections stay",
        "Every look works in English and Arabic, right to left included",
        "The same colours reach the app, emails and invoices",
      ],
      looksLabel: "Look",
      looks: [
        { key: "bold", label: "Bold", note: "Your colour across the top" },
        { key: "clean", label: "Clean", note: "Quiet ground, softer corners" },
        { key: "night", label: "Night", note: "Dark ground, your colour on buttons" },
      ],
      pause: pause("looks"),
      alt: "Your academy site in the Bold, Clean and Night looks, one after another, all in the academy's blue",
      mock: { site: SITE },
    },
    {
      _type: "wlTry",
      _key: "try",
      anchor: "try",
      eyebrow: "Try it here",
      title: "Try your colour",
      titleMark: "colour",
      lede: "Pick the colour closest to your crest and see your site take it on. We check the contrast as you go. This preview saves nothing.",
      legend: "Your colour",
      colours: [
        { key: "team", label: "Green" },
        { key: "aquatic", label: "Blue" },
        { key: "individual", label: "Orange" },
        { key: "academic", label: "Indigo" },
        { key: "combat", label: "Red" },
        { key: "elite", label: "Charcoal" },
      ],
      initial: "aquatic",
      check: {
        title: "Contrast check",
        white: "White text",
        dark: "Dark text",
        pass: "Passes",
        fail: "Too faint",
        usesDark:
          "We put dark text on your colour, so buttons and links stay readable for everyone.",
        usesDarkMark: "dark text",
        usesWhite:
          "We put white text on your colour, so buttons and links stay readable for everyone.",
        usesWhiteMark: "white text",
        measuring: "Checking the contrast",
        sample: "Aa",
      },
      note: "After you sign up, you set your exact colour and upload your crest in Brand settings.",
      caption:
        "Your site in the colour you picked, with the crest and the text colour chosen for contrast.",
      alt: "Preview of your academy site in the colour you picked",
      mock: { site: SITE },
    },
    {
      _type: "wlSurfaces",
      _key: "surfaces",
      anchor: "where",
      eyebrow: "Where families meet you",
      title: "Your name in the browser, the inbox and the app",
      titleMark: "app",
      lede: "Set your brand once in Academorix. The website, the family app, every email and every invoice follow it.",
      tiles: [
        {
          key: "website",
          caption: "Your website on your own address, with no Powered by Academorix.",
          alt: "Elite Sports Academy's website on join.elitesports.example in its blue, with programmes and fees",
        },
        {
          key: "app",
          caption: "The family app in your crest and colours once they sign in.",
          alt: "The family app home screen in the academy's blue: the next session and November fees to pay",
        },
        {
          key: "email",
          caption: "Emails from your own address; replies still reach you.",
          alt: "An invoice email from news@mail.elitesports.example with the academy's crest and colour",
        },
        {
          key: "invoice",
          caption: "Invoices and receipts with your crest and your name only.",
          alt: "An invoice PDF with the academy's crest, a coloured rule and its own name in the footer",
        },
      ],
      mock: { site: SITE, email: EMAIL, invoice: INVOICE, app: APP },
    },
    {
      _type: "featureGrid",
      _key: "what-stays",
      anchor: "what-stays",
      tone: "muted",
      columns: 4,
      eyebrow: "Said plainly",
      title: "What stays Academorix, and why",
      lede: "A few things keep our name on purpose. Each one protects your families or keeps their money safe.",
      items: [
        {
          icon: "lock",
          title: "Signing in",
          body: "Everyone signs in at auth.academorix.com, then returns to your address. One sign-in place keeps passkeys and two-step sign-in working and makes a fake sign-in page easier to spot.",
        },
        {
          icon: "card",
          title: "Paying online",
          body: "Card details are typed into the payment provider's own secure form. Your academy's name and the invoice sit beside it.",
        },
        {
          icon: "phone",
          title: "The shared app",
          body: "Without a branded store app, families install the Academorix app from the stores. It turns into yours as soon as they find your academy.",
        },
        {
          icon: "comments",
          title: "Texts before approval",
          body: "Until the regulator approves your SMS sender name, texts show your provider's shared sender.",
        },
      ],
    },
    {
      _type: "wlApps",
      _key: "apps",
      anchor: "apps",
      eyebrow: "Apps",
      title: "Your brand, one app at a time",
      titleMark: "time",
      lede: "Each part of your brand is an app with one price, added once in Apps. Higher plans include more of them. Prices are a month, in UAE dirhams, before VAT, and each is published before it goes on sale.",
      items: [
        {
          key: "own_domain",
          icon: "globe",
          available: "Available",
          title: "Own domain",
          body: "Put the console and your family sign-up page on an address you own. Two records, checked for you.",
          ...terms("own_domain"),
        },
        {
          key: "white_label",
          icon: "flag",
          status: "coming",
          title: "White label",
          body: "Removes Powered by Academorix from your site, sign-in page, emails, invoices and check-in screen, and brings your own fonts.",
          ...terms("white_label"),
        },
        {
          key: "email_sender",
          icon: "mail",
          status: "coming",
          title: "Own email sender",
          body: "Emails leave from an address at your domain, and replies still reach you. Four records, checked for you.",
          ...terms("email_sender"),
        },
        {
          key: "branded_app",
          icon: "phone",
          status: "coming",
          title: "Branded store app",
          body: "A separate app with your name, icon and store page, under your own Apple and Google accounts.",
          ...terms("branded_app"),
        },
      ],
      table: {
        caption: "Brand apps by plan",
        corner: "By plan",
        columns: ACADEMY_PLAN_IDS.map(NAME),
        rows: [
          row("Crest, colours and name", "basic_look"),
          row("Own domain", "own_domain"),
          row("White label", "white_label"),
          row("Own email sender", "email_sender"),
          row("Branded store app", "branded_app"),
        ],
      },
      note: [
        "The branded store app also needs Apple and Google developer accounts in your academy's name.",
        PLAN_PRICES,
      ]
        .filter(Boolean)
        .join(" "),
      link: { label: "See every add-on", href: "/pricing#add-ons" },
    },
    {
      _type: "faq",
      _key: "questions",
      anchor: "questions",
      eyebrow: "White label questions",
      title: "What academies ask",
      structuredData: true,
      items: [
        {
          q: "What shows our brand on every plan?",
          a: "Your crest, colours and academy name, on every plan: on your website, in the family app once a family finds your academy, in emails and on invoices. White label, when it arrives, also takes Powered by Academorix off them.",
        },
        {
          q: "Can we use our own web address?",
          a: `Yes. Put the console and your family sign-up page on an address you own: you add two records where you manage your domain, we check them for you and tell you when it is live, and the secure certificate renews by itself. ${terms("own_domain").lead}.${terms("own_domain").facts.length ? ` ${terms("own_domain").facts.join(". ")}.` : ""}`,
        },
        {
          q: "Why do families still sign in at auth.academorix.com?",
          a: "One sign-in place keeps passkeys and two-step sign-in working for every academy and makes a fake sign-in page easier to spot. Families come straight back to your address afterwards.",
        },
        {
          q: "Do families need a different app?",
          a: "No. Families install the Academorix app from the App Store or Google Play and type your academy's address; from then on it shows your crest and colours. A separate app with your own name, icon and store page is coming as the branded store app, and needs Apple and Google developer accounts in your academy's name.",
        },
        {
          q: "Will emails come from our own address?",
          a: "Today emails to families come from your academy's name via Academorix, and replies reach you. With the own email sender, which is coming, they leave from an address at your domain. If one of its records is removed, sending moves back to Academorix at once, so nothing is lost.",
        },
        {
          q: "Does our brand work in Arabic?",
          a: "Yes. Every look works in English and Arabic, right to left included, and follows each visitor's light or dark setting.",
        },
        {
          q: "Where is our families' data kept?",
          a: "Personal data is stored in the UAE. AI processing in the EU or US is the one exception.",
        },
        {
          q: "Can we try it before we pay?",
          a: `Yes. Start a ${TRIAL_DAYS}-day free trial on ${NAME(TRIAL_PLAN)}, with no card, and set your crest and colours in Brand settings. Your own domain can be connected once you choose a plan.`,
        },
      ],
    },
    {
      _type: "cta",
      _key: "cta",
      title: "See your academy in your own colours",
      body: "In a demo we load your crest and colours onto a practice academy and show you every place families will see them.",
      primary: { label: "Book a demo", href: DEMO_HREF, variant: "primary" },
      secondary: { label: TRIAL_LABEL, href: START_TRIAL_HREF },
    },
  ],
};

export const DOCS: AnyDoc[] = [WHITE_LABEL];
