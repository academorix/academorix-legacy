/**
 * Documents of the "white-label" area in the 2026-11 redesign (part of the local snapshot, the seed of
 * the Sanity dataset): the page `/white-label`, "Branding and white label" (board LandWhiteLabelP1 to
 * P3, canvas v43; the colour preview from LandWhiteLabelMotionP2 in its settled state). The page is
 * new: no earlier document had this slug.
 *
 * Numbers come from code. Which plan includes a brand add-on, what it costs on the others and the
 * plan it needs are read from the price book (`@academorix/domain` `ADD_ONS`) and formatted from
 * integer minor units; the trial from `TRIAL_*`. Screens are captured from the board
 * (`scripts/land-shot.mjs`) and drawn live by the kit's `<Shot>`.
 */
import {
  ACADEMY_PLAN_IDS,
  ACADEMY_PLANS,
  ADD_ONS,
  TRIAL_DAYS,
  currencyExponent,
  type AcademyPlanId,
  type AddOnId,
} from "@academorix/domain";

import { DEMO_HREF, START_TRIAL_HREF } from "../../../site";
import type { AnyDoc, PageDoc, ProductShot, WlCell, WlMock } from "../../schema";

/* ─── Price book reads ──────────────────────────────────────────────────────────────────── */

const NAME = (plan: AcademyPlanId) => ACADEMY_PLANS[plan].name;

const andList = (names: string[]): string =>
  names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

/** "AED 29.00": the currency's code and every decimal it is charged in, as the pricing boards
 *  print prices (the shared `formatMoney` drops whole decimals). */
const aed = (minor: number) => {
  const exp = currencyExponent("AED");
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "AED",
    currencyDisplay: "code",
    minimumFractionDigits: exp,
    maximumFractionDigits: exp,
  }).format(minor / 10 ** exp);
};

const plansWhere = (id: AddOnId, kind: "included" | "price" | "not_sold"): AcademyPlanId[] =>
  ACADEMY_PLAN_IDS.filter((p: AcademyPlanId) => ADD_ONS[id].perPlan[p].kind === kind);

/** The monthly amount on a plan where the add-on is sold (minor units), else null. */
const amountOn = (id: AddOnId, plan: AcademyPlanId): number | null => {
  const on = ADD_ONS[id].perPlan[plan];
  return on.kind === "price" ? on.amount.AED : null;
};

/** The one-off set-up amount, where the add-on has one (minor units), else null. */
const setupOf = (id: AddOnId): number | null => {
  for (const p of ACADEMY_PLAN_IDS) {
    const on = ADD_ONS[id].perPlan[p];
    if (on.kind === "price" && on.setup) return on.setup.AED;
  }
  return null;
};

/** "AED 149.00 a month on Starter and Pro, included on Business and Enterprise". */
function priceLine(id: AddOnId): string {
  const sold = plansWhere(id, "price");
  const included = plansWhere(id, "included");
  const amounts = new Set(sold.map((p) => amountOn(id, p)));
  const parts: string[] = [];
  if (sold.length && amounts.size === 1) {
    const value = aed(amountOn(id, sold[0]!)!);
    parts.push(
      sold.length === ACADEMY_PLAN_IDS.length
        ? `${value} a month on every plan`
        : `${value} a month on ${andList(sold.map(NAME))}`,
    );
  } else {
    for (const p of sold) parts.push(`${aed(amountOn(id, p)!)} a month on ${NAME(p)}`);
  }
  if (included.length) parts.push(`included on ${andList(included.map(NAME))}`);
  return parts.join(", ");
}

/** "AED 299.00 a month from Pro. Included on Business and Enterprise." */
function fromLine(id: AddOnId): string {
  const def = ADD_ONS[id];
  const sold = plansWhere(id, "price");
  const included = plansWhere(id, "included");
  const first = sold[0];
  const lead = first
    ? `${aed(amountOn(id, first)!)} a month ${first === def.minimumPlan ? "from" : "on"} ${NAME(first)}.`
    : "";
  const inc = included.length ? ` Included on ${andList(included.map(NAME))}.` : "";
  return `${lead}${inc}`.trim();
}

/** The branded store app's terms: from its minimum plan, billed yearly, with the set-up fee. */
function brandedAppLine(): string {
  const id: AddOnId = "branded_app";
  const [first, ...rest] = plansWhere(id, "price");
  if (!first) return "";
  const setup = setupOf(id);
  const yearly = ADD_ONS[id].billing === "year" ? " billed yearly" : "";
  const lead = `From ${NAME(first)}: ${aed(amountOn(id, first)!)} a month${yearly}${setup ? `, plus ${aed(setup)} to set up` : ""}.`;
  const more = rest.map((p) => `${aed(amountOn(id, p)!)} a month on ${NAME(p)}.`).join(" ");
  return [lead, more].filter(Boolean).join(" ");
}

