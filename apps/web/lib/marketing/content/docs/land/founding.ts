/**
 * Documents of the "founding" area in the 2026-11 redesign (part of the local snapshot, the seed of
 * the Sanity dataset). A document here with the same type and slug as an earlier one replaces it.
 *
 * `/founding` is new (boards LandFoundingP1 to P4): the founding academies offer, what founding
 * academies get, the plain terms, the application, questions and the demo band. Its hero section
 * also holds the words of the home page's announcement bar and the pricing page's callout.
 *
 * The offer (owner, 23 Nov 2026, ACA-2135): {months} months free on {plan} for up to {places}
 * founding academies, by invitation; then the {plan} list price, with {noticeDays} days' notice
 * before the first charge. Nothing is charged during the free months and there is no closing date.
 *
 * No number is typed here: `{list}`, `{months}`, `{places}`, `{noticeDays}` and the rest are filled
 * from the offer's Ops settings (the website catalogue) over the code's defaults and the price book
 * (`components/land/sections/founding/offer.ts`). Places left are never shown until the server
 * can return them.
 */
import { ACADEMY_PLANS, FOUNDING_OFFER_DEFAULTS, TRIAL_DAYS } from "@academorix/domain";

import { DEMO_HREF, START_TRIAL_HREF } from "../../../site";
import type { AnyDoc, PageDoc } from "../../schema";

/** The offer's default terms for the few words no component fills (meta description, alt text). */
const OFFER = FOUNDING_OFFER_DEFAULTS;
const PLAN = ACADEMY_PLANS[OFFER.plan].name;
const TRIAL_LABEL = `Start ${TRIAL_DAYS}-day free trial`;

const FOUNDING: PageDoc = {
  _type: "page",
  _id: "page.founding",
  slug: "founding",
  path: "/founding",
  title: "Founding academies",
  seo: {
    title: "Founding academies",
    description: `Be one of our first ${OFFER.maxGrants} academies: ${OFFER.lockMonths} months free on ${PLAN}, by invitation. Then the ${PLAN} list price, with ${OFFER.noticeDays} days' notice before the first charge.`,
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
        "At most {places} academies, by invitation only",
      ],
      links: [
        { label: "Read the plain terms", href: "#terms" },
        { label: "Compare the plans", href: "/pricing" },
      ],
      card: {
        badge: "Founding offer",
        free: "months free on {plan}",
        after: "Then {list} a month, no VAT charged",
        terms: [
          {
            icon: "clock",
            label: "Free for",
            value: "{months} months from the day you create your academy",
          },
          { icon: "tag", label: "Then", value: "{list} a month, monthly or yearly" },
          { icon: "calendar", label: "Notice", value: "{noticeDays} days before the first charge" },
          { icon: "mail", label: "Joining", value: "By invitation only" },
        ],
        placesLeft: "{left} of {places} places left",
        placesSource: "Counted by our system",
        apply: { label: "Apply to be a founding academy", href: "#apply" },
        note: "Starts with the {trialDays}-day free trial. No card needed.",
      },
      photos: [
        { photo: "img-131", caption: "Evening session" },
        { photo: "img-012", caption: "Swim school lanes" },
        { photo: "img-032", caption: "Indoor court" },
      ],
      photosLabel: "Academies like yours",
      closed: {
        chip: "Closed",
        full: {
          title: "All {places} founding places are taken",
          titleMark: "taken",
          body: "Thank you to the academies that joined. Applications are closed, and {plan} is at its list price of {list} a month.",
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
        text: "Founding academies: {months} months free on {plan}, by invitation.",
        placesLeft: "{left} places left.",
        link: { label: "See the offer", href: "/founding" },
        label: "Announcement",
        dismiss: "Dismiss the founding academies announcement",
      },
      callout: {
        chip: "Founding",
        title: "{months} months free on {plan}",
        body: "By invitation, then the list price with {noticeDays} days' notice.",
        placesLeft: "{left} places left.",
        link: { label: "Apply to be a founding academy", href: "/founding#apply" },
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
          body: "Nothing is charged during the free months. Then {plan} is at its list price of {list} a month. No VAT charged.",
        },
        {
          icon: "layers",
          title: "The whole {plan} plan",
          body: "{athletes} athletes, {branches} branches, {staff} staff logins, {credits} AI credits a month, {storage} GB of storage and chat support.",
        },
        {
          icon: "mail",
          title: "A personal invitation",
          body: "Our team sends your academy its own invitation with the offer already on it. No code to type.",
        },
        {
          icon: "clock",
          title: "{trialDays} days to try it first",
          body: "Start with the free trial and no card. You add a card when you subscribe, and the first charge comes only after your free months.",
        },
        {
          icon: "wallet",
          title: "Then monthly or yearly",
          body: "After the free months, {plan} is billed at its list price in your currency, monthly or yearly. Yearly billing keeps its {freeMonths} months free.",
        },
        {
          icon: "shield",
          title: "Your data in the UAE",
          body: "Your academy's records, files and backups are stored in the UAE, like every academy's.",
          uae: true,
        },
      ],
      shot: {
        frame: "browser",
        src: "/shots/founding/plan-step.webp",
        width: 1600,
        height: 1234,
        theme: "light",
        url: "app.academorix.com",
        tray: true,
        bar: "none",
        alt: `The plan step in set-up: ${PLAN} with your founding offer, ${OFFER.lockMonths} months free before the first charge`,
        caption:
          "Your invitation carries the offer, so the plan step shows your free months before you pay anything.",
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
          body: "from the day you create your academy with your invitation.",
        },
        {
          icon: "calendar",
          label: "After {months} months",
          value: "{plan} moves to its list price of {list} a month.",
          body: "No VAT charged. We email you {noticeDays} days before the first charge, so you can change plan or cancel first.",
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
          body: "Open invitations count as places until they are used.",
        },
        {
          icon: "clock",
          label: "Closing date",
          value: "None.",
          body: "We send invitations while places remain.",
        },
        {
          icon: "mail",
          label: "How to join",
          value: "By invitation only.",
          body: "Apply below. If there is a place, we send your invitation by email.",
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
        "You create your academy from the invitation and start the {trialDays}-day free trial.",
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
          "Your application reaches our team as a request in our own system, stored in the UAE. We use it only to reply about the founding offer. Read the {link}.",
        privacy: { label: "privacy notice", href: "/legal/privacy" },
        close: "Close",
        noMatches: "No matches for “{query}”",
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
          a: "Your academy moves to {plan} at its list price of {list} a month. We email you {noticeDays} days before the first charge, so you can change plan or cancel before then.",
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
          a: "Then applications close and this page says so. If your application is still open when that happens, we tell you by email. {plan} stays at its list price, and every plan still starts with the {trialDays}-day free trial.",
        },
        {
          q: "Do I need a card to start?",
          a: "No. You start with the {trialDays}-day free trial and no card. You add a card when you subscribe, and nothing is charged until your free months end.",
        },
      ],
    },
    {
      _type: "cta",
      _key: "demo",
      eyebrow: "Founding academies",
      title: "Rather see it first?",
      body: "Book a 30-minute demo with our team. If you would like a founding place, say so on the call.",
      primary: { label: "Book a demo", href: DEMO_HREF, variant: "primary" },
      secondary: { label: TRIAL_LABEL, href: START_TRIAL_HREF },
      fine: "The trial needs no card. No VAT on Academorix prices.",
    },
  ],
};

export const DOCS: AnyDoc[] = [FOUNDING];
