/**
 * Documents of the "demo" area in the 2026-11 redesign (part of the local snapshot, the seed of
 * the Sanity dataset). A document here with the same type and slug as an earlier one replaces it.
 *
 * `/demo` (canvas v43 boards LandDemo and LandDemoDone) replaces `page.demo` of `docs/product.ts`:
 * the same one `demoBooking` section, its words kept, plus the 2026-11 `booking` words (what
 * happens next, the trial link, the privacy line, the done state with the acknowledgement email,
 * and the three ways a request may not go through). The form's labels and messages stay in
 * `siteSettings.forms`. Step 2 of the boards ("Pick a time", LandDemoTimeP1..P3, with the
 * confirmed, change and cancel pages) is not built for launch: by the CTO decision on ACA-2345
 * (26 Nov) there is no third-party scheduler and no new processor or key. The request is our own
 * form, handled like the founding form (consent line, team email, acknowledgement), and the team
 * replies with a calendar invite; a scheduler comes later only self-hosted, through the DPA path.
 * For visitors who cannot use the form, the intro names the contact address (`booking.contact`).
 *
 * Under the booking band (ACA-2344 design): how the call is spent (`demoCall`), who is on it
 * (`featureGrid`), questions before booking (`faq`) and what stays true after it (`linkGrid`). Only
 * facts the site already states; the privacy answer is the form's privacy line (`HOSTED`). Not
 * shipped until the owner confirms them: a third "In English or Arabic" card and "Is the demo free?".
 * The answer about changing or cancelling the time follows the email and calendar-invite flow.
 */
import { TRIAL_DAYS } from "../../../plan-facts";

import { START_TRIAL_HREF } from "../../../site";
import type { AnyDoc, PageDoc } from "../../schema";

/** The three steps, word for word as in the acknowledgement email (`lead-acknowledged`, demo). */
const NEXT = [
  "Someone from the team reads your request.",
  "We email you to find a time that suits you.",
  "On the call, we show Academorix with your own questions in mind.",
];

/**
 * Where the demo details are kept: the form's privacy line and the FAQ answer say it alike, the place
 * from the one region setting (`{{storedIn}}`, `lib/marketing/regions/storage.ts`, ACA-2327).
 */
const HOSTED = "We use these details only to arrange your demo, and store them on {{storedIn}}";

