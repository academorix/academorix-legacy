/**
 * Documents of the "company" area in the 2026-11 redesign (part of the local snapshot, the seed of
 * the Sanity dataset). A document here with the same type and slug as an earlier one replaces it.
 *
 * Canvas v43 (batch v21-4): each page's hero is its own (`companyHero`: the words beside the
 * page's card), the product pictures are cropped light frames, help links go to the Help Centre
 * (help.academorix.com).
 *
 * - `/about` (boards LandAboutP1, P2): replaces `docs/about.ts`. Every earlier section is kept
 *   (story, beliefs, company, how we build, the closing band) and the boards add the "Where we
 *   are" strip, the team and the careers card. The hero card draws the team by role: the board's
 *   portraits are the sample academy's cast, so a portrait shows only once a real official photo
 *   of that person exists and they agreed (`photo`).
 * - `/contact` (board LandContact, revamped by ACA-2339, design
 *   ui-landing-pages-designs/contact.html): the hero's "I am…" picker leads to the route that fits
 *   (the choice in the URL hash), beside the "Write to us" form; safeguarding and data and privacy
 *   stay in an always-on band; where we are (a drawn plate beside the facts and the working week)
 *   now comes before the help chat band, as in the design.
 * - `/careers` (boards LandCareers, LandCareersEmpty): replaces the careers page of
 *   `docs/pages.ts`. Hidden while `siteSettings.careersVisible` is false (the route redirects to
 *   /about), like before. No role is open, so the empty card shows; hiring steps and benefits
 *   are the boards' words and wait for the owner's check before careers are switched on.
 * - `/press` (boards LandPressKitP1, P2): new. Logo files are copied from the brand package
 *   (`packages/academorix/brand/assets/logos` → `public/press/logos`, with PNGs made from them),
 *   zipped as `public/press/academorix-logos.zip`; the product pictures (the shots below, as PNG)
 *   as `academorix-product-pictures.zip`; both together as `academorix-press-kit.zip`. A file's
 *   size is the size of that ZIP. Files that do not exist yet (brand guide) show a Coming chip.
 *   The board's third logo ground (lime) is left out: LOGO.md allows paper and night only. The
 *   board's press@ address, Linux app and "2880 by 1800" picture size are not true today, so the
 *   facts keep hello@, Mac and Windows, and no size.
 *
 * The "Who we are" wording stays in step with the legal pages and the footer's legal notice
 * (Figentra Technologies FZ-LLC, Ras Al Khaimah, UAE). No price or count is typed here.
 */
import { TRIAL_DAYS } from "../../../plan-facts";

import { DEMO_HREF, START_TRIAL_HREF } from "../../../site";
import type { AnyDoc, PageDoc } from "../../schema";
import { REGISTRY_SPORT_COUNT } from "../../sport-counts";

const HELLO = "hello@academorix.com";
/** The Help Centre (the separate docs app). */
const HELP = "https://help.academorix.com";
const LEGAL = "legal@academorix.com";
const TRIAL_LABEL = `Start ${TRIAL_DAYS}-day free trial`;

/** The careers card, on About (#careers) and on /careers. */
const CAREERS_BAND = {
  _type: "careersBand",
  eyebrow: "Careers",
  title: "Build for the touchline",
  body: "We care about craft, accessibility and getting the details right for families. Every role we open is posted here with its description, location and salary range.",
  status: "No open roles right now",
  icon: "briefcase",
  cta: { label: "Tell us about yourself", href: "/contact" },
  note: "We read every message.",
  link: { label: "See open roles", href: "/careers" },
} as const;

