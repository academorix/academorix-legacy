/**
 * Core `page` documents: home, the sports index, hubs (resources, legal) and company pages.
 * Area pages (safety, trust, AI, pricing) live in their own files.
 */
import { ACADEMY_PLANS, TRIAL_DAYS, TRIAL_PLAN } from "../../plan-facts";
import { REGISTRY_SPORTS } from "@academorix/domain";

import { DEMO_HREF, START_TRIAL_HREF, STATUS_URL } from "../../site";
import type { PageDoc } from "../schema";
import { SPORTS_FAQ_ANSWER } from "../sport-counts";
import { ABOUT } from "./about";
import { AI_HOME_SECTION } from "./ai";
import { LEGAL, legalCardSummary } from "./legal";
import { RESOURCES, RESOURCE_ICONS } from "./resources";
import { SAFETY_HOME_SECTION } from "./safety";
import { SPORT_DOCS } from "./sports";

const HOME: PageDoc = {
  _type: "page",
  _id: "page.home",
  slug: "home",
  path: "/",
  title: "Home",
  seo: {
    title: "Academorix — the operating system for sports academies",
    description:
      "Schedules, squads, attendance, progress, safeguarding and payments for every sport. One app for coaches, families and athletes, and a console for academy owners.",
  },
  sections: [
    {
      _type: "personaHero",
      _key: "hero",
      eyebrow: "The operating system for sports academies",
      title: "Every sport. One academy.",
      titleMark: "One",
      body: "Schedules, squads, attendance, progress, safe pickup and payments — for football pitches and swimming pools, dojos and courts, across every branch.",
      ctas: [
        { label: "Book a demo", href: DEMO_HREF, variant: "primary" },
        {
          label: `Start ${TRIAL_DAYS}-day free trial`,
          href: START_TRIAL_HREF,
          variant: "secondary",
        },
        { label: "Explore the platform", href: "/product", variant: "tertiary" },
      ],
      personas: [
        {
          key: "owner",
          label: "Owner",
          headline: "The whole academy on one screen",
          points: [
            "Every branch's sessions, athletes and capacity",
            "Collected, due and overdue in one ledger",
            "Ratio and credential alerts before they bite",
          ],
          phone: "owner",
          console: "overview",
          href: "/solutions/academy-owners",
          linkLabel: "Academorix for academy owners",
        },
        {
          key: "coach",
          label: "Coach",
          headline: "Run the session, not the admin",
          points: [
            "Today's sessions and who's actually coming",
            "The register in a few taps, even offline",
            "Assess players on their sport's own card",
          ],
          phone: "coach",
          console: "schedule",
          href: "/solutions/coaches",
          linkLabel: "Academorix for coaches",
        },
        {
          key: "parent",
          label: "Family",
          headline: "Every child, one calm app",
          points: [
            "All your children's weeks together",
            "Reply going or not going in one tap",
            "Pay invoices and see every receipt",
          ],
          phone: "family",
          console: "finance",
          href: "/solutions/families",
          linkLabel: "Academorix for families",
        },
        {
          key: "athlete",
          label: "Athlete",
          headline: "Your card, your progress",
          points: [
            "A card shaped by your sport",
            "Attendance streaks and gradings",
            "What to work on next, from your coach",
          ],
          phone: "athlete",
          console: "progress",
          href: "/solutions/athletes",
          linkLabel: "Academorix for athletes",
        },
      ],
    },
    {
      _type: "facts",
      _key: "facts",
      title: "Academorix at a glance",
      items: [
        {
          value: String(REGISTRY_SPORTS.length),
          label: "sports coded in the registry, plus a universal profile for any other",
        },
        { value: "4", label: "personas: owner, coach, family and athlete" },
        { value: "4", label: "access layers: academy, branch, team, person" },
        { value: "2", label: "languages written first-hand, with right-to-left" },
      ],
    },
    {
      // Empty until a club gives written permission: logos render only with
      // `permissionConfirmed` ticked in Sanity. No club names or logos are assumed.
      _type: "trustLogos",
      _key: "logos",
      eyebrow: "Academies on Academorix",
    },
    {
      _type: "dayTimeline",
      _key: "day",
      eyebrow: "A day at the academy",
      title: "From sign-up to receipt, one thread",
      titleMark: "one thread",
      lede: "Follow one child through one day. Every step is recorded once and shown to the right people — nobody re-types anything.",
      steps: [
        {
          key: "registration",
          time: "09:12",
          title: "Registration",
          who: "Guardian · app",
          body: "Mariam registers Lina for U10 Swim. Photo and medical consent are recorded with the registration, not in a separate form.",
          pictogram: "guardian",
        },
        {
          key: "session",
          time: "15:00",
          title: "Session reminder",
          who: "Coach · app",
          body: "Families get one reminder and reply going or not going. The coach sees the count before picking the squad.",
          pictogram: "session",
        },
        {
          key: "attendance",
          time: "17:05",
          title: "Attendance",
          who: "Coach · offline",
          body: "The register is taken at the poolside with no signal and syncs later. Late and excused are recorded, not guessed.",
          pictogram: "attendance",
        },
        {
          key: "progress",
          time: "17:50",
          title: "Progress",
          who: "Head coach · console",
          body: "The assessment lands on the sport's own card. The head coach reviews it before the family sees the change.",
          pictogram: "athlete",
        },
        {
          key: "payment",
          time: "21:14",
          title: "Payment",
          who: "Payer · app",
          body: "The term invoice is paid by card. Both guardians see the receipt; only the payer is charged.",
          pictogram: "payment",
        },
      ],
    },
    {
      _type: "sportSwitcher",
      _key: "sports",
      anchor: "sports",
      tone: "muted",
      eyebrow: "Every sport, its own card",
      title: "Switch sport, watch the card change",
      lede: "One player card, driven by the sport registry. Football gets a rating card, swimming a lane card with PBs, karate a belt card — the brand stays, the sport changes the pattern, pictogram and words.",
      sports: [...REGISTRY_SPORTS, "generic"],
      link: { label: "Explore every sport", href: "/sports" },
    },
    SAFETY_HOME_SECTION,
    {
      _type: "academyCharts",
      _key: "insight",
      eyebrow: "See the academy",
      title: "Know which days fill and who owes what",
      lede: "Attendance by day and week, and collections against overdue — the console turns the week's records into two charts an owner reads in seconds.",
      note: "Demo data in the shape of a real academy's records. Your console shows your own.",
    },
    AI_HOME_SECTION,
    {
      _type: "comparison",
      _key: "compare",
      eyebrow: "Why switch",
      title: "Academorix vs the usual toolkit",
      lede: "Most academies run on spreadsheets and group chats, or on gym software built for memberships rather than athletes.",
      columns: [
        { key: "academorix", label: "Academorix", highlight: true },
        { key: "diy", label: "Spreadsheets + WhatsApp" },
        { key: "gym", label: "Generic gym software" },
      ],
      rows: [
        { feature: "Sport-specific progress cards", values: ["yes", "no", "no"] },
        { feature: "Squads, fixtures and RSVP together", values: ["yes", "partial", "partial"] },
        {
          feature: "Attendance register that works offline",
          values: ["yes", { text: "Paper" }, "no"],
        },
        { feature: "Safe pickup with one-time codes", values: ["yes", "no", "no"] },
        { feature: "Families see who viewed their child's data", values: ["yes", "no", "no"] },
        { feature: "Guardian copied on every coach message", values: ["yes", "no", "no"] },
        { feature: "One account for several children", values: ["yes", "no", "partial"] },
        { feature: "Card payments with automatic reminders", values: ["yes", "no", "yes"] },
        { feature: "Branches with scoped staff access", values: ["yes", "no", "partial"] },
        { feature: "Arabic, right to left", values: ["yes", "partial", "partial"] },
      ],
      note: "Based on typical setups. Individual products vary — ask us to compare against yours in a demo.",
    },
    {
      _type: "rtlDemo",
      _key: "rtl",
      eyebrow: "English and العربية",
      title: "Right to left, done properly",
      lede: "Arabic isn't a translation layer bolted on. Layout, navigation and numbers mirror correctly, and every string is written first-hand.",
      points: [
        "The whole layout mirrors — tabs, cards, progress bars and arrows",
        "Each family chooses their language; the academy doesn't have to",
        "Times and amounts stay readable in both directions",
      ],
    },
    {
      _type: "appShowcase",
      _key: "app",
      anchor: "app",
      eyebrow: "One app, three personas",
      title: "The academy in their pocket",
      lede: "Coaches, families and athletes share one app. It opens on what matters to each of them, and anyone who is both a coach and a guardian switches in one tap.",
      carouselLabel: "App screens",
      slides: [
        {
          persona: "coach",
          title: "Coach",
          caption: "Next session, replies, attendance due.",
          screenLabel: "Coach's Today screen",
        },
        {
          persona: "family",
          title: "Family",
          caption: "Every child's week, RSVP and invoices.",
          screenLabel: "Family home screen with two children and an invoice",
        },
        {
          persona: "athlete",
          title: "Athlete",
          caption: "Progress card and attendance this term.",
          screenLabel: "Athlete progress screen with a rating card",
        },
      ],
    },
    {
      _type: "pricingTeaser",
      _key: "pricing",
      eyebrow: "Pricing",
      title: "Try it free, then grow into it",
      titleMark: "grow into it",
      lede: `Four plans, sized by athletes, branches and staff, and a ${TRIAL_DAYS}-day free trial with every ${ACADEMY_PLANS[TRIAL_PLAN].name} feature. Guardian safety and the coach, family and athlete apps are in every plan.`,
      link: { label: "See pricing and compare plans", href: "/pricing" },
    },
    {
      _type: "faq",
      _key: "faq",
      eyebrow: "Questions",
      title: "Before you book a demo",
      structuredData: true,
      items: [
        {
          q: "What is Academorix?",
          a: "The operating system for sports academies: scheduling, attendance, player development, safeguarding and payments in one platform — a mobile app for coaches, families and athletes, and a web console for owners and admins.",
        },
        {
          q: "Which sports does it support?",
          // Counted from the registry and the sport pages (`../sport-counts.ts`), never typed.
          a: SPORTS_FAQ_ANSWER,
        },
        {
          q: "How is children's data protected?",
          a: "Access is scoped to each person's role, medical details are shown only to the right coaches, families can see who viewed their child's data, and child data stays out of product analytics. The Trust center has the detail.",
        },
        {
          q: "Can we move over from spreadsheets?",
          a: "Yes. We help you import squads, athletes and guardians, and families are invited to the app by email or phone.",
        },
        {
          q: "Does it work for several branches?",
          a: "Yes. Branches, divisions and teams form one tree; each person sees the part of it their role allows.",
        },
      ],
    },
    {
      _type: "cta",
      _key: "cta",
      title: "Bring your whole academy with you",
      body: `Start a ${TRIAL_DAYS}-day free trial with every ${ACADEMY_PLANS[TRIAL_PLAN].name} feature and no card, or see Academorix with your own sports, branches and squads in a 30-minute demo.`,
      primary: { label: "Book a demo", href: DEMO_HREF },
      secondary: { label: `Start ${TRIAL_DAYS}-day free trial`, href: START_TRIAL_HREF },
    },
  ],
};

