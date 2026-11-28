/**
 * The earlier trust page document and the home-page safety teaser (`/safety` is
 * `docs/land/safety.ts`; the earlier page document was replaced by it and removed). Owned by the safety work
 * stream. Every claim is what the product enforces; nothing here claims a certification,
 * audit or regulator approval. Example children: first names only, no school or location.
 */
import type { PageDoc, SafetyHighlightSection } from "../schema";
import { DATA_LOCATION } from "@academorix/domain/company-facts";

const DL_EN = DATA_LOCATION.en;

const TRUST: PageDoc = {
  _type: "page",
  _id: "page.trust",
  slug: "trust",
  path: "/trust",
  title: "Trust center",
  seo: {
    title: "Trust center: security, residency and privacy",
    description:
      "How Academorix protects academy and family data: security, hosting, sub-processors, DPAs, SOC 2 status and responsible disclosure.",
  },
  sections: [
    {
      _type: "hero",
      _key: "hero",
      tone: "night",
      eyebrow: "Trust center",
      title: "How we look after your data",
      titleMark: "your data",
      body: "Academies trust us with children's records. This page sets out how we protect them, where they live, who helps us run the service, and what we're working towards. We'll keep it current as we grow. Academorix is a brand of Figentra Technologies LLC.",
      ctas: [
        { label: "Request a DPA", href: "#dpa", variant: "primary" },
        { label: "Guardian safety features", href: "/safety", variant: "tertiary" },
      ],
      pattern: "grid",
      visual: "none",
    },
    {
      _type: "trustPractices",
      _key: "practices",
      anchor: "security",
      eyebrow: "Security practices",
      title: "What we do, every day",
      titleMark: "every day",
      lede: "These are our working practices and commitments. Where something is still being built, we say so.",
      items: [
        {
          icon: "lock",
          title: "Encryption in transit and at rest",
          body: "Traffic uses TLS. Databases, backups and file storage are encrypted at rest.",
        },
        {
          icon: "key",
          title: "Least-privilege access",
          body: "Staff access to production is limited to named people who need it, is time-bound, and is reviewed.",
        },
        {
          icon: "file",
          title: "Audit logging",
          body: "Access to athlete records is written to an audit log. Families can read the part about their own child.",
        },
        {
          icon: "database",
          title: "Backups and recovery",
          body: `Data is backed up automatically ${DL_EN.short}.`,
        },
        {
          icon: "persons",
          title: "Tenant isolation",
          body: "Each academy's data is isolated in the application and again in the database by row-level security, so a missed filter returns nothing.",
        },
        {
          icon: "fingerprint",
          title: "Strong sign-in",
          body: "Accounts support two-factor sign-in and passkeys, and academies can require two-factor for every admin.",
        },
      ],
    },
    {
      _type: "dataResidency",
      _key: "residency",
      anchor: "residency",
      tone: "muted",
      eyebrow: "Data residency",
      title: "Your data is hosted in Doha, Qatar",
      titleMark: "Doha, Qatar",
      lede: "Academy records, files and backups are hosted on Google Cloud in Doha, Qatar (region me-central1). We intend to move them to Amazon Web Services in the UAE (region me-central-1), with at least 14 days' written notice. If an academy turns AI on, the questions and the records needed to answer them are processed by Anthropic's Claude API in the United States. Enterprise customers can discuss other data locations with us.",
      stores: ["Athlete and family records", "Files and media", "Backups", "Audit log"],
      points: [
        {
          icon: "globe",
          title: "No silent moves",
          body: "We don't move a customer's data to another region without telling them first.",
        },
        {
          icon: "eyeOff",
          title: "Analytics without children",
          body: "Product analytics receive opaque ids only, never children's names, photos or medical notes.",
        },
      ],
      note: "Some sub-processors, such as email delivery and analytics, process limited data to do their job. They're listed below.",
    },
    {
      _type: "subProcessors",
      _key: "sub-processors",
      anchor: "sub-processors",
      eyebrow: "Sub-processors",
      title: "Who helps us run the service",
      titleMark: "helps us",
      lede: 'The providers we use or plan to use. Entries marked "To be confirmed" are not final; we\'ll publish the confirmed list before general availability.',
      columns: ["Purpose", "Data involved", "Region", "Vendor"],
      rows: [
        {
          purpose: "Application hosting, databases, file storage and backups",
          data: "All academy data",
          region: "Doha, Qatar (me-central1)",
          vendor: "Google Cloud",
        },
        {
          purpose: "Planned hosting, after at least 14 days' written notice",
          data: "No academy data until the move",
          region: "UAE (me-central-1), planned",
          vendor: "Amazon Web Services (AWS)",
        },
        {
          purpose: "Deployment and tracing of the application",
          data: "Deployment settings and trace metadata; no academy data stored",
          region: "To be confirmed",
          vendor: "Encore Cloud",
        },
        {
          purpose: "Payments",
          data: "Guardian billing details, academy payout details",
          region: "To be confirmed",
          vendor: "Stripe",
        },
        {
          purpose: "Email delivery",
          data: "Recipient email address, message content",
          region: "Not stated in our DPA",
          vendor: "Resend",
        },
        {
          purpose: "Push notifications",
          data: "Device push token, notification text",
          region: "To be confirmed",
          vendor: "Expo",
        },
        {
          purpose: "Product analytics (with consent)",
          data: "Opaque ids and usage events, never children's personal data",
          region: "EU",
          vendor: "PostHog",
        },
        {
          purpose: "Wearables (optional, with guardian consent)",
          data: "Training sessions from the athlete's device",
          region: "To be confirmed",
          vendor: "Footbar",
        },
        {
          purpose: "SMS messages (when an academy turns them on)",
          data: "Recipient phone number, message text",
          region: "To be confirmed",
          vendor: "Twilio, Unifonic",
        },
        {
          purpose: "Academorix AI (when an academy turns it on)",
          data: "The facts a request needs, with contact details removed",
          region: "United States (Anthropic)",
          vendor: "Anthropic (Claude API)",
        },
        {
          purpose: "Status page",
          data: "Email address, if you subscribe to updates",
          region: "To be confirmed",
          vendor: "Better Stack",
        },
        {
          purpose: "Website hosting and delivery",
          data: "Website traffic, no academy data",
          region: "Not stated in our DPA",
          vendor: "Cloudflare",
        },
        {
          // ACA-1059: opt-in residency exception (ADR 0021 amendment 2026-11-26).
          purpose:
            "Website form security check (only when an academy turns Cloudflare Turnstile on)",
          data: "Visitor IP address and browser signals on the academy website’s form pages",
          region: "Not stated in our DPA",
          vendor: "Cloudflare",
        },
        {
          purpose: "Website content",
          data: "No academy data",
          region: "To be confirmed",
          vendor: "Sanity",
        },
        {
          purpose: "Website analytics (with consent)",
          data: "Website usage, no academy data",
          region: "To be confirmed",
          vendor: "Google Analytics 4",
        },
      ],
      status: "To be confirmed",
      note: "We'll notify customers before adding or replacing a sub-processor.",
    },
    {
      _type: "certRoadmap",
      _key: "roadmap",
      anchor: "roadmap",
      tone: "muted",
      eyebrow: "Certifications",
      title: "Where we're heading",
      titleMark: "heading",
      lede: "We don't hold a security certification today. SOC 2 Type I is the first we plan to pursue, and we'll update this page when it moves.",
      items: [
        {
          name: "SOC 2 Type I",
          status: "planned",
          body: "Controls design reviewed by an independent auditor.",
        },
      ],
      note: "Planned, with no date yet. A security questionnaire is available on request.",
    },
    {
      _type: "dpaRequest",
      _key: "dpa",
      anchor: "dpa",
      eyebrow: "Data processing agreement",
      title: "Request our DPA",
      titleMark: "DPA",
      lede: "Academies are the data controller; we process data on their behalf. Our DPA sets out how, including PDPL (KSA and UAE) and GDPR-style terms.",
      points: [
        "Processing only on the academy's instructions",
        "Sub-processor notice before changes",
        "Help with guardians' access, export and erasure requests",
        "Breach notification without undue delay",
        "DPA and full sub-processor list on request",
      ],
      links: [
        { label: "Privacy policy", href: "/legal/privacy" },
        { label: "DPA summary", href: "/legal/dpa" },
      ],
    },
    {
      _type: "disclosure",
      _key: "disclosure",
      anchor: "disclosure",
      tone: "muted",
      eyebrow: "Responsible disclosure",
      title: "Found a vulnerability?",
      titleMark: "vulnerability",
      lede: "We welcome reports from researchers and will work with you in good faith.",
      contact: "security@academorix.com",
      guidelines: [
        "Give us reasonable time to fix an issue before disclosing it.",
        "Never access, change or keep data that isn't yours, especially children's data.",
        "Don't run tests that degrade the service for academies or families.",
        "Tell us how to reproduce it; we'll keep you updated as we fix it.",
      ],
      links: [{ label: "Privacy policy", href: "/legal/privacy" }],
    },
    {
      _type: "cta",
      _key: "cta",
      title: "Have a security questionnaire?",
      body: "We answer security questionnaires on request. Bring yours to a demo and we'll go through it with you, line by line.",
      primary: { label: "Book a demo", href: "/demo" },
      secondary: { label: "Guardian safety", href: "/safety" },
    },
  ],
};

export const SAFETY_PAGES: PageDoc[] = [TRUST];

/** Home-page safety teaser. The lead places it in the home document; not used on /safety. */
export const SAFETY_HOME_SECTION: SafetyHighlightSection = {
  _type: "safetyHighlight",
  _key: "safety-highlight",
  anchor: "safety",
  tone: "night",
  eyebrow: "Guardian safety",
  title: "Families know the moment training ends",
  titleMark: "the moment",
  lede: "Academorix tells guardians who collected their child, and when. Safety that runs on its own, without adding a single job for your coaches.",
  pickup: {
    childName: "Lina",
    by: "Dad",
    time: "18:32",
    method: "QR scanned by Coach Dana",
  },
  stages: ["Arrived", "Training", "Collected"],
  points: [
    {
      icon: "qr",
      title: "Pickup by code",
      body: "Nobody leaves with a child unless a guardian named them.",
    },
    {
      icon: "eye",
      title: "An access log for guardians",
      body: "Families see which staff opened their child's record.",
    },
    {
      icon: "persons",
      title: "Ratios checked before kick-off",
      body: "Short-staffed sessions are stopped before they start.",
    },
  ],
  link: { label: "Explore guardian safety", href: "/safety" },
};
