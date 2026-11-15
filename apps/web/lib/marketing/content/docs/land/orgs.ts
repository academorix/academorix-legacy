/**
 * Documents of the "orgs" area in the 2026-11 redesign (part of the local snapshot, the seed of
 * the Sanity dataset): the Enterprise page `/enterprise` (boards LandEnterpriseP1–P3, phone
 * LandEnterprisePhoneP1–P4), a dark page for academy groups, federations and authorities. It replaces
 * `/solutions/academy-groups` (a permanent redirect in next.config.mjs); no earlier document had
 * this slug.
 *
 * Numbers come from code: the Enterprise plan's capacity, price, term and how its own domain is sold
 * from the price book (`@academorix/domain`), the data region from the data-region registry. The
 * people and academies in the pictures are the fictional sample group (Elite Sports Group) and an
 * invented authority, labelled as samples. No headline figures and no customer logos (owner, 15 Nov).
 *
 * The trust wording (the security section) is being rewritten by the design lane: it carries the
 * board's current words, in one place, so it is easy to replace.
 */
import {
  ACADEMY_PLAN_CURRENCY,
  ACADEMY_PLANS,
  ADD_ONS,
  PLAN_CATALOGUE,
  defaultDataRegion,
  formatMoney,
  quotableVersionAt,
  quotedMonthlyMinor,
} from "@academorix/domain";

import type { AnyDoc, PageDoc, ProductShot } from "../../schema";

/* ─── Price book reads ──────────────────────────────────────────────────────────────────── */

const ENTERPRISE = ACADEMY_PLANS.enterprise;
const n = (v: number) => v.toLocaleString("en-US");
const money = (minor: number) =>
  formatMoney({ amountMinor: minor, currency: ACADEMY_PLAN_CURRENCY });

/** "2,000 athletes and 5 academies, more as agreed". */
const CAPACITY = (() => {
  const athletes = ENTERPRISE.limits.athletes;
  const academies = ENTERPRISE.organization.academies;
  const parts = [
    athletes === null ? "Unlimited athletes" : `${n(athletes)} athletes`,
    academies === null ? "unlimited academies" : `${n(academies)} academies`,
  ];
  return `${parts.join(" and ")}, more as agreed`;
})();

/** "From AED 3,299 a month, 12 months. No VAT charged", from the price book in force today. */
const PRICE = (() => {
  const version = quotableVersionAt(new Date(), "high", ACADEMY_PLAN_CURRENCY)?.version;
  const quoted =
    version === undefined
      ? null
      : quotedMonthlyMinor(
          { book: "high", version, currency: ACADEMY_PLAN_CURRENCY },
          "enterprise",
        );
  const minor = quoted ?? ENTERPRISE.monthlyPriceMinor;
  const from = ENTERPRISE.priceFrom ? "From " : "";
  const term = PLAN_CATALOGUE.enterprise.minimumTermMonths;
  return `${from}${money(minor)} a month, ${term} months. No VAT charged`;
})();

/**
 * How the own domain is sold on Enterprise, as the price book says it. The owner decided (15 Nov)
 * that it is a priced add-on on every plan; the book still includes it on the higher plans, so
 * the page shows what the book gives (reported as an open decision).
 */
const OWN_DOMAIN = (() => {
  const def = ADD_ONS.own_domain;
  const on = def.perPlan.enterprise;
  if (on.kind === "included") return "Included";
  if (on.kind === "price") {
    const price = `${money(on.amount.AED)} a month`;
    const everyPlan = Object.values(def.perPlan).every((p) => p.kind === "price");
    return `Add-on, ${price}${everyPlan ? ", on every plan" : ""}`;
  }
  if (on.kind === "contract") return "By contract";
  return "Not available";
})();

const BILLING = `One invoice from us, in ${ACADEMY_PLAN_CURRENCY}`;

/* ─── The data region ───────────────────────────────────────────────────────────────────── */

const REGION = defaultDataRegion();
const CLOUD_REGION = REGION.cloudRegion ?? "";
const STORED = `Stored in the ${REGION.shortName.en}`;