const SPORTS_INDEX: PageDoc = {
  _type: "page",
  _id: "page.sports",
  slug: "sports",
  path: "/sports",
  title: "Sports",
  seo: {
    title: "Every sport, its own card",
    description:
      "Football, swimming, tennis, basketball and martial arts — each with its own words, assessments and player card. Any other sport runs on the universal profile.",
  },
  sections: [
    {
      _type: "hero",
      _key: "hero",
      eyebrow: "Sports",
      title: "Speaks your sport",
      titleMark: "your",
      body: "A football coach runs a Match on a Pitch; a karate sensei runs a Grading in a Dojo. Each sport brings its own words, its own assessments and its own card — from one registry, with no forks.",
      pattern: "grid",
      pictogram: "sport-other",
      visual: "pictogram",
      ctas: [
        { label: "Book a demo", href: DEMO_HREF, variant: "primary" },
        { label: "See the cards", href: "#cards", variant: "tertiary" },
      ],
    },
    {
      _type: "linkGrid",
      _key: "list",
      eyebrow: "Pick a sport",
      title: "Sports in Academorix",
      columns: 3,
      items: SPORT_DOCS.map((d) => ({
        title: d.title,
        body: d.summary,
        href: `/sports/${d.slug}`,
        pictogram: d.pictogram,
        badge: d.status === "roadmap" ? "Planned card" : undefined,
      })),
    },
    {
      _type: "cardGallery",
      _key: "cards",
      anchor: "cards",
      tone: "night",
      eyebrow: "Card gallery",
      title: "Seven layouts, one component",
      lede: "Swipe through every card layout. Registry sports are live today; planned cards are previews. All athletes are illustrative, first names only.",
      sports: [...SPORT_DOCS.map((d) => d.slug), "generic"],
    },
    {
      _type: "prose",
      _key: "registry",
      eyebrow: "How it works",
      title: "One registry, no forks",
      blocks: [
        {
          heading: "Behaviour lives in code, words can be relabelled",
          paragraphs: [
            "Each sport's terminology, capabilities, scoring and attributes are versioned code, identical for every academy. An academy switches sports on and may rename a term — Squad to Team, say — but never changes how the sport behaves.",
          ],
          bullets: [
            "Not coded yet? The universal profile runs sessions, attendance and progress from day one",
            "Attribute sets are versioned, so last season's records keep the version they were recorded under",
            "A sport with active enrolments can't be switched off by accident",
          ],
        },
      ],
    },
    {
      _type: "cta",
      _key: "cta",
      title: "Running more than one sport?",
      body: "Multi-sport academies run every programme in one place — one family account, one invoice, every card.",
      primary: { label: "Book a demo", href: DEMO_HREF },
      secondary: { label: "Multi-sport centres", href: "/solutions/multi-sport-centres" },
    },
  ],
};

