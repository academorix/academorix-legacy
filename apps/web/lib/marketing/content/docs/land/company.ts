/**
 * Documents of the "company" area in the 2026-11 redesign (part of the local snapshot, the seed of
 * the Sanity dataset). A document here with the same type and slug as an earlier one replaces it.
 *
 * - `/about` (boards LandAboutP1, P2): replaces `docs/about.ts`. Every earlier section is kept
 *   (story, beliefs, company, how we build, the closing band) and the boards add the "Where we
 *   are" strip, the team and the careers card.
 * - `/contact` (board LandContact): replaces the contact page of `docs/pages.ts`. The four routes
 *   become six route cards; the boards add the help chat band and the three company facts.
 * - `/careers` (boards LandCareers, LandCareersEmpty): replaces the careers page of
 *   `docs/pages.ts`. Hidden while `siteSettings.careersVisible` is false (the route redirects to
 *   /about), like before. No role is open, so the empty card shows; hiring steps and benefits
 *   are the boards' words and wait for the owner's check before careers are switched on.
 * - `/press` (boards LandPressKitP1, P2): new. Logo files are copied from the brand package
 *   (`packages/academorix/brand/assets/logos` → `public/press/logos`, zipped as
 *   `public/press/academorix-logos.zip`); files that do not exist yet show a Coming chip.
 *
 * The "Who we are" wording stays in step with the legal pages and the footer's legal notice
 * (Figentra Technologies FZ-LLC, Ras Al Khaimah, UAE). No price or count is typed here.
 */
import { TRIAL_DAYS } from "@academorix/domain";

import { DEMO_HREF, START_TRIAL_HREF } from "../../../site";
import type { AnyDoc, PageDoc } from "../../schema";
import { REGISTRY_SPORT_COUNT } from "../../sport-counts";

