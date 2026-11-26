/**
 * Documents of the "founding" area in the 2026-11 redesign (part of the local snapshot, the seed of
 * the Sanity dataset). A document here with the same type and slug as an earlier one replaces it.
 *
 * `/founding` is new (boards LandFoundingP1 to P4): the founding academies offer, what founding
 * academies get, the plain terms, the application, questions and the demo band. Its hero section
 * also holds the words of the home page's announcement bar and the pricing page's callout.
 *
 * No number is typed here: `{price}`, `{list}`, `{months}`, `{places}`, `{date}` and the rest are
 * filled from the offer and the price book in `@academorix/domain`
 * (`components/land/sections/founding/offer.ts`). Places left are never shown until the server
 * can return them.
 */
import { FOUNDING_OFFERS, TRIAL_DAYS } from "../../../plan-facts";

import { DEMO_HREF, START_TRIAL_HREF } from "../../../site";
import type { AnyDoc, PageDoc } from "../../schema";

/** The offer's facts for the few words no component fills (meta description, button labels). */
const OFFER = FOUNDING_OFFERS.founding_2026;
const CLOSES = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "Asia/Dubai",
}).format(new Date(OFFER.grantableUntil));
const TRIAL_LABEL = `Start ${TRIAL_DAYS}-day free trial`;

const FOUNDING: PageDoc = {
  _type: "page",
  _id: "page.founding",
  slug: "founding",
  path: "/founding",
  title: "Founding academies",
  seo: {
    title: "Founding academies",
    description: `Be one of our first ${OFFER.maxGrants} academies: Pro at a founding price for ${OFFER.lockMonths} months, by invitation, until ${CLOSES}.`,
  },
  sections: [
    {
      _type: "foundingHero",
      _key: "offer",
      anchor: "offer",
      eyebrow: "Founding academies 2026",
      title: "Be one of our first {places} academies",
      titleMark: "academies",
      body: "Run your academy on Academorix from the start, on the {plan} plan at a founding price that stays the same for {months} months.",
      placesChip: "{places} places",
      points: [
        "{plan} for {price} a month instead of {list}, no VAT charged",
        "Price locked for {months} months, then list price with 30 days' notice",
        "At most {places} academies, invited until {date}",
      ],
      links: [
        { label: "Read the plain terms", href: "#terms" },
        { label: "Compare the plans", href: "/pricing" },
      ],
      card: {
        badge: "Founding price",
        perMonth: "a month, no VAT charged",
        listPrice: "List price {list}",
        terms: [
          {
            icon: "lock",
            label: "Locked",
            value: "{months} months from the day you create your academy",
          },
          { icon: "calendar", label: "Billing", value: "Monthly" },
          { icon: "mail", label: "Joining", value: "By invitation only" },
          { icon: "clock", label: "Closes", value: "{date}, UAE time" },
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
            "An invitation you received before the places ran out still works until {date}, UAE time.",
          invitedNote: "Founding academies keep their price for their full {months} months.",
        },
        ended: {
          title: "The founding offer has closed",
          titleMark: "closed",
          body: "It closed on {date}. {plan} is at its list price of {list} a month, and every plan still starts with a {trialDays}-day free trial.",
        },
        actions: [
          { label: "Book a demo", href: DEMO_HREF, variant: "primary" },
          { label: "See pricing", href: "/pricing", variant: "tertiary" },
        ],
      },
      bar: {
        chip: "Founding",
        text: "Founding academies: {plan} at {price} a month for {months} months, by invitation.",
        placesLeft: "{left} places left.",
        link: { label: "See the offer", href: "/founding" },
        label: "Announcement",
        dismiss: "Dismiss the founding academies announcement",
      },
      callout: {
        chip: "Founding",
        title: "{price} a month for {months} months",
        body: "By invitation, {plan} only.",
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
          title: "{plan} at {price} a month",
          body: "{saving} a month less than the list price of {list}, for {months} months. No VAT charged.",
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
          body: "Start with the free trial and no card. The founding price applies when you subscribe.",
        },
        {
          icon: "wallet",
          title: "The same deal in your currency",
          body: "The same discount in every currency we bill, for example {sar} or {usd} a month.",
        },
        {
          icon: "shield",
          title: "Your data in Doha, Qatar",
          body: "Your academy's records, files and backups are hosted on Google Cloud in Doha, Qatar, like every academy's, with at least 14 days' written notice before any move.",
          hostingFlag: true,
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
        alt: `The plan step in set-up: Pro with your founding offer and its monthly price, locked for ${OFFER.lockMonths} months`,
        caption:
          "Your invitation carries the offer, so the plan step shows your founding price before you pay anything.",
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
          value: "{price} a month",
          body: "for the {plan} plan, with no VAT charged. The list price is {list}.",
        },
        {
          icon: "lock",
          label: "How long",
          value: "{months} months",
          body: "from the day you create your academy with your invitation.",
        },
        {
          icon: "calendar",
          label: "After {months} months",
          value: "{plan} moves to the list price.",
          body: "We email you 30 days before the price changes, so you can change plan first.",
        },
        {
          icon: "calendar",
          label: "Billing",
          value: "Monthly only.",
          body: "The offer does not combine with yearly billing and its {freeMonths} months free.",
        },
        {
          icon: "layers",
          label: "Plan",
          value: "The offer prices {plan} only.",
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
          value: "{date}, UAE time.",
          body: "No invitation is sent or used after this date.",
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
        "If there is a place, we email you an invitation with the founding price on it.",
        "You create your academy from the invitation and start the {trialDays}-day free trial.",
        "Your {months} months at {price} start the day you create your academy.",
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
          "Your application reaches our team as a request in our own system, hosted on Google Cloud in Doha, Qatar. We use it only to reply about the founding offer. Read the {link}.",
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
          "If there is a place, we email you an invitation with the founding price on it.",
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
          a: "Your academy moves to {plan} at the list price. We email you 30 days before the price changes, so you can change plan before then.",
        },
        {
          q: "Can I pay yearly?",
          a: "Not on the founding price. The offer is billed monthly and does not combine with yearly billing and its {freeMonths} months free. You can move to yearly billing at the list price whenever you like.",
        },
        {
          q: "Can I use the founding price on another plan?",
          a: "No. The founding price is for {plan} only. Starter, Business and Enterprise stay at their list prices, and the offer applies again only while you are on {plan} within your {months} months.",
        },
        {
          q: "We bill in another currency. Does the offer apply?",
          a: "Yes. Every currency we bill has the same discount on {plan}, for example {sar} or {usd} a month. Your invitation carries the price for your currency.",
        },
        {
          q: "What if all {places} places are taken?",
          a: "Then applications close and this page says so. If your application is still open when that happens, we tell you by email. {plan} stays at its list price, and every plan still starts with the {trialDays}-day free trial.",
        },
        {
          q: "Do I need a card to start?",
          a: "No. You start with the {trialDays}-day free trial and no card. You add a card only when you subscribe, and the founding price applies from then.",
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