const DEMO: PageDoc = {
  _type: "page",
  _id: "page.demo",
  slug: "demo",
  path: "/demo",
  title: "Book a demo",
  seo: {
    title: "Book a demo",
    description:
      "See Academorix with your own sports, branches and squads in a 30-minute demo with our team.",
  },
  sections: [
    {
      _type: "demoBooking",
      _key: "booking",
      eyebrow: "Book a demo",
      title: "See it with your academy",
      titleMark: "academy",
      body: "Tell us a little about your academy and we'll set up a walkthrough with your own sports and structure.",
      expectTitle: "What to expect",
      expect: [
        "A 30-minute video call at a time that suits you",
        "Your sports, branches and squads, not a generic tour",
        "The coach, family and athlete app, and the owner console",
        "A price sized to your academy",
      ],
      booking: {
        picker: {
          done: "Done",
          clear: "Clear",
          selected: "{count} selected",
          remove: "Remove {label}",
          close: "Close",
          search: "Search",
          noMatches: "No matches for “{query}”",
          clearSearch: "Clear search",
        },
        nextTitle: "What happens next",
        next: NEXT,
        time: {
          label: "Best time for a call, your time (optional)",
          options: [
            { id: "morning", label: "Morning, 9:00 – 12:00" },
            { id: "afternoon", label: "Afternoon, 12:00 – 16:00" },
            { id: "evening", label: "Evening, 16:00 – 19:00" },
          ],
        },
        marketing: {
          label: "Email me Academorix news and tips now and then (optional)",
          hint: "You can unsubscribe at any time.",
        },
        trialPrompt: "Rather try it yourself first?",
        contact: "Rather write to us? Email {address} and mention the demo.",
        trial: { label: `Start ${TRIAL_DAYS}-day free trial`, href: START_TRIAL_HREF },
        formTitle: "Tell us about your academy",
        consentName: "Permission to contact you",
        privacy: `${HOSTED}. Read the {link}.`,
        privacyLink: { label: "privacy notice", href: "/legal/privacy" },
        flag: "Flag of Qatar",
        done: {
          chip: "Request received",
          reference: "Reference",
          title: "Thanks, {name}",
          body: "We'll email {email} to find a time that suits {academy}, then send a calendar invite for the call. Bring your questions, and your trickiest timetable.",
          primary: { label: "Explore the product", href: "/product" },
          more: {
            label: "Read how academies get set up",
            href: "/solutions/academy-owners#start",
          },
          help: "No email from us yet? Check your spam folder, or write to {address} with your reference.",
          helpNoReference:
            "No email from us yet? Check your spam folder, or write to {address} and mention the demo.",
          ack: {
            from: "Academorix · forms@academorix.com",
            subject: "We've got your demo request",
            to: "To {email} · {date}",
            eyebrow: "Request received",
            title: "Thanks for asking for a demo",
            intro: "Your request reached the Academorix team.",
            reference: "Reference",
            reply: "Questions in the meantime? Reply to this email and quote the reference.",
            reason:
              "You're getting this because this address was entered on a form at academorix.com. If that wasn't you, you can ignore this email.",
            alt: "The acknowledgement email: We've got your demo request, from Academorix to {email}, with the three next steps and the reference",
            caption:
              "The same email in the page's language. It never repeats what was typed, only the reference.",
          },
        },
        failed: {
          kept: "Your answers are still here.",
          keptLabels: { academy: "Academy", sports: "Sports" },
          edit: "Change my answers",
          retry: {
            lead: "We couldn't send that just now.",
            body: "Please try again in a moment.",
            action: "Try again",
            aside: "Nothing was sent yet.",
            fine: "Your answers stay on this page, so you won't need to type them twice.",
          },
          offline: {
            lead: "You seem to be offline.",
            body: "Check your connection and try again.",
          },
          wait: {
            lead: "Too many requests from this connection.",
            body: "Please try again in a few minutes.",
            action: "Try again in a few minutes",
            fine: "In a hurry? Email {address} and mention the demo.",
          },
          mail: {
            lead: "This form is temporarily unavailable.",
            body: "Please email {address} instead.",
            action: "Email {address}",
            fine: "Mention your academy, its size and the sports you run, and we reply from there.",
          },
        },
      },
    },
    {
      _type: "demoCall",
      _key: "call",
      anchor: "on-the-call",
      title: "Thirty minutes, planned around you",
      titleMark: "around you",
      lede: "We read your answers before the call, so the time goes on your academy, not on a slide deck.",
      unit: "{minutes} min",
      barPart: "{minutes} minutes: {title}",
      parts: [
        {
          minutes: 5,
          title: "Your academy",
          body: "Your sports, branches and how families pay today.",
        },
        {
          minutes: 15,
          title: "Academorix with your structure",
          body: "The owner console, then the coach, family and athlete app.",
        },
        {
          minutes: 10,
          title: "Questions and a price",
          body: "What it would cost for your size, and how you would move over.",
        },
      ],
    },
    {
      _type: "featureGrid",
      _key: "meet",
      anchor: "who-is-on-the-call",
      title: "Who is on the call",
      columns: 2,
      items: [
        {
          title: "One person from our team",
          body: "They have read your answers and set up the walkthrough with your sports before the call.",
          pictogram: "coach",
        },
        {
          title: "Anyone from your academy",
          body: "Bring the people who run it with you: an owner, an admin or a head coach. One link works for everyone.",
          pictogram: "programme-team",
        },
      ],
    },
    {
      _type: "faq",
      _key: "faq",
      anchor: "before-you-book",
      title: "Before you book",
      items: [
        {
          q: "Can I try it without a call?",
          a: `Yes. Start a ${TRIAL_DAYS}-day free trial and set it up yourself. You can still book a demo later.`,
        },
        {
          q: "Do I need to prepare anything?",
          a: "No. If you have one, a timetable or a fee list helps us show your own week.",
        },
        {
          q: "Can I change or cancel the time?",
          a: "Yes. Reply to our email or to the calendar invite, and we'll move the call or cancel it, whichever you need.",
        },
        {
          q: "Where are my details kept?",
          a: `${HOSTED}, as the privacy notice explains.`,
        },
        {
          q: "We run more than one academy.",
          a: "Say so in the form. The Enterprise page explains how groups and federations work in one organization.",
        },
      ],
    },
    {
      _type: "linkGrid",
      _key: "after",
      anchor: "after-the-call",
      title: "What stays true after the call",
      columns: 4,
      items: [
        {
          title: "Stored in Doha, Qatar",
          body: "Your demo details, on Google Cloud. Read the privacy notice.",
          href: "/legal/privacy",
          pictogram: "venue",
        },
        {
          title: "A DPA when you need one",
          body: "Request our data processing agreement on the Trust page.",
          href: "/trust#dpa",
          pictogram: "report",
        },
        {
          title: "Guardian safety built in",
          body: "Pickup, medical cards and access logs, in every plan.",
          href: "/safety",
          pictogram: "guardian",
        },
        {
          title: `${TRIAL_DAYS}-day free trial`,
          body: "Try it yourself, before or after the call.",
          href: START_TRIAL_HREF,
          pictogram: "next",
        },
      ],
    },
  ],
};

export const DOCS: AnyDoc[] = [DEMO];