/* ─── Pictures (captured from the boards with apps/web/scripts/land-shot.mjs) ─────────── */

// The hero's four screens: the boards draw browser bars, but the owner's frame rule of 15 Nov
// keeps an address bar only for academy websites. They take the window frame until the kit's
// bare frame exists (reported to the foundation), with no address in the bar.

const shot = (s: ProductShot): ProductShot => s;

const HERO_BACK = shot({
  frame: "window",
  src: "/shots/orgs/hero-org-home.webp",
  width: 1600,
  height: 780,
  theme: "dark",
  alt: "The organization home for the sample Elite Sports Group: three academies side by side with athletes, attendance, collected against billed per currency, overdue and concerns raised, worked out 8 minutes ago",
});
const HERO_FRONT = shot({
  frame: "window",
  src: "/shots/orgs/hero-command-centre.webp",
  width: 1560,
  height: 1173,
  theme: "dark",
  status: "beta",
  alt: "The command centre overview of an invented authority: academies, licences, athletes and verified staff, an Assistant brief and licences expiring in 30 days. Beta",
});
const PHONE_BACK = shot({
  frame: "window",
  src: "/shots/orgs/hero-org-home-phone.webp",
  width: 990,
  height: 870,
  theme: "dark",
  alt: "The organization home for the sample Elite Sports Group: athletes, money per currency and three academies side by side",
});
const PHONE_FRONT = shot({
  frame: "window",
  src: "/shots/orgs/hero-command-centre-phone.webp",
  width: 750,
  height: 633,
  theme: "dark",
  status: "beta",
  alt: "The command centre overview of an invented authority: academies, verified staff and licences expiring in 30 days. Beta",
});

/** A fragment of a screen on the card's stage. */
const stage = (name: string, alt: string, width: number, height: number): ProductShot => ({
  frame: "stage",
  src: `/shots/orgs/${name}.webp`,
  width,
  height,
  theme: "dark",
  alt,
});

/* ─── The page ──────────────────────────────────────────────────────────────────────────── */

