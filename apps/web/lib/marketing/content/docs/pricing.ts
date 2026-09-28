/**
 * Pricing page document. Owned by the pricing work stream.
 *
 * Every amount is integer minor units, authored per currency (not FX-converted at runtime).
 * Every price and commercial claim is marked `// TODO confirm with owner` — none is final.
 */
import type { PageDoc, PriceTable } from "../schema";

/** Minor units per currency, e.g. `p(750_00, 750_00, 205_00)` = AED 750 / SAR 750 / USD 205. */
const p = (AED: number, SAR: number, USD: number): PriceTable => ({ AED, SAR, USD });

export const PRICING_PAGES: PageDoc[] = [
  {
    _type: "page",
    _id: "page.pricing",
    slug: "pricing",
    path: "/pricing",
    title: "Pricing",
    seo: {
      title: "Pricing",
      description:
        "Plans for sports academies of every size, priced in AED, SAR or USD. The coach, family and athlete app is included in every plan.",
    },
    sections: [
      {
        _type: "pricingPlans",
        _key: "plans",
        anchor: "plans",
        tone: "night",
        isPageHeading: true,
        eyebrow: "Pricing",
        title: "Pay for the academy you run",
        titleMark: "you run",
        lede: "Three plans, sized by branches and athletes. Every plan includes the app for coaches, families and athletes.",
        annualMonthsCharged: 10, // TODO confirm with owner — annual = 10 months charged ("save 2 months")
        regions: [
          {
            currency: "AED",
            label: "AED",
            region: "United Arab Emirates",
            taxNote: "Prices in UAE dirhams, excluding VAT at 5%.", // TODO confirm with owner
          },
          {
            currency: "SAR",
            label: "SAR",
            region: "Saudi Arabia",
            taxNote: "Prices in Saudi riyals, excluding VAT at 15%.", // TODO confirm with owner
          },
          {
            currency: "USD",
            label: "USD",
            region: "Other regions",
            taxNote: "Prices in US dollars. Taxes as applicable in your country.", // TODO confirm with owner
          },
        ],
        plans: [
          {
            id: "starter",
            name: "Starter",
            forWho: "A single-branch academy getting off spreadsheets.",
            monthly: p(750_00, 750_00, 205_00), // TODO confirm with owner
            limits: "1 branch included · up to 150 athletes", // TODO confirm with owner
            maxAthletes: 150, // TODO confirm with owner
            includedBranches: 1, // TODO confirm with owner
            features: [
              "Coach, family and athlete app",
              "Scheduling, RSVP and reminders",
              "Attendance, including offline",
              "Progress cards for every sport",
              "Invoices and card payments",
            ],
            cta: { label: "Book a demo", href: "/demo?plan=starter" },
          },
          {
            id: "academy",
            name: "Academy",
            forWho: "Growing academies with several branches and programmes.",
            monthly: p(1_950_00, 1_950_00, 530_00), // TODO confirm with owner
            limits: "5 branches included · up to 750 athletes", // TODO confirm with owner
            maxAthletes: 750, // TODO confirm with owner
            includedBranches: 5, // TODO confirm with owner
            features: [
              "Everything in Starter",
              "Branches, divisions and scoped staff roles",
              "Recurring memberships and arrears",
              "NFC wristbands and QR check-in",
              "Safeguarding and medical records",
              "Reports by branch and programme",
            ],
            cta: { label: "Book a demo", href: "/demo?plan=academy" },
            featured: true,
            badge: "Most popular", // TODO confirm with owner — popularity claim
          },
          {
            id: "enterprise",
            name: "Enterprise",
            forWho: "Multi-brand groups, federations and school partnerships.",
            monthly: null,
            limits: "Unlimited branches and athletes", // TODO confirm with owner
            maxAthletes: null,
            includedBranches: null,
            features: [
              "Everything in Academy",
              "Several divisions and regions",
              "Venue booking and utilisation",
              "Single sign-on and API access",
              "Named success manager and onboarding",
            ],
            cta: { label: "Talk to us", href: "/demo?plan=enterprise" },
          },
        ],
        assurances: [
          "No setup fee", // TODO confirm with owner
          "Monthly plans cancel any time", // TODO confirm with owner
          "Free for families to use", // TODO confirm with owner
        ],
        note: "Illustrative while we onboard our first academies — we confirm pricing for your academy on the demo call.", // TODO confirm with owner
      },
      {
        _type: "pricingEstimator",
        _key: "estimator",
        anchor: "estimate",
        eyebrow: "Estimator",
        title: "Estimate your monthly price",
        titleMark: "monthly price",
        lede: "Move the sliders to your size. We pick the lowest-cost plan that fits and add extra branches where you need them.",
        athletes: { label: "Athletes", min: 10, max: 1000, step: 10, initial: 220 },
        branches: { label: "Branches", min: 1, max: 12, step: 1, initial: 2 },
        extraBranchAddOn: "extra-branch",
        note: "Estimate only, before tax. Your quote is confirmed on the demo call.", // TODO confirm with owner
        overLimit: {
          title: "You're Enterprise-sized",
          body: "Above the largest self-serve plan we price with you, based on your branches, programmes and rollout.",
          cta: { label: "Talk to sales", href: "/contact" },
        },
        cta: { label: "Get an exact quote", href: "/demo" },
      },
      {
        _type: "pricingComparison",
        _key: "compare",
        anchor: "compare",
        tone: "muted",
        eyebrow: "Compare plans",
        title: "Everything in each plan",
        titleMark: "each plan",
        lede: "Grouped by module. Limits are per academy account.",
        planIds: ["starter", "academy", "enterprise"],
        groups: [
          {
            module: "Scheduling & attendance",
            pictogram: "schedule",
            rows: [
              {
                feature: "Sessions, classes and recurring schedules",
                values: ["yes", "yes", "yes"],
              },
              { feature: "RSVP and reminders", values: ["yes", "yes", "yes"] },
              { feature: "Attendance, including offline", values: ["yes", "yes", "yes"] },
              { feature: "NFC wristband and QR check-in", values: ["no", "yes", "yes"] },
              { feature: "Venue booking and utilisation", values: ["no", "no", "yes"] },
            ],
          },
          {
            module: "Player development",
            pictogram: "athlete",
            rows: [
              { feature: "Progress cards for every sport", values: ["yes", "yes", "yes"] },
              { feature: "Coach notes and goals", values: ["yes", "yes", "yes"] },
              { feature: "Assessments and exams", values: ["no", "yes", "yes"] },
            ],
          },
          {
            module: "Payments & wallet",
            pictogram: "payment",
            rows: [
              { feature: "Invoices and card payments", values: ["yes", "yes", "yes"] },
              { feature: "Recurring memberships and arrears", values: ["no", "yes", "yes"] },
              { feature: "Family wallet and sibling billing", values: ["no", "yes", "yes"] },
              {
                feature: "Card processing",
                values: [
                  { text: "Stripe fees apply" },
                  { text: "Stripe fees apply" },
                  { text: "Stripe fees apply" },
                ],
              },
            ],
          },
          {
            module: "Communication",
            pictogram: "message",
            rows: [
              { feature: "In-app messages and announcements", values: ["yes", "yes", "yes"] },
              { feature: "Push notifications", values: ["yes", "yes", "yes"] },
              {
                feature: "SMS and WhatsApp",
                values: [{ text: "Add-on" }, { text: "Add-on" }, { text: "Add-on" }],
              }, // TODO confirm with owner
            ],
          },
          {
            module: "Safeguarding",
            pictogram: "guardian",
            rows: [
              {
                feature: "Guardian consent and pickup authorisation",
                values: ["yes", "yes", "yes"],
              },
              { feature: "Safeguarding and medical records", values: ["no", "yes", "yes"] },
              { feature: "Incident log with restricted access", values: ["no", "yes", "yes"] },
            ],
          },
          {
            module: "Reports",
            pictogram: "report",
            rows: [
              { feature: "Attendance and revenue reports", values: ["yes", "yes", "yes"] },
              { feature: "Reports by branch and programme", values: ["no", "yes", "yes"] },
              {
                feature: "Data export",
                values: [{ text: "CSV" }, { text: "CSV" }, { text: "CSV and API" }],
              },
            ],
          },
          {
            module: "Branches & access",
            pictogram: "venue",
            rows: [
              {
                feature: "Branches included",
                values: [{ text: "1" }, { text: "5" }, { text: "Unlimited" }],
              }, // TODO confirm with owner
              {
                feature: "Athletes",
                values: [{ text: "Up to 150" }, { text: "Up to 750" }, { text: "Unlimited" }],
              }, // TODO confirm with owner
              { feature: "Divisions and scoped staff roles", values: ["no", "yes", "yes"] },
              { feature: "Single sign-on", values: ["no", "no", "yes"] },
              { feature: "API access", values: ["no", "no", "yes"] },
            ],
          },
          {
            module: "Support",
            pictogram: "coach",
            rows: [
              {
                feature: "Onboarding help to import athletes and squads",
                values: ["yes", "yes", "yes"],
              }, // TODO confirm with owner
              {
                feature: "Support channel",
                values: [
                  { text: "Email" },
                  { text: "Email and chat" },
                  { text: "Named success manager" },
                ],
              }, // TODO confirm with owner
            ],
          },
        ],
        note: "Plan contents may change before launch; the demo call confirms what's in your plan.", // TODO confirm with owner
      },
      {
        _type: "pricingAddOns",
        _key: "add-ons",
        anchor: "add-ons",
        eyebrow: "Add-ons",
        title: "Add what you need",
        titleMark: "what you need",
        lede: "Priced per month, on any plan.",
        items: [
          {
            id: "extra-branch",
            name: "Extra branch",
            body: "One more branch beyond your plan's allowance, with its own schedule, staff roles and reports.",
            price: p(250_00, 250_00, 69_00), // TODO confirm with owner
            unit: "per branch / month",
            pictogram: "venue",
          },
          {
            id: "messaging",
            name: "SMS & WhatsApp bundle",
            body: "1,000 SMS or WhatsApp messages a month for reminders and announcements to families without the app.",
            price: p(150_00, 150_00, 41_00), // TODO confirm with owner
            unit: "per 1,000 messages / month",
            pictogram: "message",
          },
          {
            id: "ai",
            name: "AI assistant",
            body: "Drafts session plans, progress notes and family updates for coaches to review.",
            price: null,
            badge: "Coming soon",
            pictogram: "next",
          },
        ],
        note: "Carrier and WhatsApp pricing may vary by country.", // TODO confirm with owner
      },
      {
        _type: "pricingEnterprise",
        _key: "enterprise",
        anchor: "enterprise",
        eyebrow: "Schools & enterprise",
        title: "Running schools, federations or several brands?",
        titleMark: "several brands",
        body: "We price larger rollouts with you: regions, divisions, single sign-on and a named success manager.",
        points: [
          "School partnerships and after-school programmes",
          "Federations and multi-brand groups",
          "Data migration and staff training",
          "Invoiced billing",
        ],
        cta: { label: "Talk to sales", href: "/contact" },
        pictogram: "class",
      },
      {
        _type: "faq",
        _key: "faq",
        anchor: "faq",
        eyebrow: "Questions",
        title: "Pricing questions",
        structuredData: true,
        items: [
          {
            q: "Do families pay to use the app?",
            a: "No. The coach, family and athlete app is included in every plan. Families only pay the fees your academy sets.", // TODO confirm with owner
          },
          {
            q: "What counts as an athlete?",
            a: "An athlete with an active membership in the month. Archived athletes and their history don't count towards your limit.", // TODO confirm with owner
          },
          {
            q: "How does annual billing work?",
            a: "You pay for ten months and get twelve. Monthly plans can be cancelled at the end of any billing month.", // TODO confirm with owner
          },
          {
            q: "Which currency will we be billed in, and is VAT included?",
            a: "Academies in the UAE are billed in AED plus 5% VAT, in Saudi Arabia in SAR plus 15% VAT, and elsewhere in USD with taxes as applicable.", // TODO confirm with owner
          },
          {
            q: "How do card payments from families work?",
            a: "Payments are processed by Stripe and settle to your academy's own account. Stripe's processing fees apply and are shown before you switch payments on.", // TODO confirm with owner
          },
          {
            q: "Is there a setup fee?",
            a: "No. Onboarding help to import your athletes and squads is included in every plan.", // TODO confirm with owner
          },
          {
            q: "Can we change plan later?",
            a: "Yes. Move up or down at the end of any billing period; your data, history and settings come with you.", // TODO confirm with owner
          },
          {
            q: "Are these prices final?",
            a: "They're illustrative while we onboard our first academies. We confirm pricing for your academy on the demo call.",
          },
        ],
      },
      {
        _type: "cta",
        _key: "cta",
        title: "Get a price for your academy",
        body: "We'll size the plan to your branches and athletes, and show you the app with your own sports.",
        primary: { label: "Book a demo", href: "/demo" },
        secondary: { label: "Compare plans", href: "#compare" },
      },
    ],
  },
];