const HELLO = "hello@academorix.com";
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
      _type: "hero",
      _key: "hero",
      eyebrow: "About",
      title: "Built for the people who run the session",
      titleMark: "session",
      body: "Academorix exists so coaches coach, families know what's happening, athletes see their progress, and owners run a calm, safe, solvent academy.",
      visual: "none",
      ctas: [
        { label: "Our story", href: "#story", variant: "tertiary" },
        { label: "Careers", href: "#careers", variant: "tertiary" },
      ],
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
      lede: "In English and Arabic from day one, with prices in the Gulf's own currencies or US dollars.",
      items: [
        {
          title: "United Arab Emirates, Saudi Arabia, across the Gulf",
          body: "Where our first academies train.",
          flags: ["AE", "SA"],
        },
        {
          title: "English and Arabic",
          body: "The app, the console and this site, right to left in Arabic. This site is in Russian too.",
          icon: "globe",
        },
        {
          title: "Prices in your currency",
          body: "UAE dirhams, Saudi riyals and the other Gulf currencies, or US dollars. Plan prices are before VAT.",
          icon: "wallet",
        },
        {
          title: "Personal data stored in the UAE",
          body: "Records, files and backups. AI processing in the EU or US is the one exception.",
          flags: ["AE"],
          link: { label: "Trust centre", href: "/trust#residency" },
        },
      ],
    },
    {
      _type: "aboutBeliefs",
      _key: "beliefs",
      eyebrow: "What we believe",
      title: "Three commitments shape every screen",
      titleMark: "every screen",
      items: [
        {
          title: "Every sport, no forks",
          body: "The platform speaks each sport's language, its sessions, squads, scores and cards, without special-case code.",
          pictogram: "sport-other",
        },
        {
          title: "Safety the product enforces",
          body: "Safe pickup, consent and access rules are checked by the software, not written in a policy nobody reads.",
          pictogram: "guardian",
        },
        {
          title: "Families never pay for the app",
          body: "Academies subscribe. Guardians and athletes use the app free of charge, in English or Arabic.",
          pictogram: "payment",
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
          icon: "bulb",
        },
        {
          role: "Engineering",
          body: "Builds the console, the apps and the safety checks behind them.",
          icon: "code",
        },
        {
          role: "Academy onboarding",
          body: "Imports your families and sets up your first branch with you.",
          icon: "graduation",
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
          { label: "Licence", value: "RAKEZ Services Licence No. 47034892" },
        ],
      },
      regions: {
        heading: "Where we operate",
        body: "Academies in the United Arab Emirates, Saudi Arabia and across the Gulf. Personal data is stored in the UAE.",
        places: ["United Arab Emirates", "Saudi Arabia", "Across the Gulf"],
        languages: ["English", "Arabic"],
        details: [
          { label: "Places", value: "United Arab Emirates, Saudi Arabia, across the Gulf" },
          { label: "Languages", value: "English, Arabic" },
          { label: "Data", value: "Stored in the UAE", flag: "AE" },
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
          pictogram: "guardian",
        },
        {
          title: "Private by design",
          body: "Access follows each person's role, families can see who viewed their child's data, and child data stays out of product analytics.",
          icon: "eye",
        },
        {
          title: "Every sport",
          body: "Pitches, pools, dojos and courts share one platform, each with its own words and its own progress card.",
          pictogram: "sport-other",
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
      _type: "hero",
      _key: "hero",
      eyebrow: "Contact",
      title: "Talk to us",
      titleMark: "us",
      body: "Choose the route that fits. We'll get you to the right person, and a person replies.",
      visual: "none",
    },
    {
      _type: "contactRoutes",
      _key: "routes",
      anchor: "routes",
      label: "Ways to reach us",
      items: [
        {
          title: "Sales and demos",
          body: "Single academies, multi-branch groups, schools and Enterprise plans. We show you the product with your own sports.",
          icon: "briefcase",
          action: { label: "Book a demo", href: DEMO_HREF },
          email: HELLO,
        },
        {
          title: "Help for academies",
          body: "Already on Academorix? Search the help centre, or ask from Help in the console and we reply there.",
          icon: "book",
          links: [{ label: "Help centre", href: "/resources/help" }],
        },
        {
          title: "Help for families",
          body: "Your academy is your first stop for sessions, payments and pickups. The help centre covers the app itself.",
          icon: "persons",
          links: [{ label: "Help for families", href: "/resources/help" }],
        },
        {
          title: "Data and privacy",
          body: "DPA requests, sub-processors, data residency and requests about your own data.",
          icon: "lock",
          links: [{ label: "Trust centre", href: "/trust" }],
          email: LEGAL,
        },
        {
          title: "Safeguarding",
          body: "A concern about a child goes to their academy's designated safeguarding lead. We explain how it reaches them.",
          icon: "shield",
          notice: "If a child is in danger now, call your local emergency number first.",
          links: [{ label: "How concerns are handled", href: "/safety#concern" }],
        },
        {
          title: "Press and partners",
          body: "Interviews, partnerships and pictures of the product for articles.",
          icon: "file",
          email: HELLO,
          links: [{ label: "Press kit", href: "/press" }],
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
      note: "Health or safeguarding questions get a fixed answer that points you to the right person.",
      status: "coming",
      shot: {
        frame: "detail",
        theme: "light",
        src: "/shots/company/help-chat.webp",
        width: 1422,
        height: 987,
        alt: 'The help chat answering "Do families pay for the app?": no, academies subscribe and guardians and athletes use the app free of charge. The answer is marked as written by Academorix AI from the public pages.',
      },
    },
    {
      _type: "companyFacts",
      _key: "facts",
      anchor: "where",
      layout: "columns",
      items: [
        {
          title: "Where we work",
          body: "Academies in the United Arab Emirates, Saudi Arabia and across the Gulf, in English and Arabic.",
          flags: ["AE", "SA"],
          icon: "globe",
        },
        {
          title: "Where your data lives",
          body: "Personal data is stored in the UAE. AI processing in the EU or US is the one exception.",
          flags: ["AE"],
          icon: "database",
          link: { label: "Data residency", href: "/trust#residency" },
        },
        {
          title: "Who we are",
          body: "Academorix is a brand of Figentra Technologies FZ-LLC, Ras Al Khaimah, United Arab Emirates.",
          icon: "pin",
          link: { label: "About us", href: "/about" },
        },
      ],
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
      _type: "hero",
      _key: "hero",
      eyebrow: "Careers",
      title: "Build for the touchline",
      titleMark: "touchline",
      body: "We care about craft, accessibility and getting the details right for families. Small team, one product, in English, Arabic and Russian.",
      visual: "none",
    },
    {
      // Boards LandCareers (roles open) and LandCareersEmpty (none): no role is open today, so
      // the empty card shows. A role added here brings the head, the team filter and its card.
      _type: "careersRoles",
      _key: "roles",
      anchor: "roles",
      eyebrow: "Open roles",
      title: "{count} roles open now",
      lede: "Every role shows its location and salary range. Apply on the role's page and a person replies.",
      allTeams: "All teams",
      filterLabel: "Show roles for",
      salaryPattern: "{min} to {max} a month",
      roles: [],
      note: "Salaries are before tax and paid monthly in UAE dirhams.",
      empty: {
        title: "No roles open right now",
        body: "Every role we open is posted here with its description, location and salary range. Until one fits, tell us about yourself through the contact page. We read every message.",
        icon: "briefcase",
        primary: { label: "Contact us", href: "/contact" },
        secondary: { label: "About Academorix", href: "/about" },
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
const ABOUT_PARAGRAPH = `Academorix is the operating system for sports academies. Owners, coaches, front desks and families share one place for schedules, attendance, player progress, guardian safety and payments, in English, Arabic and Russian. Built in the United Arab Emirates, it stores every academy's personal data in the UAE, with AI processing in the EU or US as the one exception, and works for ${REGISTRY_SPORT_COUNT} sports, from football and swimming to karate and padel.`;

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
      _type: "hero",
      _key: "hero",
      eyebrow: "Press kit",
      title: "Everything you need to write about Academorix",
      titleMark: "Academorix",
      body: "Logos, product pictures, the facts and a paragraph about us, free to use in articles about Academorix. For an interview or a question, write to us and a person replies.",
      visual: "none",
      ctas: [
        { label: "Get the logos", href: "#logo", variant: "secondary" },
        { label: "Contact the press team", href: `mailto:${HELLO}`, variant: "tertiary" },
      ],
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
          body: "The logo and the symbol in SVG, for light and dark grounds, in English and Arabic.",
          icon: "layers",
          format: "ZIP",
          href: "/press/academorix-logos.zip",
          linkLabel: "Download",
          download: true,
        },
        {
          title: "Product pictures",
          body: "The console, the app and an academy website, in English and Arabic, light and dark.",
          icon: "console",
          format: "ZIP",
          status: "coming",
        },
        {
          title: "Brand guide",
          body: "Colours, type, the slash and how to place the logo.",
          icon: "book",
          format: "PDF",
          status: "coming",
        },
        {
          title: "Fact sheet",
          body: "One page: what Academorix does, who it is for, its plans and where data is kept.",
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
      title: "One logo, two grounds",
      lede: "Keep clear space of one slash width on every side and never draw it under 96 pixels wide. Never stretch, recolour or put the logo on a busy photo.",
      grounds: [
        {
          ground: "light",
          caption: "On light grounds",
          files: [
            { label: "English, SVG", href: "/press/logos/academorix-logo-light.svg" },
            { label: "Arabic, SVG", href: "/press/logos/academorix-logo-arabic-light.svg" },
            { label: "Symbol, SVG", href: "/press/logos/academorix-symbol-light.svg" },
          ],
        },
        {
          ground: "dark",
          caption: "On dark grounds",
          files: [
            { label: "English, SVG", href: "/press/logos/academorix-logo-dark.svg" },
            { label: "Arabic, SVG", href: "/press/logos/academorix-logo-arabic-dark.svg" },
            { label: "Symbol, SVG", href: "/press/logos/academorix-symbol-dark.svg" },
          ],
        },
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
      lede: "A fictional academy and its people: every name and figure in these pictures is sample data.",
      items: [
        {
          frame: "browser",
          theme: "dark",
          src: "/shots/company/press-console.webp",
          width: 1600,
          height: 979,
          url: "app.academorix.com",
          alt: "The owner's overview in the console: athletes, attendance, money collected and overdue, staff cover gaps and safety counts for the term",
          caption: "The owner's overview in the console, Elite Sports Academy",
        },
        {
          frame: "phone",
          theme: "dark",
          src: "/shots/company/press-family-week.webp",
          width: 843,
          height: 1818,
          alt: "The family app's week for two children: football and karate sessions from Monday to Sunday, each with the child, the place and the reply, and one still waiting for an answer.",
          caption: "The family app on iPhone, the week view",
        },
        {
          frame: "browser",
          src: "/shots/company/press-academy-site.webp",
          width: 1600,
          height: 999,
          url: "elitesports.sites.academorix.com",
          alt: "Elite Sports Academy's own website: a green hero with the sports and three branches, and programme cards with ages, times, place, fee and availability",
          caption: "An academy website at elitesports.sites.academorix.com",
        },
        {
          frame: "tablet",
          theme: "dark",
          src: "/shots/company/press-coach-studio.webp",
          width: 1600,
          height: 1117,
          alt: "Coach Studio on an iPad: the board for Thursday's session, Press in pairs, 4 v 4, playing its three steps. Shirt numbers only, no names.",
          caption: "Coach Studio on iPad, a football drill",
        },
        {
          frame: "tablet",
          theme: "dark",
          src: "/shots/company/press-station.webp",
          width: 1600,
          height: 1112,
          alt: "The front-desk check-in station: arrivals for the 16:00 U10 Boys football session, children in session, a pickup released with a verified code, and the sessions later today.",
          caption: "The front-desk check-in station at the busiest hour",
        },
        {
          frame: "phone",
          theme: "dark",
          src: "/shots/company/press-coach-register.webp",
          width: 840,
          height: 1818,
          alt: "A coach marks the U12 Girls register on a phone: Present, Late, Absent or Excused for each athlete, saved as they go",
          caption: "A coach marking the register on a phone",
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
        { label: "Apps", value: "Web console, Mac and Windows, iPhone, iPad and Android" },
        { label: "Where data is kept", value: "United Arab Emirates", flag: "AE" },
      ],
      boilerplate: {
        heading: "About Academorix, {count} words",
        text: ABOUT_PARAGRAPH,
        copy: "Copy text",
        copied: "Copied",
      },
      contact: {
        heading: "Press contact",
        body: "Interviews, product questions and pictures for articles. A person replies.",
        email: HELLO,
      },
    },
  ],
};

export const DOCS: AnyDoc[] = [ABOUT, CONTACT, CAREERS, PRESS];