const RESOURCES_HUB: PageDoc = {
  _type: "page",
  _id: "page.resources",
  slug: "resources",
  path: "/resources",
  title: "Resources",
  seo: {
    title: "Resources",
    description: "Guides, templates, help and the changelog for academies running on Academorix.",
  },
  sections: [
    {
      _type: "hero",
      _key: "hero",
      eyebrow: "Resources",
      title: "Learn, plan, get help",
      titleMark: "help",
      body: "Playbooks and templates for running an academy, help for every persona, and a public record of what shipped.",
      visual: "none",
      pattern: "grid",
    },
    {
      _type: "linkGrid",
      _key: "all",
      columns: 4,
      items: [
        ...RESOURCES.map((r) => ({
          title: r.title,
          body: r.summary,
          href: `/resources/${r.slug}`,
          icon: RESOURCE_ICONS[r.slug],
        })),
        {
          title: "System status",
          body: "Live uptime and incident history for the app and the console.",
          href: STATUS_URL,
          icon: "pulse",
        },
      ],
    },
  ],
};

const LEGAL_HUB: PageDoc = {
  _type: "page",
  _id: "page.legal",
  slug: "legal",
  path: "/legal",
  title: "Legal",
  seo: { title: "Legal", description: "Terms, privacy, data processing and cookies." },
  sections: [
    {
      _type: "hero",
      _key: "hero",
      tone: "default",
      eyebrow: "Company",
      title: "Legal",
      body: "Terms, privacy, data processing and cookies from Figentra Technologies LLC, which operates Academorix. The terms, privacy policy and data processing agreement are version 1.0, effective 1 December 2026; a document marked Draft is still awaiting legal review. If a translation differs from the English version, the English version prevails.",
      visual: "none",
    },
    {
      _type: "linkGrid",
      _key: "docs",
      columns: 2,
      items: [
        ...LEGAL.map((l) => ({
          title: l.title,
          body: legalCardSummary(l),
          href: `/legal/${l.slug}`,
          icon: "file" as const,
          // v1.0 (terms, privacy, DPA) is approved: only a document still in review says Draft.
          ...(l.translationFinal?.length ? {} : { badge: "Draft" }),
        })),
        {
          title: "Trust center",
          body: "Security practices, data residency, sub-processors and the certification roadmap.",
          href: "/trust",
          icon: "shield" as const,
        },
      ],
    },
  ],
};

