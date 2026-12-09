/**
 * Documents of the "orgs" area in the 2026-11 redesign (part of the local snapshot, the seed of
 * the Sanity dataset): the Enterprise page `/enterprise` (boards LandEnterprise v2 P1–P3, phone
 * PhoneP1–P4, canvas v43), for academy groups, federations and authorities, in the visitor's theme
 * (ACA-2328). It replaces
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
import { ACADEMY_PLANS, ADD_ONS } from "../../../../../functions/marketing/plan-facts.function";

import { planValue } from "../../../prices/plan-tokens.constant";
import { price } from "../../../prices/tokens.constant";
import type { AnyDoc, PageDoc, ProductShot } from "../../schema";
import { DATA_LOCATION } from "@academorix/domain/company-facts";

const DL_EN = DATA_LOCATION.en;

/* ─── Price book reads ──────────────────────────────────────────────────────────────────── */

const ENTERPRISE = ACADEMY_PLANS.enterprise;

/** "2,000 athletes and 5 academies, more as agreed". */
const CAPACITY = (() => {
  const athletes = ENTERPRISE.limits.athletes;
  const academies = ENTERPRISE.organization.academies;
  const parts = [
    athletes === null ? "Unlimited athletes" : `${planValue("enterprise.athletes")} athletes`,
    academies === null ? "unlimited academies" : `${planValue("enterprise.academies")} academies`,
  ];
  return `${parts.join(" and ")}, more as agreed`;
})();

/** "From <Enterprise price> a month, 12 months. Prices exclude VAT": the price is a token. */
const PRICE = (() => {
  const from = ENTERPRISE.priceFrom ? "From " : "";
  const term = planValue("enterprise.term_months");
  return `${from}${price("plan.enterprise.month")} a month, ${term} months. Prices exclude VAT`;
})();

/**
 * How the own domain is sold. The owner decided (15 Nov) that it is a priced add-on on every plan,
 * never included; the price book still includes it from Pro, so the words follow the owner's rule
 * and the price is the one the book sells it for (reported as an open decision).
 */
const OWN_DOMAIN = (() => {
  const sold = Object.values(ADD_ONS.own_domain.perPlan).find((p) => p.kind === "price");
  if (sold?.kind !== "price") return "Add-on, on every plan";
  return `Add-on, ${price("addon.own_domain.starter")} a month, on every plan`;
})();

const BILLING = `One invoice from us, in ${planValue("plans.currency")}`;

/* ─── The data region ───────────────────────────────────────────────────────────────────── */

/**
 * Where academy data is hosted today: Hetzner in Helsinki, Finland (DPA v1.0 §8, ACA-2108). The
 * registry's default region id (`uae`, AWS me-central-1 in its logic fields) is not the host
 * (ACA-2342).
 */
const STORED = "Hosted in Helsinki, Finland, for now";

/* ─── Pictures (captured from the boards with apps/academorix/landing/scripts/land-shot.mjs) ─────────── */

const shot = (s: ProductShot): ProductShot => s;

/** The two screens in the band under the hero: light on dark, in the tray, cut by the band. */
const ORG_HOME = shot({
  frame: "browser",
  src: "/shots/orgs/org-home.webp",
  width: 1600,
  height: 927,
  theme: "dark",
  tray: true,
  flush: ["b"],
  alt: "The organization home for the sample Elite Sports Group: active athletes, collected and overdue per currency, and the three academies side by side, worked out at 16:32",
});
const COMMAND_CENTRE = shot({
  frame: "browser",
  src: "/shots/orgs/command-centre.webp",
  width: 1188,
  height: 1356,
  theme: "dark",
  tray: true,
  flush: ["b"],
  alt: "The command centre of an invented authority, in beta: academies, licences, and licences expiring in 30 days, worked out at 02:00",
});
const ORG_HOME_PHONE = shot({
  frame: "browser",
  src: "/shots/orgs/org-home-phone.webp",
  width: 1110,
  height: 1119,
  theme: "dark",
  tray: true,
  flush: ["b", "r"],
  alt: "The organization home for the sample Elite Sports Group: active athletes and money collected per currency, and the academies side by side, worked out at 16:32",
});