/** How a brand add-on stands on one plan: a tick and a word, a dash and the plan it needs, a price. */
function cell(id: AddOnId, plan: AcademyPlanId): WlCell {
  const def = ADD_ONS[id];
  const on = def.perPlan[plan];
  switch (on.kind) {
    case "included":
      return { text: "Included", kind: "yes" };
    case "price":
      return { text: aed(on.amount.AED), kind: "price" };
    case "contract":
      return { text: "By contract", kind: "price" };
    case "not_sold":
      return def.freeSubstitute
        ? { text: "Free", kind: "yes" }
        : def.minimumPlan
          ? { text: `Needs ${NAME(def.minimumPlan)}`, kind: "no" }
          : { text: "Not available", kind: "no" };
  }
}

const row = (feature: string, id: AddOnId, status?: "coming") => ({
  feature,
  ...(status ? { status } : {}),
  cells: ACADEMY_PLAN_IDS.map((p: AcademyPlanId) => cell(id, p)),
});

const BRANDED_SETUP = setupOf("branded_app");

const TRIAL_LABEL = `Start ${TRIAL_DAYS}-day free trial`;

/* ─── The fictional academy in the colour preview ───────────────────────────────────────── */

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
      price: "AED 450.00",
      per: "a month",
      link: "Book a trial",
    },
    {
      sport: "Swimming",
      title: "Swim Level 2",
      meta: "Ages 6 to 9 · Sat",
      price: "AED 380.00",
      per: "a month",
      link: "Book a trial",
    },
    {
      sport: "Tennis",
      title: "Junior Tennis Group",
      meta: "Ages 9 to 12 · Tue and Thu",
      price: "AED 520.00",
      per: "a month",
      link: "Book a trial",
    },
  ],
  priceNote: "Prices include VAT.",
  footer: "© 2026 Elite Sports Academy · Privacy · Terms",
  powered: "Powered by Academorix",
};

/* ─── The page ──────────────────────────────────────────────────────────────────────────── */

/** One family app in three academies' brands (board LandWhiteLabelP1, the hero). */
const heroShot = (name: string, url: string, alt: string): ProductShot => ({
  frame: "window",
  src: `/shots/white-label/${name}.webp`,
  width: 1128,
  height: 1563,
  theme: "light",
  url,
  alt,
  flush: ["b"],
});

