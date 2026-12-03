/**
 * Documents of the "founding" area in the 2026-11 redesign (part of the local snapshot, the seed of
 * the Sanity dataset). A document here with the same type and slug as an earlier one replaces it.
 *
 * `/founding` is new (boards LandFoundingP1 to P4): the founding academies offer, what founding
 * academies get, the plain terms, the application, questions and the demo band. Its hero section
 * also holds the words of the home page's announcement bar and the pricing page's callout.
 *
 * The offer (owner, 23 Nov 2026, ACA-2135; scope of 23 Nov afternoon): {months} months free on
 * {plan} for the first {places} academies to sign up, automatic and with no card; then the {plan}
 * list price, with a card asked for {noticeDays} days before the first charge (without one, nothing
 * is charged and the academy turns read-only). No closing date. The application form stays for an
 * academy that would rather be set up with us (an invitation carrying the offer). Every "Start"
 * link here is the console sign-up: while sign-up is by invitation only (the Ops setting), the
 * site turns it into "Book a demo" (`src/functions/website/signup-gate.function.ts`).
 *
 * No number is typed here: `{list}`, `{months}`, `{places}`, `{noticeDays}` and the rest are filled
 * from the offer's Ops settings (the website catalogue) over the code's defaults and the price book
 * (`src/components/land/sections/founding/offer.ts`). Places left are never shown until the server
 * can return them.
 */
import {
  ACADEMY_PLANS,
  FOUNDING_OFFER_DEFAULTS,
  FOUNDING_OFFER_KEY,
} from "../../../../../functions/marketing/plan-facts.function";

import { DEMO_HREF, START_TRIAL_HREF } from "../../../../../functions/marketing/site.function";
import type { AnyDoc, PageDoc } from "../../schema";
import { TRIAL_DAYS_TOKEN, planValue } from "../../../prices/plan-tokens.constant";

/** The offer's default terms for the few words no component fills (meta description, alt text). */
const OFFER = FOUNDING_OFFER_DEFAULTS;
const PLAN = ACADEMY_PLANS[OFFER.plan].name;
/** The founding offer's terms as plan-value tokens (places, free months, days of notice). */
const OFFER_TERM = (term: "max_grants" | "lock_months" | "notice_days") =>
  planValue(`founding.${FOUNDING_OFFER_KEY}.${term}`);
const TRIAL_LABEL = `Start ${TRIAL_DAYS_TOKEN}-day free trial`;