const ABOUT: PageDoc = {
  _type: "page",
  _id: "page.about",
  slug: "about",
  path: "/about",
  title: "About",
  seo: {
    title: "About",
    description: "Why we're building the operating system for sports academies.",
  },
  sections: [
    {
      _type: "companyHero",
      _key: "hero",
      eyebrow: "About",
      title: "Built for the people who run the session",
      titleMark: "session",
      body: "Academorix exists so coaches coach, families know what's happening, athletes see their progress, and owners run a calm, safe, solvent academy.",
      actions: [
        { label: "Our story", href: "#story", variant: "link" },
        { label: "Careers", href: "#careers", variant: "link" },
      ],
      mission: {
        label: "Our mission, and the Academorix team by role",
        eyebrow: "Our mission",
        quote: "Less admin at the touchline. More time for the session.",
        people: [
          { role: "Founder", icon: "flag" },
          { role: "Product and design", icon: "pencil" },
          { role: "Engineering", icon: "code" },
          { role: "Academy onboarding", icon: "list" },
        ],
        tags: ["Based in the UAE", "English, Arabic, Russian"],
      },
    },
    {
      _type: "aboutStory",
      _key: "story",
      anchor: "story",
      eyebrow: "Our story",
      title: "Why sports academies",
      paragraphs: [
        "Academies run on a patchwork of spreadsheets, group chats and payment links. It works until it doesn't: a missed pickup, a lost medical note, a term of unpaid invoices. We think the people responsible for children's sport deserve software made for exactly that.",
        "So we are building one place for the whole academy: an app for coaches, families and athletes, and a console for the people who run it. Every screen starts from a real job, from the register at the poolside to the receipt at the end of term.",
      ],
      illustration: "onboarding",
      quote: "Less admin at the touchline. More time for the session.",
      caption: "Why we build Academorix",
    },
    {
      _type: "companyFacts",
      _key: "where",
      anchor: "where",
      tone: "muted",
      layout: "strip",
      eyebrow: "Where we are",
      title: "Building with our first academies in the Gulf",
      titleMark: "Gulf",
      lede: "In English, Arabic and Russian from day one, with prices in UAE dirhams, Saudi riyals or US dollars.",
      items: [
        {
          title: "United Arab Emirates, Saudi Arabia, across the Gulf",
          body: "Where our first academies train.",
          flags: ["AE", "SA"],
        },
        {
          title: "English and العربية",
          body: "The app, the console and this site, right to left in Arabic.",
          icon: "globe",
        },
        {
          title: "AED, SAR or USD",
          body: "Family invoices follow each academy's own VAT status.",
          icon: "card",
        },
        {
          title: "Personal data hosted in Doha, Qatar",
          body: "Records, files and backups. AI processing in the EU or US is the one exception.",
          flags: ["AE"],
          link: { label: "Trust centre", href: "/trust#data-residency" },
        },
      ],
    },
    {
      _type: "featureGrid",
      _key: "beliefs",
      eyebrow: "What we believe",
      title: "Three commitments shape every screen",
      titleMark: "every screen",
      columns: 3,
      items: [
        {
          title: "Every sport, no forks",
          body: "The platform speaks each sport's language, its sessions, squads, scores and cards, without special-case code.",
          icon: "globe",
        },
        {
          title: "Safety the product enforces",
          body: "Safe pickup, consent and access rules are checked by the software, not written in a policy nobody reads.",
          icon: "shield",
        },
        {
          title: "Families never pay for the app",
          body: "Academies subscribe. Guardians and athletes use the app free of charge, in English, Arabic or Russian.",
          icon: "card",
        },
      ],
    },
    {
      _type: "aboutTeam",
      _key: "team",
      anchor: "team",
      eyebrow: "The team",
      title: "The people behind it",
      lede: "A small team building the product, onboarding academies and answering families' questions.",
      items: [
        {
          role: "Founder",
          body: "Sets the direction and still runs demos with academy owners.",
          icon: "flag",
        },
        {
          role: "Product and design",
          body: "Turns a job at the touchline into a screen that takes seconds.",
          icon: "pencil",
        },
        {
          role: "Engineering",
          body: "Builds the console, the apps and the safety checks behind them.",
          icon: "code",
        },
        {
          role: "Academy onboarding",
          body: "Imports your families and sets up your first branch with you.",
          icon: "list",
        },
      ],
    },
    {
      _type: "aboutCompany",
      _key: "company",
      anchor: "company",
      tone: "muted",
      eyebrow: "Company",
      title: "Who we are, and where",
      titleMark: "where",
      company: {
        heading: "Who we are",
        paragraphs: [
          "Academorix is a brand of Figentra Technologies FZ-LLC, a software company licensed in a free zone in the United Arab Emirates.",
        ],
        details: [
          { label: "Company", value: "Figentra Technologies FZ-LLC" },
          { label: "Registered in", value: "Ras Al Khaimah, United Arab Emirates" },
        ],
      },
      regions: {
        heading: "Where we operate",
        body: "Academies in the United Arab Emirates, Saudi Arabia and across the Gulf. Personal data is hosted on Google Cloud in Doha, Qatar.",
        places: ["United Arab Emirates", "Saudi Arabia", "Across the Gulf"],
        languages: ["English", "Arabic", "Russian"],
        details: [
          { label: "Places", value: "United Arab Emirates, Saudi Arabia, across the Gulf" },
          { label: "Languages", value: "English, Arabic, Russian" },
          { label: "Data", value: "Hosted in Doha, Qatar", flag: "QA" },
        ],
      },
      contact: {
        heading: "Contact",
        body: "Questions about Academorix, a partnership or your data: write to us and a person replies.",
        items: [
          { label: "General", email: HELLO },
          { label: "Legal and data", email: LEGAL },
        ],
        link: { label: "All the ways to reach us", href: "/contact" },
      },
    },
    {
      _type: "featureGrid",
      _key: "build",
      eyebrow: "How we build",
      title: "Safe, private, and made for every sport",
      titleMark: "every sport",
      columns: 3,
      items: [
        {
          title: "Safety first",
          body: "Safe pickup, enforced consent and ratio checks are in every plan, because an academy is responsible for children.",
          icon: "shield",
        },
        {
          title: "Private by design",
          body: "Access follows each person's role, families can see who viewed their child's data, and child data stays out of product analytics.",
          icon: "eye",
        },
        {
          title: "Every sport",
          body: "Pitches, pools, dojos and courts share one platform, each with its own words and its own progress card.",
          icon: "globe",
        },
      ],
      link: { label: "Visit the Trust centre", href: "/trust" },
    },
    { ...CAREERS_BAND, _key: "careers", anchor: "careers" },
    {
      _type: "cta",
      _key: "cta",
      title: "Help shape Academorix",
      body: `Our first academies shape what we build next. See it with your own squads in a demo, or start a ${TRIAL_DAYS}-day free trial.`,
      primary: { label: "Book a demo", href: DEMO_HREF },
      secondary: { label: TRIAL_LABEL, href: START_TRIAL_HREF },
    },
  ],
};