/** A part of a screen, cut by its card (the card draws the edge; nothing scales). */
const part = (name: string, alt: string, width: number, height: number): ProductShot => ({
  frame: "detail",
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
    description: `One organization above every academy and branch you run. Figures add up across them, each academy keeps its own records, and every record is stored ${DL_EN.short}.`,
  },
  sections: [
    {
      _type: "entHero",
      _key: "hero",
      label: { lead: "Academorix for Enterprise", rest: "Groups, federations and authorities" },
      title: "Academorix for academy groups and authorities",
      titleMark: "and authorities",
      body: `One organization above every academy and branch you run. Figures add up across them, each academy keeps its own records, and every record is stored ${DL_EN.short}.`,
      ctas: [
        { label: "Talk to us", href: "#talk-to-us", variant: "primary" },
        { label: "Security and residency", href: "#security", variant: "secondary" },
      ],
      rollup: {
        label:
          "Roll-up, sample data. Elite Sports Group: 616 active athletes and AED 18,682.00 collected, with SAR 7,950.00 on its own line. Under it three academies: Elite Sports Academy, UAE, 3 branches, 412 athletes, in AED; Elite Sports Riyadh, Saudi Arabia, 180 athletes, in its own currency, SAR; Elite Sports Abu Dhabi, in set-up mode, 24 athletes, not yet counted in money.",
        group: {
          name: "Elite Sports Group",
          meta: "Organization · 3 academies · 2 countries",
          metaPhone: "Organization · 3 academies",
          asOf: "16:32",
          figures: [
            { value: "616", label: "Active athletes" },
            { value: "AED 18,682.00", label: "Collected" },
          ],
          own: {
            currency: "SAR",
            value: "SAR 7,950.00",
            text: "collected, on its own line",
            textPhone: "on its own line",
          },
        },
        athletesWord: "athletes",
        academies: [
          {
            name: "Elite Sports Academy",
            status: "live",
            statusLabel: "Live",
            country: "AE",
            place: "UAE · 3 branches",
            athletes: "412",
            currency: { code: "AED", kind: "base" },
            money: "AED 18,682.00",
            note: "Collected, last 30 days",
            notePhone: "collected",
          },
          {
            name: "Elite Sports Riyadh",
            status: "live",
            statusLabel: "Live",
            country: "SA",
            place: "Saudi Arabia",
            athletes: "180",
            currency: { code: "SAR", kind: "own" },
            money: "SAR 7,950.00",
            note: "Its own currency, never converted",
            notePhone: "own currency",
          },
          {
            name: "Elite Sports Abu Dhabi",
            status: "setup",
            statusLabel: "Set-up mode",
            country: "AE",
            place: "UAE · 1 branch",
            athletes: "24",
            currency: { code: "None", kind: "none" },
            money: "Test payments only",
            note: "Not yet counted in money",
            notePhone: "Not yet counted in money",
          },
        ],
        caption: "Sample data: an invented group, three academies in two countries",
        captionPhone: "Sample data: an invented group, three academies",
      },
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
    },
    {
      _type: "entSays",
      _key: "says",
      label: "What changes for a group",
      says: [
        {
          title: "One organization",
          text: "Above every academy you run, with one switcher and one place to add the next one.",
        },
        {
          title: "Hosted in Helsinki, Finland, for now",
          text: "Records, files, video and backups, for every academy in the group.",
        },
        {
          title: "Every opening logged",
          text: "Who opened a record, when and why, for the academy to read.",
        },
      ],
      caption:
        "Sample data: the Elite Sports Group organization home, and the command centre of an invented authority. Oversight is in beta.",
      captionPhone: "Sample data: the Elite Sports Group organization home.",
      screens: [
        { label: "Organization home · academies side by side", shot: ORG_HOME },
        { label: "Command centre", status: "beta", shot: COMMAND_CENTRE },
      ],
      phoneScreen: { label: "Organization home", shot: ORG_HOME_PHONE },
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
        { label: "Set-up mode", at: 12, low: true, current: true },
        { label: "Readiness", at: 58 },
        { label: "Live", at: 70, low: true },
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
          note: "Academorix Pay with {provider}, paid to each academy's own account, in its currency.",
          provider: { key: "stripe", name: "Stripe" },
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
        checkPhone: "Readiness check",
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
          shot: part(
            "level-org",
            "The switcher of the sample Elite Sports Group: the organization, where you are the owner, and its three academies, two in AED and SAR and one in set-up",
            900,
            627,
          ),
          crop: { width: 300, start: 40 },
        },
        {
          title: "Roll-ups",
          body: "Athletes, attendance, collected against billed and overdue, side by side. Updated within 10 minutes of a change; money per currency, never converted.",
          shot: part(
            "level-rollups",
            "Academies side by side for the sample group: athletes, attendance and overdue per academy, each in its own currency",
            1323,
            627,
          ),
        },
        {
          title: "Roles and reach",
          body: "Owner, admin or viewer, reaching every academy or chosen ones. Out of reach means not there: not a row, a total or a hint.",
          shot: part(
            "level-members",
            "The organization's members: Khalid Al Mansoori, owner of every academy; Mariam Saleh, admin of every academy and new ones; Omar Haddad, viewer of the Abu Dhabi academy",
            1323,
            627,
          ),
        },
        {
          title: "Data in Helsinki, Finland, for now",
          body: `Records, files and backups are stored ${DL_EN.short}. We give academies at least 14 days' written notice before a planned move to another location, naming the location and the date. If an outage or the impairment of a region forces a move, we tell them in writing within 72 hours after the move starts, naming the location and the reason.`,
          shot: part(
            "level-residency",
            "Where your data is kept, checked today: records, files and video, backups and website form entries in Finland; the Assistant, when on, in the US or EU",
            1020,
            627,
          ),
          crop: { width: 340 },
        },
        {
          title: "Audit",
          body: "Every change is written with who and when. Personal and special-category values stay hidden; a reveal needs a reason and is logged too.",
          shot: part(
            "level-audit",
            "An audit line, pay profile updated by Mariam Saleh: the bank account shows its last four digits before and after, salary and routing code stay hidden",
            1032,
            639,
          ),
          crop: { width: 300, start: 24 },
        },
        {
          title: "Single sign-on, where offered",
          body: "Officials at an authority sign in with its own identity provider, with roles for each office. For academy groups, ask us.",
          status: "beta",
          shot: part(
            "level-sso",
            "Sign in to Oversight for an invented authority: continue with its own sign-in, or use a passkey; roles come from the authority, one per office",
            897,
            639,
          ),
          crop: { width: 290, start: 30 },
        },
      ],
      caption:
        "Audit lines are recorded, and a reveal needs a reason and is logged too. Single sign-on is offered to authorities in beta.",
    },
    {
      // The trust wording below is the board's current text; the design lane is rewriting it.
      _type: "entSecurity",
      _key: "security",
      anchor: "security",
      label: { lead: "Security and residency" },
      title: `${DL_EN.label}, opened on the record`,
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
      ledgerAnchor: "data-residency",
      ledgerHead: { what: "What", where: "Where" },
      ledger: [
        {
          title: "Academy records, files, video and backups",
          body: "For every academy in the group, in one region with its own databases, files and backups.",
          where: STORED,
          whereNote: "Hetzner, Helsinki, Finland",
          flag: true,
        },
        {
          title: "The Assistant, on from day one until an academy switches it off",
          body: "The facts a request needs, with contact details removed. Switch it off and that processing stops; everything else keeps working.",
          where: "Processed in the US or EU",
          whereNote: "Not used to train models",
        },
        {
          title: "Website forms",
          body: "Entries pass through the edge on the way to our own system.",
          where: "Our own system",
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
        chip: "SOC 2 Type I · preparing",
        paragraphs: [
          "Independent certification is next. We are preparing for SOC 2 Type I, starting with a review of how our controls are designed.",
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
          shot: part(
            "case-group",
            "The sample Elite Sports Group: 616 active athletes across 3 academies, listed one by one",
            1260,
            834,
          ),
        },
        {
          kicker: "Elite Sports Riyadh · Saudi Arabia",
          title: "A second country, a second currency",
          body: "Riyadh bills families in SAR and is paid to its own account. The group's totals keep AED and SAR on their own lines.",
          shot: part(
            "case-currency",
            "Collected of billed, per currency: one line in AED and one in SAR, never one converted figure",
            1260,
            912,
          ),
        },
        {
          kicker: "Elite Sports Abu Dhabi · new academy",
          title: "A new academy, opened in set-up mode",
          body: "Staff build teams and import athletes while families hear nothing. One readiness check, then the held invitations go out.",
          shot: part(
            "case-setup",
            "Set-up, 2 of 6 in set-up mode: first team added, a coach invited and athletes being added with 8 rows to fix, payments needing information",
            1260,
            834,
          ),
        },
        {
          kicker: "National Youth Sport Authority · invented",
          title: "A federation pilot on sample data",
          body: "Officials see licences, staff checks and counts for every academy. Never a child's name.",
          status: "beta",
          shot: part(
            "case-federation",
            "The overview of an invented authority: academies, staff fully verified and licences expiring in 30 days",
            1260,
            978,
          ),
        },
      ],
    },
    {
      _type: "entContact",
      _key: "contact",
      anchor: "talk-to-us",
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
        // in brackets, as every other form on the site says it; the bare word read as an identifier
        // and was never translated (ACA-2822)
        optional: "(optional)",
        messagePlaceholder:
          "Three academies in Dubai, Abu Dhabi and Riyadh. We want one view of attendance and fees, with each academy kept separate.",
        consent: "Academorix may contact me about this request. No newsletters unless I ask.",
        submit: "Send to our team",
        note: "Your message reaches our team in our own system.",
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
    { _type: "entNext", _key: "next", anchor: "keep-exploring" },
  ],
};

export const DOCS: AnyDoc[] = [ENTERPRISE_PAGE];