const FOUNDING: PageDoc = {
  _type: "page",
  _id: "page.founding",
  slug: "founding",
  path: "/founding",
  title: "Founding academies",
  seo: {
    title: "Founding academies",
    description: `Be one of our first ${OFFER_TERM("max_grants")} academies: ${OFFER_TERM("lock_months")} months free on ${PLAN}, no card needed. Then the ${PLAN} list price; we ask for a card ${OFFER_TERM("notice_days")} days before the first charge.`,
  },
  sections: [
    {
      _type: "foundingHero",
      _key: "offer",
      anchor: "offer",
      eyebrow: "Founding academies",
      title: "Be one of our first {places} academies",
      titleMark: "academies",
      body: "Run your academy on Academorix from the start, with {months} months of the {plan} plan free.",
      placesChip: "{places} places",
      points: [
        "{months} months of {plan} free, with nothing charged until then",
        "Then the {plan} list price, with {noticeDays} days' notice before the first charge",
        "At most {places} academies: the first to sign up",
      ],
      links: [
        { label: "Read the plain terms", href: "#terms" },
        { label: "Compare the plans", href: "/pricing" },
      ],
      card: {
        badge: "Founding offer",
        free: "months free on {plan}",
        after: "Then {list} a month, excluding VAT",
        terms: [
          {
            icon: "clock",
            label: "Free for",
            value: "{months} months from the day you create your academy",
          },
          { icon: "tag", label: "Then", value: "{list} a month, monthly or yearly" },
          { icon: "calendar", label: "Notice", value: "{noticeDays} days before the first charge" },
          { icon: "mail", label: "Joining", value: "Sign up, no card needed" },
        ],
        placesLeft: "{left} of {places} places left",
        placesSource: "Counted by our system",
        apply: { label: "Start as a founding academy", href: START_TRIAL_HREF },
        note: "No card needed. We ask for one {noticeDays} days before the first charge.",
      },
      // Places and adult staff only: never a realistic photo of a child (ACA-2814).
      photos: [
        { photo: "img-175", caption: "Evening session" },
        { photo: "img-068", caption: "Swim school lanes" },
        { photo: "img-047", caption: "Front desk" },
      ],
      photosLabel: "Academies like yours",
      closed: {
        chip: "Closed",
        full: {
          title: "All {places} founding places are taken",
          titleMark: "taken",
          body: "Thank you to the academies that joined. New academies start with the free trial, and {plan} is at its list price of {list} a month.",
          invitedTitle: "Already invited?",
          invitedBody:
            "An invitation you received before the places ran out still works. Create your academy from it as usual.",
          invitedNote: "Founding academies keep their {months} free months in full.",
        },
        actions: [
          { label: "Book a demo", href: DEMO_HREF, variant: "primary" },
          { label: "See pricing", href: "/pricing", variant: "tertiary" },
        ],
      },
      bar: {
        chip: "Founding",
        text: "Founding academies: {months} months free on {plan}, no card needed.",
        placesLeft: "{left} places left.",
        link: { label: "See the offer", href: "/founding" },
        label: "Announcement",
        dismiss: "Dismiss the founding academies announcement",
      },
      callout: {
        chip: "Founding",
        title: "{months} months free on {plan}",
        body: "No card needed, then the list price with {noticeDays} days' notice.",
        placesLeft: "{left} places left.",
        link: { label: "See the offer", href: "/founding" },
      },
    },
    {
      _type: "foundingBenefits",
      _key: "get",
      anchor: "what-you-get",
      tone: "muted",
      eyebrow: "What you get",
      title: "What founding academies get",
      lede: "Only what we can promise today. Nothing here depends on features still to come.",
      items: [
        {
          icon: "tag",
          title: "{months} months of {plan} free",
          body: "Nothing is charged during the free months. Then {plan} is at its list price of {list} a month. Prices exclude VAT.",
        },
        {
          icon: "layers",
          title: "The whole {plan} plan",
          body: "{athletes} athletes, {branches} branches, {staff} staff logins, {credits} AI credits a month, {storage} GB of storage and chat support.",
        },
        {
          icon: "mail",
          title: "No card to start",
          body: "Create your academy and, while places remain, it is a founding academy at once. No invitation, no code to type.",
        },
        {
          icon: "clock",
          title: "A card only before the first charge",
          body: "We ask for a card {noticeDays} days before your free months end. Without one, nothing is charged: the academy turns read-only until you choose a plan.",
        },
        {
          icon: "wallet",
          title: "Then monthly or yearly",
          body: "After the free months, {plan} is billed at its list price in your currency, monthly or yearly. Yearly billing keeps its {freeMonths} months free.",
        },
        {
          icon: "shield",
          title: "Your data in Milan, Italy",
          body: "Your academy's records, files and backups are hosted on Amazon Web Services in Milan, Italy, like every academy's. We give academies at least 14 days' written notice before a planned move to another location, naming the location and the date. If an outage or the impairment of a region forces a move, we tell them in writing within 72 hours after the move starts, naming the location and the reason.",
          hostingFlag: true,
        },
      ],
      shot: {
        frame: "browser",
        src: "/shots/founding/plan-step.webp",
        width: 1600,
        height: 1234,
        url: "console.academorix.com",
        tray: true,
        bar: "none",
        alt: `The plan step in set-up: ${PLAN} with your founding offer, ${OFFER_TERM("lock_months")} months free before the first charge`,
        caption:
          "The plan step shows your free months as soon as you create your academy, before you pay anything.",
      },
    },
    {
      _type: "foundingTerms",
      _key: "terms",
      anchor: "terms",
      eyebrow: "The plain terms",
      title: "No small print",
      lede: "Everything that applies to the founding offer, in one list. It is the same list our system enforces.",
      rows: [
        {
          icon: "tag",
          label: "Price",
          value: "Free.",
          body: "Nothing is charged for the {plan} plan during the free months.",
        },
        {
          icon: "clock",
          label: "How long",
          value: "{months} months",
          body: "from the day you create your academy.",
        },
        {
          icon: "calendar",
          label: "After {months} months",
          value: "{plan} moves to its list price of {list} a month.",
          body: "Prices exclude VAT. We ask for a card {noticeDays} days before the first charge. Without one, nothing is charged and the academy turns read-only.",
        },
        {
          icon: "wallet",
          label: "Billing",
          value: "Monthly or yearly.",
          body: "You choose after the free months. Yearly billing keeps its {freeMonths} months free.",
        },
        {
          icon: "layers",
          label: "Plan",
          value: "The offer covers {plan} only.",
          body: "Starter, Business and Enterprise stay at their list prices.",
        },
        {
          icon: "persons",
          label: "Places",
          value: "At most {places} academies.",
          body: "The first academies to sign up take them. Open invitations from our team count as places too.",
        },
        {
          icon: "clock",
          label: "Closing date",
          value: "None.",
          body: "New academies are founding academies while places remain.",
        },
        {
          icon: "mail",
          label: "How to join",
          value: "Sign up.",
          body: "Create your academy with no card. While places remain, it is a founding academy at once.",
        },
      ],
    },
    {
      _type: "foundingApply",
      _key: "apply",
      anchor: "apply",
      eyebrow: "Apply",
      title: "Apply to be a founding academy",
      titleMark: "academy",
      lede: "Tell us about your academy. It takes two minutes, and applying commits you to nothing.",
      nextTitle: "What happens next",
      next: [
        "Someone from the team reads your application.",
        "If there is a place, we email you an invitation with the founding offer on it.",
        "You create your academy from the invitation, with no card.",
        "Your {months} free months start the day you create your academy.",
      ],
      notice: "If the places run out before we reply, we tell you by email.",
      noticePlaces: "{left} of {places} places left.",
      trialPrompt: "Not ready to apply?",
      trial: { label: TRIAL_LABEL, href: START_TRIAL_HREF },
      form: {
        title: "Your academy",
        size: "Athletes today",
        sportsHint: "(choose all that apply)",
        sports: [
          "football",
          "swimming",
          "tennis",
          "basketball",
          "karate",
          "gymnastics",
          "athletics",
        ],
        today: "What do you use today?",
        todayOptions: [
          { id: "spreadsheets", label: "Spreadsheets and messaging apps" },
          { id: "other-system", label: "Another academy system" },
          { id: "paper", label: "Paper" },
          { id: "opening", label: "Nothing yet, we are opening" },
        ],
        whyNow: "Why now?",
        whyNowPlaceholder: "For example: opening a second branch in January",
        whyNowHint: "Up to {max} characters.",
        optional: "(optional)",
        consent: "Academorix may contact me about the founding offer. No newsletters unless I ask.",
        consentError: "We need your permission to contact you about the founding offer.",
        submit: "Send application",
        submitNote: "You will get an email with your reference.",
        privacyNote:
          "Your application reaches our team as a request in our own system, hosted on Amazon Web Services in Milan, Italy. We use it only to reply about the founding offer. Read the {link}.",
        privacy: { label: "privacy notice", href: "/legal/privacy" },
        close: "Close",
        noMatches: "No matches for “{query}”",
        clearSearch: "Clear search",
      },
      success: {
        chip: "Application received",
        reference: "Reference {ref}",
        title: "Thanks, we have your application",
        titleMark: "application",
        body: "We sent a copy to {email}. If there is a place, your invitation comes from the same address.",
        next: [
          "Someone from the team reads your application.",
          "If there is a place, we email you an invitation with the founding offer on it.",
        ],
        link: { label: "Explore the product", href: "/product" },
      },
    },
    {
      _type: "foundingFaq",
      _key: "faq",
      anchor: "questions",
      tone: "muted",
      eyebrow: "Questions",
      title: "Before you apply",
      help: "Something else?",
      helpLink: { label: "Write to us", href: "/contact" },
      structuredData: true,
      items: [
        {
          q: "What happens after the {months} months?",
          a: "Your academy moves to {plan} at its list price of {list} a month. We ask you for a card {noticeDays} days before the first charge. Without one, nothing is charged and the academy turns read-only until you choose a plan.",
        },
        {
          q: "Can I pay yearly?",
          a: "Yes, after the free months. You choose monthly or yearly billing at the list price, and yearly billing keeps its {freeMonths} months free.",
        },
        {
          q: "Does the offer cover another plan?",
          a: "No. The free months are for {plan} only. Starter, Business and Enterprise stay at their list prices, and the offer applies only while you are on {plan} within your {months} months.",
        },
        {
          q: "We bill in another currency. Does the offer apply?",
          a: "Yes. The free months are the same in every currency we bill. After them, {plan} is charged at its list price in your currency.",
        },
        {
          q: "What if all {places} places are taken?",
          a: "Then this page says so, and new academies start with the {trialDays}-day free trial at the list price. Founding academies keep their free months in full.",
        },
        {
          q: "Do I need a card to start?",
          a: "No. Your academy is a founding academy from the day you create it, with no card. We ask for one {noticeDays} days before the first charge.",
        },
      ],
    },
    {
      _type: "cta",
      _key: "demo",
      eyebrow: "Founding academies",
      title: "Rather see it first?",
      body: "Book a 30-minute demo with our team, or create your academy now: while places remain, it is a founding academy.",
      primary: { label: "Book a demo", href: DEMO_HREF, variant: "primary" },
      secondary: { label: TRIAL_LABEL, href: START_TRIAL_HREF },
      fine: "The trial needs no card. Prices exclude VAT; VAT is added where the law requires it.",
    },
  ],
};

export const DOCS: AnyDoc[] = [FOUNDING];