/** The contact page's ways to reach us (ACA-2339: the desk's routes; the words kept from the cards). */
const SAFEGUARDING_NOTICE = "If a child is in danger now, call your local emergency number first.";

const CONTACT: PageDoc = {
  _type: "page",
  _id: "page.contact",
  slug: "contact",
  path: "/contact",
  title: "Contact",
  seo: {
    title: "Contact",
    description: "Talk to sales, get help, or find out how safeguarding concerns are handled.",
  },
  sections: [
    {
      _type: "contactHero",
      _key: "hero",
      eyebrow: "Contact",
      title: "Talk to us",
      titleMark: "us",
      body: "Tell us who you are and we'll show you who to talk to. A person on our team reads every message.",
      reply: "We reply within one working day, Sunday to Thursday",
      notice: {
        text: SAFEGUARDING_NOTICE,
        link: { label: "How concerns are handled", href: "/safety#safeguarding" },
      },
      picker: {
        label: "I am…",
        hint: "Choose one",
        foot: "Your choice sets the topic of the form below. You can change it any time.",
        audiences: [
          {
            id: "owner",
            label: "Running an academy",
            icon: "briefcase",
            route: "sales",
            also: ["academy-help"],
            topic: "sales",
            lead: "See it with your own sports, then talk plans with a person, not a script.",
          },
          {
            id: "staff",
            label: "A coach or staff at an academy",
            icon: "stopwatch",
            route: "academy-help",
            also: ["sales"],
            topic: "academy-help",
            lead: "Most answers are in the help centre. Ask from the console and the reply comes back there.",
          },
          {
            id: "family",
            label: "A parent or guardian",
            icon: "persons",
            route: "family-help",
            topic: "family-help",
            lead: "Your academy answers questions about sessions, payments and pickups. For help with the app, we're here.",
          },
          {
            id: "press",
            label: "Press or a partner",
            icon: "file",
            route: "press",
            topic: "press",
            lead: "Pictures, logos and facts are ready in the press kit. Write for interviews and partnerships.",
          },
          {
            id: "privacy",
            label: "Asking about data or privacy",
            icon: "lock",
            route: "privacy",
            topic: "privacy",
            lead: "Write to legal@ for anything about data. The Trust centre answers most questions first.",
          },
          {
            id: "child",
            label: "Worried about a child",
            icon: "shield",
            route: "safeguarding",
            tone: "warning",
          },
        ],
      },
    },
    {
      _type: "contactDesk",
      _key: "desk",
      anchor: "routes",
      label: "Your route and the contact form",
      yourRoute: "Your route",
      everyRoute: "Every route",
      everyHint: "Choose who you are above and we'll show the route that fits. Or pick from here:",
      pinnedHint: "Safeguarding and Data and privacy are always below.",
      routes: [
        {
          id: "sales",
          title: "Sales and demos",
          body: "Single academies, multi-branch groups, schools and Enterprise plans. We show you the product with your own sports.",
          icon: "briefcase",
          action: { label: "Book a demo", href: DEMO_HREF },
          email: HELLO,
        },
        {
          id: "academy-help",
          title: "Help for academies",
          body: "Already on Academorix? Search the help centre, or ask from the console's Help menu and we reply there.",
          icon: "question",
          links: [{ label: "Help centre", href: HELP }],
        },
        {
          id: "family-help",
          title: "Help for families",
          body: "Your academy is your first stop for sessions, payments and pickups. The help centre covers the app itself.",
          icon: "persons",
          links: [{ label: "Help for families", href: HELP }],
        },
        {
          id: "press",
          title: "Press and partners",
          body: "Interviews, partnerships and pictures of the product for articles.",
          icon: "file",
          email: HELLO,
          links: [{ label: "Press kit", href: "/press" }],
        },
        {
          id: "safeguarding",
          title: "Safeguarding",
          body: "A concern about a child goes to their academy's designated safeguarding lead. We explain how it reaches them.",
          icon: "shield",
          notice: SAFEGUARDING_NOTICE,
          links: [{ label: "How concerns are handled", href: "/safety#safeguarding" }],
          pinned: true,
        },
        {
          id: "privacy",
          title: "Data and privacy",
          body: "DPA requests, sub-processors, data residency and requests about your own data.",
          icon: "lock",
          links: [
            { label: "Trust centre", href: "/trust" },
            { label: "Request a DPA", href: "/trust#dpa" },
          ],
          email: LEGAL,
          pinned: true,
        },
      ],
      form: {
        title: "Write to us",
        reply: "We reply within one working day",
        name: "Name",
        namePlaceholder: "Your full name",
        email: "Email",
        emailPlaceholder: "name@example.com",
        topic: "I am asking about",
        topics: [
          { id: "sales", label: "Sales and demos" },
          { id: "academy-help", label: "Help for academies" },
          { id: "family-help", label: "Help for families" },
          { id: "privacy", label: "Data and privacy" },
          { id: "press", label: "Press and partners" },
          { id: "other", label: "Something else" },
        ],
        message: "Message",
        messagePlaceholder: "What would you like to ask?",
        submit: "Send message",
        alternative: "Or write to {email}",
        alternativeEmail: HELLO,
        successTitle: "Thanks, {name}. Your message is with us.",
        successBody: "A person on our team replies within one working day, to {email}.",
        errors: {
          topic: "Choose what you are asking about.",
          message: "Write a few words so we know how to help.",
          email: "Enter an email address, like name@example.com.",
        },
        states: {
          reference: "Reference {ref}",
          next: { label: "Explore the product", href: "/product" },
          errorTitle: "We couldn't send that just now.",
          errorBody: "Your message is still here. Try again in a moment.",
          retry: "Try again",
          stuck: "Still stuck? Write to {email}.",
          limitTitle: "Too many tries.",
          limitBody: "Please wait a minute, then try again. Your message is kept.",
          retryIn: "Try again in {time}",
          sending: "Sending your message",
        },
        presetNote: "Set from your choice above.",
        // Owner question (ACA-2339): new wording for this line ("This form is not the way to report
        // a child at risk…") waits for approval; until then it is the page's existing notice.
        childNote: SAFEGUARDING_NOTICE,
      },
      always: {
        anchor: "always",
        eyebrow: "Always here",
        title: "Safety and privacy, whatever you asked",
        titleMark: "whatever",
        copy: "Copy",
        copied: "Copied",
      },
    },
    {
      _type: "companyFacts",
      _key: "facts",
      anchor: "where",
      layout: "place",
      eyebrow: "Where we are",
      title: "From Ras Al Khaimah to the Gulf's academies",
      titleMark: "Khaimah",
      place: {
        title: "Ras Al Khaimah, United Arab Emirates",
        body: "Figentra Technologies FZ-LLC. Visits by appointment.",
        zone: "GMT+4",
      },
      items: [
        {
          title: "When we reply",
          body: "Within one working day. Our working week is Sunday to Thursday.",
          icon: "clock",
          week: {
            label: "Working days: Sunday to Thursday",
            days: [
              { name: "Sun", on: true },
              { name: "Mon", on: true },
              { name: "Tue", on: true },
              { name: "Wed", on: true },
              { name: "Thu", on: true },
              { name: "Fri" },
              { name: "Sat" },
            ],
          },
        },
        {
          title: "Where we work",
          body: "Academies in the United Arab Emirates, Saudi Arabia and across the Gulf, in English, Arabic and Russian.",
          flags: ["AE", "SA"],
          icon: "globe",
        },
        {
          title: "Where your data lives",
          body: "Personal data is hosted on Google Cloud in Doha, Qatar, with a planned move to the UAE. AI processing in the EU or US is the one exception.",
          flags: ["QA"],
          icon: "database",
          link: { label: "Data residency", href: "/trust#data-residency" },
        },
        {
          title: "Who we are",
          body: "Academorix is a brand of Figentra Technologies FZ-LLC, Ras Al Khaimah, United Arab Emirates.",
          icon: "pin",
          link: { label: "About us", href: "/about" },
        },
      ],
    },
    {
      _type: "helpChatBand",
      _key: "ask",
      anchor: "ask",
      tone: "muted",
      eyebrow: "Quick questions",
      title: "Ask Academorix AI",
      lede: "Questions about the product, plans or how something works, answered from our public pages, with links to where each answer comes from. It never sees your academy's data.",
      button: "Ask a question",
      href: HELP,
      note: "Health or safeguarding questions get a fixed answer that points you to the right person.",
      shot: {
        frame: "stage",
        src: "/shots/company/help-chat.webp",
        width: 1422,
        height: 987,
        alt: 'The help chat, "Questions about Academorix", answering "Do families pay for the app?": no, academies subscribe and guardians and athletes use the app free of charge, in English, Arabic or Russian. The answer is marked as written by Academorix AI from our public pages.',
      },
    },
  ],
};