const WHITE_LABEL: PageDoc = {
  _type: "page",
  _id: "page.white-label",
  slug: "white-label",
  path: "/white-label",
  title: "Branding and white label",
  seo: {
    title: "Branding and white label: your academy's name on everything",
    description:
      "Your crest and colours on every plan, and your own web address, email sender and app with no Powered by Academorix. What stays Academorix and why, and each brand add-on by plan.",
  },
  sections: [
    {
      _type: "wlHero",
      _key: "hero",
      eyebrow: "White label",
      title: "Your academy's name on everything",
      titleMark: "everything",
      body: "Your own web address, your own email sender and your own app, with no Powered by Academorix. Families see your academy. Academorix stays in the background, except in the few places where it keeps them safe.",
      action: { label: "See the prices", href: "#prices" },
      link: { label: "Compare plans", href: "/pricing" },
      status: "coming",
      statusNote:
        "Your own domain works today. White label, the own email sender and the branded store app are on the way.",
      shots: [
        heroShot(
          "hero-elite",
          "portal.elitesports.example",
          "The family app for Elite Sports Academy: next session Tomorrow, 17:00, U12 Girls, Pitch 2, and an open invoice of AED 450.00, in Elite Sports Academy's own colours",
        ),
        heroShot(
          "hero-marina",
          "app.marinaswim.example",
          "The family app for Marina Swim School: next session Saturday, 09:30, Level 3, Lane 4, and an open invoice of AED 380.00, in Marina Swim School's own colours",
        ),
        heroShot(
          "hero-desert",
          "my.desertkarate.example",
          "The family app for Desert Karate Club: next session Monday, 18:00, Brown belts, Dojo A, and an open invoice of AED 300.00, in Desert Karate Club's own colours",
        ),
      ],
      caption:
        "One family app, three academies: each shows its own crest, name, colours and address. Sample academies.",
    },
    {
      _type: "wlPlaces",
      _key: "places",
      anchor: "academy-look",
      eyebrow: "Where families meet you",
      title: "Your name in the browser, the inbox and the app",
      rows: [
        {
          eyebrow: "In the browser",
          title: "An address you own",
          body: "Put the console and your family sign-up page on your own domain. Add two records where you manage your domain, and we take it from there.",
          checks: [
            "We check every 10 minutes for 3 days and tell you when it is live",
            "The secure certificate renews by itself",
            priceLine("own_domain"),
          ],
          shot: {
            frame: "browser",
            src: "/shots/white-label/domains.webp",
            width: 1600,
            height: 961,
            theme: "light",
            url: "app.academorix.com",
            bar: "none",
            tray: true,
            flush: ["r", "b"],
            alt: "Your own web address in the console: portal.elitesports.example waiting for DNS with its two records, and join.elitesports.example verified and live",
            caption: "Each address shows its records and where it stands, from added to live.",
          },
        },
        {
          anchor: "own-email-sender",
          eyebrow: "In the inbox",
          title: "Emails from your own domain",
          body: "Today families see your academy's name via Academorix. With your own email sender, emails leave from an address at your domain, and replies still reach you.",
          checks: [
            "Four records, checked for you",
            "If a record is removed, sending moves back to Academorix at once, so nothing is lost",
            priceLine("email_sender"),
          ],
          status: "coming",
          shot: {
            frame: "window",
            src: "/shots/white-label/email-sender.webp",
            width: 1600,
            height: 1184,
            theme: "light",
            status: "coming",
            tray: true,
            flush: ["r", "b"],
            alt: "Own email sender in the console: mail.elitesports.example with two of four records found, and what families see before and after it is verified",
            caption: "Until every record is found, emails keep going via Academorix.",
          },
        },
        {
          eyebrow: "On the phone",
          title: "One app that turns into yours",
          body: "Families install the Academorix app and find your academy by its address. From there it opens in your crest and colours, and a member of two academies switches between them.",
          checks: [
            "Your crest and name before anyone signs in",
            "Your colours on every screen once they are in",
          ],
          card: {
            title: "Your own app in the stores",
            status: "coming",
            body: `A separate build with your academy's name, icon and store page, under your own Apple and Google accounts. ${brandedAppLine()}`.trim(),
          },
          shot: {
            frame: "phone",
            src: "/shots/white-label/find-academy.webp",
            width: 1056,
            height: 2280,
            theme: "light",
            crop: 0.66,
            alt: "The Academorix app on a phone: Find your academy, with elite.academorix.com typed and Elite Sports Academy found, powered by Academorix",
            caption: "Today: one Academorix app, branded at sign-in.",
          },
          lift: {
            name: "Elite Sports Academy",
            initial: "E",
            note: "Found at elite.academorix.com",
            alt: "Elite Sports Academy found, powered by Academorix",
          },
        },
      ],
    },
    {
      _type: "wlKit",
      _key: "kit",
      anchor: "brand-kit",
      eyebrow: "Brand kit",
      title: "Set your brand once, use it everywhere",
      lede: "Upload your crest, pick your colours and Academorix checks the contrast. The family app, the sign-in page, emails, invoices and your website all pick them up.",
      items: [
        "Crest and academy name on every screen families see",
        "Your colours, checked for readable contrast",
        "English, Arabic and Russian wording, right to left included",
        "The same look on invoices, emails and the website",
      ],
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
      _type: "wlRemove",
      _key: "white-label",
      anchor: "white-label",
      tone: "muted",
      eyebrow: "White label",
      status: "coming",
      title: "No Powered by Academorix",
      lede: "Your crest, colours and name show on every plan. White label also removes our name from the places families and staff see, and brings your own fonts.",
      price: fromLine("white_label"),
      table: {
        caption: "Where white label removes Powered by Academorix",
        corner: "Where",
        every: "Every plan",
        with: "With white label",
        everyCell: "Powered by Academorix",
        withCell: "Your name only",
        rows: [
          "Your academy website and widgets",
          "The sign-in page",
          "The console's side rail",
          "Invitation and notice emails",
          "Invoice and receipt PDFs",
          "The check-in screen at reception",
        ],
      },
    },
    {
      _type: "featureGrid",
      _key: "what-stays",
      anchor: "what-stays",
      tone: "night",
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
      _key: "prices",
      anchor: "prices",
      eyebrow: "Prices",
      title: "Your brand, by plan",
      lede: "A month, in UAE dirhams, no VAT charged. Each add-on has one price, bought once in Apps.",
      link: { label: "See every add-on", href: "/pricing/add-ons" },
      table: {
        caption: "Brand add-ons by plan",
        columns: ACADEMY_PLAN_IDS.map(NAME),
        rows: [
          row("Crest, colours and name", "basic_look"),
          row("Your own domain", "own_domain"),
          row("White label", "white_label", "coming"),
          row("Own email sender", "email_sender", "coming"),
          row("SMS sender name, through your own provider", "sms_sender_ae"),
          row(
            ADD_ONS.branded_app.billing === "year"
              ? "Branded store app, billed yearly"
              : "Branded store app",
            "branded_app",
            "coming",
          ),
        ],
      },
      note: `The branded store app also${BRANDED_SETUP ? ` costs ${aed(BRANDED_SETUP)} once to set up, and` : ""} needs Apple and Google developer accounts in your academy's name.`,
    },
    { _type: "wlNext", _key: "next", anchor: "keep-exploring" },
    {
      _type: "cta",
      _key: "cta",
      eyebrow: "Branding and white label",
      title: "See your academy in your own colours",
      body: "In a demo we load your crest and colours onto a practice academy and show you every place families will see them.",
      primary: { label: "Book a demo", href: DEMO_HREF, variant: "primary" },
      secondary: { label: TRIAL_LABEL, href: START_TRIAL_HREF },
      fine: "The trial needs no card. No VAT on Academorix prices.",
    },
  ],
};

export const DOCS: AnyDoc[] = [WHITE_LABEL];