const ENTERPRISE_PAGE: PageDoc = {
  _type: "page",
  _id: "page.enterprise",
  slug: "enterprise",
  path: "/enterprise",
  title: "Enterprise",
  seo: {
    title: "Academorix for academy groups and authorities",
    description:
      "One organization above every academy and branch you run. Figures add up across them, each academy keeps its own records, and every record stays in the UAE.",
  },
  sections: [
    {
      _type: "entHero",
      _key: "hero",
      label: { lead: "Academorix for Enterprise", rest: "Groups, federations and authorities" },
      title: "Academorix for academy groups and authorities",
      titleMark: "and authorities",
      body: "One organization above every academy and branch you run. Figures add up across them, each academy keeps its own records, and every record stays in the UAE.",
      ctas: [
        { label: "Talk to us", href: "#contact", variant: "primary" },
        { label: "Security and residency", href: "#security", variant: "secondary" },
      ],
      audienceLabel: "Who this page is for",
      audience: [
        {
          icon: "layers",
          title: "Academy groups",
          text: "Several academies under one organization, in one country or two.",
        },
        {
          icon: "pin",
          title: "Many branches",
          text: "One academy across sites, venues and timetables.",
        },
        {
          icon: "shield",
          title: "Federations and authorities",
          text: "Oversight of licences, standards and counts. In beta, by invitation.",
        },
      ],
      scene: {
        back: HERO_BACK,
        front: HERO_FRONT,
        backPin: "Organization home",
        frontPin: "Command centre",
      },
      phoneScene: { back: PHONE_BACK, front: PHONE_FRONT },
      caption:
        "Sample data: the Elite Sports Group organization home, and the command centre of an invented authority. Oversight is in beta.",
      saysLabel: "What changes for a group",
      says: [
        {
          title: "One organization",
          text: "Above every academy you run, with one switcher and one place to add the next one.",
        },
        {
          title: "Stored in the UAE",
          text: "Records, files, video and backups, for every academy in the group.",
        },
        {
          title: "Every opening logged",
          text: "Who opened a record, when and why, for the academy to read.",
        },
      ],
    },
    {
      _type: "entTimeline",
      _key: "setup",
      anchor: "setup",
      label: { lead: "From sign-up to live" },
      title: "Set up side by side, open when it's ready",
      lede: "In set-up mode your staff work as normal and nothing reaches families. Steps run alongside each other, then one readiness check opens each academy.",
      legend: {
        with: "With Academorix, in set-up mode",
        apart: "Separate tools, one after another",
        label: "Key",
      },
      columns: { step: "Step", does: "What the product does" },
      phases: [
        { label: "Sign-up", at: 0 },
        { label: "Set-up mode", at: 12 },
        { label: "Readiness", at: 58 },
        { label: "Live", at: 70 },
      ],
      steps: [
        {
          icon: "layers",
          label: "Organization",
          note: "Made at sign-up. Name it, invite an admin, and it sits above every academy.",
          withStart: 0,
          withWidth: 8,
          apartNote: "No level above the academy",
        },
        {
          icon: "shield",
          label: "Academies",
          note: "Add an academy inside the organization, or copy its structure from one you run.",
          withStart: 4,
          withWidth: 14,
          apartStart: 4,
          apartWidth: 20,
        },
        {
          icon: "pin",
          label: "Branches",
          note: "Sites, venues and opening hours, each with its own timetable.",
          withStart: 10,
          withWidth: 16,
          apartStart: 18,
          apartWidth: 16,
        },
        {
          icon: "persons",
          label: "Staff invites",
          note: "Roles by academy, branch or team. Checks with expiry dates block assignment.",
          withStart: 14,
          withWidth: 28,
          apartStart: 30,
          apartWidth: 18,
        },
        {
          icon: "file",
          label: "Imports",
          note: "Athletes, families, teams and staff from a spreadsheet. Rows to fix are flagged.",
          withStart: 16,
          withWidth: 34,
          apartStart: 42,
          apartWidth: 20,
        },
        {
          icon: "card",
          label: "Payments",
          note: "Academorix Pay with Stripe, paid to each academy's own account, in its currency.",
          withStart: 20,
          withWidth: 36,
          apartStart: 54,
          apartWidth: 20,
        },
        {
          icon: "globe",
          label: "Website",
          note: "A free site from your teams and times, with trial requests into Enrolment.",
          withStart: 28,
          withWidth: 30,
          apartStart: 66,
          apartWidth: 18,
        },
      ],
      goLive: {
        icon: "check",
        label: "Go live",
        note: "The system checks payments, safety and messages first. Safety lines can't be skipped.",
        check: "Readiness check, then live",
        checkAt: 59,
        live: "Live",
        liveAt: 87,
      },
      chartLabel:
        "Typical set-up path, illustrative. With Academorix the organization comes first and academies, branches, staff invites, imports, payments and the website overlap in set-up mode before a readiness check opens the academy. With separate tools the same steps follow one another and there is no level above the academy. No time scale.",
      sample: "Typical set-up path, illustrative",
      footnote:
        "No time scale. Your path depends on your data and on the payment provider's checks.",
    },
    {
      _type: "entLevel",
      _key: "level",
      anchor: "organizations",
      label: { lead: "What groups get" },
      title: "The organization level, and the rules under it",
      lede: "The academy stays the wall. An organization reads its academies one at a time and adds the results up afterwards.",
      cards: [
        {
          title: "Organization level",
          body: "One switcher for the organization and its academies, and one place to add the next. Each academy keeps its own records, money and settings.",
          shot: stage(
            "level-org",
            "The switcher of the sample Elite Sports Group: the organization, where you are the owner, and its three academies, two in AED and SAR and one in set-up",
            1170,
            699,
          ),
        },
        {
          title: "Roll-ups",
          body: "Athletes, attendance, collected against billed and overdue, side by side. Updated within 10 minutes of a change; money per currency, never converted.",
          shot: stage(
            "level-rollups",
            "Academies side by side for the sample group: athletes, attendance and overdue per academy, each in its own currency",
            1170,
            699,
          ),
        },
        {
          title: "Roles and reach",
          body: "Owner, admin or viewer, reaching every academy or chosen ones. Out of reach means not there: not a row, a total or a hint.",
          shot: stage(
            "level-members",
            "The organization's members: Khalid Al Mansoori, owner of every academy; Mariam Saleh, admin of every academy and new ones; Omar Haddad, viewer of the Abu Dhabi academy",
            1170,
            699,
          ),
        },
        {
          title: "Data in the UAE",
          body: `Stored on Amazon Web Services in ${CLOUD_REGION}. Each academy can see where each kind of its data is kept, checked every day.`,
          shot: stage(
            "level-residency",
            "Where your data is kept, checked today: records, files and video, backups and website form entries in the UAE; the Assistant, when on, in the US or EU",
            1170,
            699,
          ),
        },
        {
          title: "Audit",
          body: "Every change is written with who and when. Personal and special-category values stay hidden; a reveal needs a reason and is logged too.",
          status: "coming",
          shot: stage(
            "level-audit",
            "An audit line, pay profile updated by Mariam Saleh: the bank account shows its last four digits before and after, salary and routing code stay hidden behind Reveal values",
            1170,
            699,
          ),
        },
        {
          title: "Single sign-on, where offered",
          body: "Officials at an authority sign in with its own identity provider, with roles for each office. For academy groups, ask us.",
          status: "beta",
          shot: stage(
            "level-sso",
            "Sign in to Oversight for an invented authority: continue with its own sign-in, or use a passkey; roles come from the authority, one per office",
            1170,
            699,
          ),
        },
      ],
      caption:
        "Audit lines are recorded today; the reveal screen is coming. Single sign-on is offered to authorities in beta.",
    },
    {
      // The trust wording below is the board's current text; the design lane is rewriting it.
      _type: "entSecurity",
      _key: "security",
      anchor: "security",
      label: { lead: "Security and residency" },
      title: "Kept in the UAE, opened on the record",
      lede: "Academies trust you with children's records, and you trust us with them. Here is where they live and who can open them.",
      checks: [
        "Each academy isolated in the application, and again by the database",
        "Two-step sign-in and passkeys; require two-step sign-in for every admin",
        "Encrypted in transit and at rest; backups with point-in-time recovery",
        "Families can read who opened their child's records",
      ],
      links: [
        { label: "Visit the trust centre", href: "/trust" },
        { label: "Request our DPA", href: "/trust#dpa" },
      ],
      ledgerLabel: "Where each kind of data is kept",
      ledger: [
        {
          title: "Academy records, files, video and backups",
          body: "For every academy in the group, in one region with its own databases, files and backups.",
          where: STORED,
          whereNote: `AWS ${CLOUD_REGION}`,
          flag: true,
        },
        {
          title: "The Assistant, when an academy turns it on",
          body: "The facts a request needs, with contact details removed. Switch it off and that processing stops; everything else keeps working.",
          where: "Processed in the US or EU",
          whereNote: "Not used to train models",
        },
        {
          title: "Website forms",
          body: "Entries pass through the edge on the way and are stored only in the UAE.",
          where: STORED,
          whereNote: "Passes through the edge",
        },
        {
          title: "Academorix support",
          body: "Sees an academy only after the academy allows it, for a set time, and every request is recorded.",
          where: "By the academy's grant",
          whereNote: "Time-bound",
        },
      ],
      never: {
        title: "What never rolls up to the organization",
        note: "Set by Academorix",
        items: [
          "A child's, family's or staff member's name",
          "A safeguarding case, its detail or who raised it",
          "Medical, injury or clearance details",
          "Messages, notes and documents",
          "Money added across currencies",
          "Any academy outside a member's reach",
        ],
      },
      cert: {
        title: "Certifications",
        chip: "SOC 2 Type I · planned",
        paragraphs: [
          "We don't hold a security certification today. SOC 2 Type I is the first we plan to pursue, with no date yet, and the trust centre will say when it moves.",
          "We answer security questionnaires and supplier forms during onboarding, and sign a data processing agreement.",
        ],
      },
    },
    {
      _type: "entCases",
      _key: "cases",
      anchor: "stories",
      label: { lead: "Sample stories", rest: "An invented group, sample data" },
      title: "How a group runs on Academorix",
      sample: "Sample",
      previous: "Previous story",
      next: "Next story",
      listLabel: "Sample stories",
      cases: [
        {
          kicker: "Elite Sports Group · organization",
          title: "Three academies, one home for the owner",
          body: "Khalid sees each academy's athletes, attendance and money side by side, and opens any one of them from the same switcher.",
          shot: stage(
            "case-group",
            "The sample Elite Sports Group: 616 active athletes across 3 academies, listed one by one",
            1164,
            1161,
          ),
        },
        {
          kicker: "Elite Sports Riyadh · Saudi Arabia",
          title: "A second country, a second currency",
          body: "Riyadh bills families in SAR and is paid to its own account. The group's totals keep AED and SAR on their own lines.",
          shot: stage(
            "case-currency",
            "Collected of billed, per currency: one line in AED and one in SAR, never one converted figure",
            1164,
            1239,
          ),
        },
        {
          kicker: "Elite Sports Abu Dhabi · new academy",
          title: "A new academy, opened in set-up mode",
          body: "Staff build teams and import athletes while families hear nothing. One readiness check, then the held invitations go out.",
          shot: stage(
            "case-setup",
            "Set-up, 2 of 6 in set-up mode: first team added, a coach invited and athletes being added with 8 rows to fix, payments needing information",
            1164,
            1161,
          ),
        },
        {
          kicker: "National Youth Sport Authority · invented",
          title: "A federation pilot on sample data",
          body: "Officials see licences, staff checks and counts for every academy. Never a child's name.",
          status: "beta",
          shot: stage(
            "case-federation",
            "The overview of an invented authority: academies, staff fully verified and licences expiring in 30 days",
            1164,
            1305,
          ),
        },
      ],
    },
    {
      _type: "entContact",
      _key: "contact",
      anchor: "contact",
      label: { lead: "Talk to us" },
      title: "Tell us how your academies are set up",
      lede: "A person from our team reads every message and replies from hello@academorix.com.",
      steps: [
        "A call about your academies, branches, currencies and how you report today.",
        "A demo on the sample group, or on an invented authority for federations.",
        "A set-up plan in the product's order: organization, academies, staff, imports, payments, website.",
      ],
      plan: {
        label: "The Enterprise plan in short",
        rows: [
          { term: "Capacity", value: CAPACITY },
          { term: "Price", value: PRICE },
          { term: "Own domain", value: OWN_DOMAIN },
          { term: "Billing", value: BILLING },
        ],
      },
      form: {
        organization: "Organization",
        organizationPlaceholder: "Group, federation or authority",
        emailPlaceholder: "you@yourgroup.example",
        role: "Your role",
        rolePlaceholder: "Choose one",
        roles: [
          { id: "owner", label: "Owner or director" },
          { id: "operations", label: "Operations or academy manager" },
          { id: "finance", label: "Finance" },
          { id: "official", label: "Federation or authority official" },
          { id: "it", label: "IT or data protection" },
        ],
        academies: "Academies",
        academyOptions: [
          {
            id: "branches",
            label: "One academy, several branches",
            short: "One, several branches",
          },
          { id: "2-5", label: "2 to 5 academies", short: "2 to 5" },
          { id: "gt5", label: "More than 5 academies", short: "More than 5" },
          { id: "authority", label: "A federation or authority", short: "An authority" },
        ],
        message: "Message",
        optional: "optional",
        messagePlaceholder:
          "Three academies in Dubai, Abu Dhabi and Riyadh. We want one view of attendance and fees, with each academy kept separate.",
        consent: "Academorix may contact me about this request. No newsletters unless I ask.",
        submit: "Send to our team",
        note: "Your message is stored in the UAE.",
        successTitle: "Thank you, your message is with our team",
        successBody: "A person from our team reads it and replies to {email}.",
        errors: {
          organization: "Enter your organization's name.",
          role: "Choose your role.",
          academies: "Choose how many academies.",
          consent: "We need your permission to contact you about this request.",
        },
      },
    },
  ],
};

export const DOCS: AnyDoc[] = [ENTERPRISE_PAGE];