const CAREERS: PageDoc = {
  _type: "page",
  _id: "page.careers",
  slug: "careers",
  path: "/careers",
  title: "Careers",
  seo: {
    title: "Careers",
    description: "Work on software that keeps children's sport safe and well run.",
    noIndex: true,
  },
  sections: [
    {
      _type: "companyHero",
      _key: "hero",
      eyebrow: "Careers",
      title: "Build for the touchline",
      titleMark: "touchline",
      body: "We care about craft, accessibility and getting the details right for families. Small team, one product, in English, Arabic and Russian.",
      bottom: "short",
      values: {
        label:
          "What we value at Academorix: children's safety, three languages, craft and accessibility",
        eyebrow: "What we value",
        items: [
          {
            title: "Children's safety first",
            body: "Every role works under our safeguarding and privacy rules from week one.",
            icon: "shield",
          },
          {
            title: "Three languages",
            body: "Everything we ship works in English, Arabic and Russian, right to left included.",
            icon: "globe",
          },
          {
            title: "Craft",
            body: "We get the details right, from the register at the poolside to the receipt.",
            icon: "pencil",
          },
          {
            title: "Accessible by default",
            body: "Labels, contrast and focus order are checked on every screen.",
            icon: "accessible",
          },
        ],
      },
    },
    {
      // Boards LandCareers (roles open) and LandCareersEmpty (none): no role is open today, so
      // the empty card shows. A role added here brings the head, the team filter and its card.
      _type: "careersRoles",
      _key: "roles",
      anchor: "roles",
      eyebrow: "Open roles",
      title: "{count} roles open now",
      lede: "Every role shows its location and salary range. Apply on the role's page; you hear from a person within five working days.",
      allTeams: "All teams",
      filterLabel: "Show roles for",
      salaryPattern: "{min} to {max} a month",
      roles: [],
      note: "Updated 14 Nov 2026. Salaries are before tax, paid monthly in UAE dirhams, with UAE visa and health cover for the role holder and family.",
      empty: {
        title: "No roles open right now",
        body: "Every role we open is posted here with its description, location and salary range. Until one fits, tell us about yourself through the contact page. We read every message.",
        icon: "briefcase",
        primary: { label: "Contact us", href: "/contact" },
        secondary: { label: "About Academorix", href: "/about" },
        note: "Checked 14 Nov 2026.",
      },
    },
    {
      _type: "careersHiring",
      _key: "hiring",
      anchor: "hiring",
      tone: "muted",
      eyebrow: "How we hire",
      title: "Three conversations and a paid task",
      lede: "The same steps for every role, so you know what comes next.",
      items: [
        {
          title: "A first call, 30 minutes.",
          body: "What you want to work on, and what the role really is.",
        },
        {
          title: "A paid task, half a day.",
          body: "Real work on a fictional academy, paid at the role's day rate.",
        },
        {
          title: "Meet the team.",
          body: "Talk through your task with the people you would work with.",
        },
        { title: "An answer within a week.", body: "Yes or no, with the reasons either way." },
      ],
    },
    {
      _type: "featureGrid",
      _key: "benefits",
      anchor: "benefits",
      eyebrow: "What you get",
      title: "Work that families notice",
      columns: 4,
      items: [
        {
          title: "Children's safety first",
          body: "Every role works under our safeguarding and privacy rules from week one.",
          icon: "shield",
        },
        {
          title: "Three languages",
          body: "Everything we ship works in English, Arabic and Russian, right to left included.",
          icon: "globe",
        },
        {
          title: "Health and visa",
          body: "UAE visa and health cover for you and your family.",
          icon: "heart",
        },
        {
          title: "30 days off",
          body: "Plus UAE public holidays, and time to watch your own children play.",
          icon: "calendar",
        },
      ],
    },
  ],
};