// ABOUT lives in ./about.ts (the About page's own structure).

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
      body: "We care about craft, accessibility and getting the details right for families.",
      visual: "none",
      pattern: "track",
    },
    {
      _type: "cta",
      _key: "roles",
      title: "Want to work with us?",
      body: "Every role we open is posted here with its description, location and salary range. Until one fits, tell us about yourself through the contact page — we read every message.",
      primary: { label: "Contact us", href: "/contact" },
      secondary: { label: "About Academorix", href: "/about" },
    },
  ],
};

const DOWNLOAD: PageDoc = {
  _type: "page",
  _id: "page.download",
  slug: "download",
  path: "/download",
  title: "Download",
  seo: {
    title: "Download Academorix for Mac, Windows, iPhone and Android",
    description:
      "Get the Academorix apps: the console for academy staff on Mac and Windows, and the app for coaches, families and athletes on iPhone, iPad and Android.",
  },
  sections: [
    {
      _type: "hero",
      _key: "hero",
      eyebrow: "Download",
      title: "Academorix on every device",
      titleMark: "every device",
      body: "The console for academy staff on Mac and Windows. The app for coaches, families and athletes on iPhone, iPad and Android. Free to download; you sign in with the account your academy invited.",
      visual: "none",
      pattern: "track",
    },
    {
      _type: "appDownloads",
      _key: "apps",
      anchor: "apps",
      eyebrow: "All downloads",
      title: "Choose your device",
      titleMark: "device",
      leadTitle: "Get Academorix for {platform}",
      leadFallback: "Get the Academorix apps",
      leadFallbackBody: "Choose your device below. Each app signs in with the same account.",
      platforms: [
        {
          _key: "mac",
          platform: "mac",
          name: "Mac",
          audience: "The console for academy staff",
          requirements: "macOS 10.13 or later, on Apple silicon or Intel.",
        },
        {
          _key: "windows",
          platform: "windows",
          name: "Windows",
          audience: "The console for academy staff",
          requirements: "Windows 10 or 11, 64-bit (x64 or Arm).",
        },
        {
          _key: "ios",
          platform: "ios",
          name: "iPhone and iPad",
          audience: "For coaches, families and athletes",
          requirements: "iOS or iPadOS 16.4 or later.",
        },
        {
          _key: "android",
          platform: "android",
          name: "Android",
          audience: "For coaches, families and athletes",
          requirements: "Android 7.0 or later.",
        },
      ],
      download: "Download for {platform}",
      comingSoon: "Coming soon",
      notify: "Email me when it's ready",
      requirementsLabel: "Requires",
      benefitsTitle: "What you get in the app",
      benefits: [
        "Notifications the moment a session moves, a payment lands or a message arrives.",
        "One tap from your dock, taskbar or home screen, and you stay signed in.",
        "Updates install themselves, so every device runs the latest version.",
      ],
      firstLaunchTitle: "Your first launch",
      firstLaunch: [
        "On a Mac, open the download and drag Academorix to Applications. The Mac app is signed with our Apple Developer ID and notarised by Apple, so it opens like any other app. On Windows, run the installer; it is not code signed yet, so Windows may warn about an unknown publisher: choose More info, then Run anyway.",
        "Then sign in with the email or phone your academy invited. On a computer, the app opens your browser to confirm it is you, once.",
      ],
    },
    {
      _type: "appBeta",
      _key: "beta",
      anchor: "beta",
      eyebrow: "Beta",
      title: "Join the app beta",
      titleMark: "beta",
      body: "We're testing the apps with our first academies. Join the beta and we'll email you an invitation: TestFlight on iPhone and iPad, Google Play testing on Android. Choose Mac or Windows and we'll email you the day the desktop app is ready.",
      points: [
        "Free for families and athletes",
        "Sign in with the account your academy invited you with",
        "Tell us what works and what doesn't — we read every report",
      ],
    },
    {
      _type: "desktopDownloads",
      _key: "desktop",
      anchor: "desktop",
      eyebrow: "Desktop",
      title: "The console on your desktop",
      titleMark: "desktop",
      body: "For academy staff: the same console as the web, in its own window, with automatic updates. One Mac download runs on Apple silicon and Intel, signed with our Apple Developer ID and notarised by Apple. Check a download against its SHA-256 checksum before you install it.",
      checksumLabel: "SHA-256",
      unavailable:
        "The desktop app for Mac and Windows is coming soon as a direct download from this page. Until then, the console works in any modern browser.",
    },
    {
      _type: "featureGrid",
      _key: "install",
      anchor: "install",
      eyebrow: "Install from the browser",
      title: "Install the console",
      titleMark: "Install",
      lede: "No download needed: install the console from your browser and it opens in its own window, like an app. Sign in first, then:",
      columns: 4,
      items: [
        {
          title: "Chrome or Edge",
          body: "On a computer or Android phone, choose Install in the address bar (or the menu → Install Academorix), then Install.",
          icon: "globe",
        },
        {
          title: "Safari on a Mac",
          body: "Choose File → Add to Dock (macOS Sonoma or later), then Add.",
          icon: "console",
        },
        {
          title: "Safari on iPhone or iPad",
          body: "Tap Share, then Add to Home Screen, then Add.",
          icon: "phone",
        },
        {
          title: "Firefox",
          body: "If Firefox offers no install option on your computer, use Chrome, Edge or Safari, or keep the console in a pinned tab.",
          icon: "warning",
        },
      ],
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
      body: "Choose the route that fits — we'll get you to the right person.",
      visual: "none",
      pattern: "grid",
      ctas: [{ label: "Book a demo", href: DEMO_HREF, variant: "primary" }],
    },
    {
      _type: "linkGrid",
      _key: "routes",
      columns: 4,
      items: [
        {
          title: "Sales and demos",
          body: "Schools, multi-branch academies and enterprise pricing.",
          href: DEMO_HREF,
          icon: "briefcase",
        },
        {
          title: "Help for families",
          body: "Your academy is your first stop — the help center covers the app.",
          href: "/resources/help",
          icon: "persons",
        },
        {
          title: "Data and privacy",
          body: "DPA requests, sub-processors and data questions.",
          href: "/trust",
          icon: "lock",
        },
        {
          title: "Safeguarding",
          body: "How concerns reach the academy's designated safeguarding lead.",
          href: "/safety",
          icon: "shield",
        },
      ],
    },
  ],
};

/** `/solutions`: the index of role and organisation pages. */
export const SOLUTIONS_INDEX: PageDoc = {
  _type: "page",
  _id: "page.solutions",
  slug: "solutions",
  path: "/solutions",
  title: "Solutions",
  seo: {
    title: "Solutions by role and organisation",
    description:
      "Academorix for academy owners, coaches, families and athletes, and for sports academies, clubs, schools, swim schools, multi-sport centres and gyms.",
  },
  sections: [
    {
      _type: "hero",
      _key: "hero",
      eyebrow: "Solutions",
      title: "Built for everyone on the team",
      titleMark: "everyone",
      body: "Start with who you are, or with the kind of organisation you run. Each page shows the jobs Academorix takes off your plate, with the screens you'll use.",
      ctas: [
        { label: "Book a demo", href: "/demo", variant: "primary" },
        { label: "Browse by organisation", href: "#organisations", variant: "secondary" },
      ],
    },
    {
      _type: "solutionIndex",
      _key: "roles",
      anchor: "roles",
      eyebrow: "By role",
      title: "Find your role",
      lede: "Owners run the console; coaches, families and athletes use the app.",
      kind: "role",
      large: true,
      exploreLabel: "Explore",
    },
    {
      _type: "solutionIndex",
      _key: "organisations",
      anchor: "organisations",
      eyebrow: "By organisation",
      title: "Find your organisation",
      lede: "Schools, swim schools and clubs work differently. These pages cover terms, billing, procurement and integrations for each.",
      kind: "organisation",
      tone: "muted",
      exploreLabel: "Explore",
    },
  ],
};

export const CORE_PAGES: PageDoc[] = [
  HOME,
  SPORTS_INDEX,
  RESOURCES_HUB,
  LEGAL_HUB,
  ABOUT,
  CAREERS,
  CONTACT,
  DOWNLOAD,
];