/** The boilerplate paragraph of the press kit (its word count is counted on the page). */
const ABOUT_PARAGRAPH =
  "Academorix is the operating system for sports academies. Owners, coaches, front desks and families share one place for schedules, attendance, player progress, guardian safety and payments, in English, Arabic and Russian. Built in the United Arab Emirates, it hosts every academy's personal data on Google Cloud in Doha, Qatar, with AI processing in the EU or US as the one exception, and works for any sport, from football and swimming to karate and padel.";

/** The press kit's files (public/press), their sizes as built on 15 Nov 2026. */
const KIT = {
  full: "/press/academorix-press-kit.zip",
  logos: "/press/academorix-logos.zip",
  pictures: "/press/academorix-product-pictures.zip",
} as const;

const PRESS: PageDoc = {
  _type: "page",
  _id: "page.press",
  slug: "press",
  path: "/press",
  title: "Press kit",
  seo: {
    title: "Press kit",
    description:
      "Logos, product pictures, the facts and a paragraph about Academorix, free to use in articles.",
  },
  sections: [
    {
      _type: "companyHero",
      _key: "hero",
      eyebrow: "Press kit",
      title: "Everything you need to write about Academorix",
      titleMark: "Academorix",
      body: "Logos, product pictures, the facts and a paragraph about us, free to use in articles about Academorix. For an interview or a question, write to us and a person answers within one working day.",
      bottom: "short",
      actions: [
        {
          label: "Download the full kit",
          href: KIT.full,
          variant: "secondary",
          icon: "download",
          download: true,
        },
        {
          label: "Contact the press team",
          href: `mailto:${HELLO}`,
          variant: "tertiary",
          icon: "mail",
        },
      ],
      note: "ZIP · 1.7 MB · updated 15 Nov 2026",
      kit: {
        label: "The press kit: the wordmark on light and dark grounds, and the files inside",
        title: "Academorix press kit",
        updated: "Updated 15 Nov 2026",
        grounds: ["light", "dark"],
        files: [
          { label: "Logo pack", format: "ZIP · 0.3 MB", icon: "picture" },
          { label: "Brand guide", format: "PDF", icon: "file", status: "coming" },
          { label: "Fact sheet", format: "Page", icon: "file" },
        ],
      },
    },
    {
      _type: "pressDownloads",
      _key: "downloads",
      anchor: "downloads",
      eyebrow: "Downloads",
      title: "Take only what you need",
      items: [
        {
          title: "Logo pack",
          body: "Wordmark and mark in SVG and PNG, for light and dark grounds, in English and Arabic.",
          icon: "picture",
          format: "ZIP · 0.3 MB",
          href: KIT.logos,
          linkLabel: "Download",
          download: true,
        },
        {
          title: "Product pictures",
          body: "The console, the app and an academy website, in English and Arabic, light and dark.",
          icon: "display",
          format: "ZIP · 1.5 MB",
          href: KIT.pictures,
          linkLabel: "Download",
          download: true,
        },
        {
          title: "Brand guide",
          body: "Colours, type, the slash and how to place the logo.",
          icon: "file",
          format: "PDF",
          status: "coming",
        },
        {
          title: "Fact sheet",
          body: "One page: what Academorix does, where data is kept and who it is for.",
          icon: "file",
          format: "Page",
          href: "/about/facts",
          linkLabel: "Open the page",
        },
      ],
    },
    {
      _type: "pressLogos",
      _key: "logo",
      anchor: "logo",
      tone: "muted",
      eyebrow: "The logo",
      title: "One wordmark, two grounds",
      lede: "Keep clear space the height of the slash on every side. Never stretch, recolour or put the logo on a busy photo.",
      grounds: [
        { ground: "light", caption: "On light grounds" },
        { ground: "dark", caption: "On dark grounds" },
      ],
      dos: {
        title: "Do",
        items: [
          "Write Academorix with one capital letter",
          "Use the product pictures as they are, with their caption",
          "Say that sample academies and people in pictures are fictional",
        ],
      },
      donts: {
        title: "Don't",
        items: [
          "Show the logo beside another company's logo as if we were partners",
          "Crop a picture so a child's name or medical detail shows",
          "Use the lime for text on a white ground",
        ],
      },
    },
    {
      _type: "pressPictures",
      _key: "pictures",
      anchor: "pictures",
      eyebrow: "Product pictures",
      title: "The product as academies see it",
      lede: "Fictional academy and people: every name and figure in these pictures is sample data.",
      items: [
        {
          frame: "browser",
          theme: "light",
          src: "/shots/company/press-console.webp",
          width: 1008,
          height: 783,
          alt: "The console's schedule for Thursday 7 January, three registers taken: Squad swim at 4:30 pm in lane 3 and Orange belts at 5:00 pm in the dojo taken, U12 Volleyball at 5:30 pm in hall A still open",
          caption: "Console overview, light",
        },
        {
          frame: "phone",
          theme: "light",
          src: "/shots/company/press-family-week.webp",
          width: 963,
          height: 2079,
          alt: "The family app in Arabic, right to left: this week's swimming, karate and volleyball sessions with their day, time and place",
          caption: "Family app, week view, Arabic",
        },
        {
          frame: "browser",
          theme: "light",
          src: "/shots/company/press-academy-site.webp",
          width: 1008,
          height: 675,
          url: "elitesports.sites.academorix.com",
          bar: "address",
          alt: "Elite Sports Academy's own website: term 2 registration is open for swimming, karate, volleyball and football, ages 5 to 16, with a Register button",
          caption: "An academy website",
        },
        {
          frame: "browser",
          theme: "light",
          src: "/shots/company/press-coach-studio.webp",
          width: 1008,
          height: 783,
          alt: "Coach Studio's Tuesday swim set, 1,200 m: a 200 m mixed warm-up, a main set of 4 by 100 m freestyle on 2:00 and a kick set, each with its lane",
          caption: "Coach Studio on iPad, a swim set",
        },
        {
          frame: "browser",
          theme: "light",
          src: "/shots/company/press-station.webp",
          width: 1008,
          height: 783,
          alt: "Front desk check-in at 5:40 pm, six arrived: Hana from gymnastics level 4 and Zayd from orange belts are in, Maya from squad swim is due",
          caption: "Front desk check-in",
        },
        {
          frame: "browser",
          theme: "light",
          src: "/shots/company/press-coach-register.webp",
          width: 1008,
          height: 783,
          alt: "The U12 Volleyball register at 5:30 pm in hall A: Layla and Lina present, Hana late",
          caption: "Register in the sports hall",
        },
      ],
    },
    {
      _type: "pressFacts",
      _key: "facts",
      anchor: "facts",
      tone: "muted",
      eyebrow: "Facts",
      title: "Academorix in short",
      facts: [
        { label: "Product", value: "Academorix, software that runs sports academies" },
        { label: "Company", value: "Figentra Technologies FZ-LLC, United Arab Emirates" },
        {
          label: "Sports built in",
          value: `${REGISTRY_SPORT_COUNT}, from football and swimming to karate and padel`,
        },
        { label: "Languages", value: "English, Arabic and Russian" },
        { label: "Apps", value: "Web console, Mac and Windows, iPhone and Android" },
        { label: "Where data is hosted", value: "Doha, Qatar", flag: "QA" },
      ],
      boilerplate: {
        heading: "About Academorix, {count} words",
        text: ABOUT_PARAGRAPH,
        copy: "Copy text",
        copied: "Copied",
      },
      contact: {
        heading: "Press contact",
        body: "Interviews, product questions and pictures for articles. A person answers within one working day, Sunday to Thursday.",
        email: HELLO,
      },
    },
  ],
};

export const DOCS: AnyDoc[] = [ABOUT, CONTACT, CAREERS, PRESS];
