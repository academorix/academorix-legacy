/**
 * Documents of the "oversight" area in the 2026-11 redesign (part of the local snapshot, the seed
 * of the Sanity dataset): the Academorix Oversight page `/oversight` (boards LandOversightP1–P3,
 * phone LandOversightPhoneP1–P4), for sports authorities and federations in the visitor's theme
 * (ACA-2328), in beta by
 * invitation. It replaces `/solutions/sports-authorities` (the redirect is the foundation's); no
 * earlier document had this slug.
 *
 * Everything in the pictures is sample data for an invented authority (the National Youth Sport
 * Authority, "NYSA") and the fictional cast: no real authority, emblem, flag or seal, and the
 * national picture is a grid of anonymous regions, never a map of real places. Counts never name a
 * child. Section anchors are the product bar's topics for the page (canvas-v21-4/kit/pages.json).
 * The billing currency comes from the price book; Oversight itself has no price yet ("Coming").
 */
import { planValue } from "../../../prices/plan-tokens.constant";

import type { AnyDoc, PageDoc, ProductShot } from "../../schema";

/* ─── Pictures (captured from the boards with apps/academorix/landing/scripts/land-shot.mjs) ─────────── */

// The hero's command centre: bare (no browser bar, no sidebar), in its tray and cut by the
// section's bottom edge (owner, 15 Nov: frames show content only). The phone board cuts it at the
// inline end too.

const HERO_SHOT: ProductShot = {
  frame: "browser",
  src: "/shots/oversight/national-picture.webp",
  width: 1600,
  height: 1015,
  theme: "dark",
  url: "oversight.academorix.com",
  bar: "none",
  tray: true,
  // the frame bleeds off the column to the window's end edge and is cut straight there (PAGE-TYPES 20)
  flush: ["b", "r"],
  status: "beta",
  alt: "The national picture in the Oversight command centre of an invented authority: twelve anonymous region tiles with academies, band bars and open alerts, Region 05 open with counts held back under 6, national figures, alerts and an Assistant brief. Sample data. Beta",
};

const HERO_PHONE_SHOT: ProductShot = {
  frame: "browser",
  src: "/shots/oversight/national-picture-phone.webp",
  width: 1050,
  height: 1683,
  theme: "dark",
  url: "oversight.academorix.com",
  bar: "none",
  tray: true,
  flush: ["b", "r"],
  status: "beta",
  alt: "The national picture of an invented authority: twelve anonymous region tiles, each with its number of academies, a band bar and its open alerts. Sample data. Beta",
};

/**
 * The top of a card: a part of a screen in its window on the pale panel, cut by the panel's
 * bottom and end edges, captured whole from the board (390 × 301 at 3x) and drawn live.
 */
const crop = (name: string, alt: string): ProductShot => ({
  frame: "stage",
  src: `/shots/oversight/${name}.webp`,
  width: 1170,
  height: 903,
  theme: "dark",
  status: "beta",
  alt,
});

/* ─── The page ──────────────────────────────────────────────────────────────────────────── */

const OVERSIGHT_PAGE: PageDoc = {
  _type: "page",
  _id: "page.oversight",
  slug: "oversight",
  path: "/oversight",
  title: "Academorix Oversight",
  seo: {
    title: "Academorix Oversight for sports authorities",
    description:
      "For sports authorities and federations: every academy's licence, standards, inspections and cases in one place, and the sector as counts. Never a child's name. In beta, by invitation.",
  },
  sections: [
    {
      _type: "ovsHero",
      _key: "hero",
      anchor: "overview",
      title: "Every academy, one national picture",
      titleMark: "one national picture",
      body: "For sports authorities and federations: every academy's licence, standards, inspections and cases in one place, and the sector as counts. Never a child's name.",
      ctas: [
        { label: "Request a briefing", href: "#request-a-briefing", variant: "primary" },
        { label: "How privacy works", href: "#privacy", variant: "secondary" },
      ],
      stickyLabel: "Request a briefing",
      audienceLabel: "Who Oversight is for",
      audience: [
        {
          icon: "building",
          title: "Licensing offices",
          text: "Licences, renewals and standards for every academy in reach.",
        },
        {
          icon: "checklist",
          title: "Inspectors",
          text: "Visits planned by risk, checklists that work offline.",
        },
        {
          icon: "persons",
          title: "Federations",
          text: "Their sport across every office, as counts.",
        },
        {
          icon: "shield",
          title: "Safeguarding leads",
          text: "Concerns as counts and times, never a case.",
        },
      ],
      shot: HERO_SHOT,
      phoneShot: HERO_PHONE_SHOT,
    },
    {
      _type: "ovsPain",
      _key: "today",
      note: "Drawn for an invented authority, the National Youth Sport Authority, on sample data. Oversight is in beta and offered by invitation.",
      title: "Oversight that runs on what academies already record",
      items: [
        {
          kicker: "Today",
          title: "Licences in a spreadsheet",
          body: "Renewals are found late, and nobody can say which academies lapsed last month.",
        },
        {
          kicker: "Today",
          title: "Inspections on paper",
          body: "Findings live in a folder. The academy hears weeks later, and nothing tracks the fix.",
        },
        {
          kicker: "Today",
          title: "Numbers that come in late",
          body: "Participation and safety figures arrive once a year, in a different shape from every academy.",
        },
      ],
    },
    {
      _type: "ovsCards",
      _key: "know",
      anchor: "the-wall",
      shape: "stage",
      stageShot: {
        frame: "stage",
        src: "/shots/oversight/know-stage.webp",
        width: 1600,
        height: 1502,
        alt: "The command centre wall of an invented authority with a scorecard lifted in front of it: sessions on now, athletes training now counted and never named, academies licensed, alerts by region, and the scorecard of the sample Elite Sports Academy, 86, meets standards. Sample data.",
      },
      label: { lead: "Know" },
      title: "The whole sector, worked out each night",
      lede: "Licences, bands, staff checks and participation for every office, from figures academies already keep. Officials read the same numbers the academy reads.",
      cards: [
        {
          title: "The command centre wall",
          icon: "layers",
          body: "Live counters every 5 minutes and the nightly figures, built for an operations-room screen.",
          shot: crop(
            "wall",
            "The command centre wall of an invented authority: sessions on now, athletes training now counted and never named, and academies licensed. Sample data. Beta",
          ),
        },
        {
          title: "Scorecards from verified figures",
          icon: "checklist",
          body: "Your standards pack sets pillars, weights and gates; each academy sees its score and what would raise it.",
          shot: crop(
            "scorecard",
            "The scorecard of the sample Elite Sports Academy on standards pack v3: 86, meets standards, with points for licensing and governance, people and qualifications, safeguarding, health and safety and facilities. Sample data. Beta",
          ),
        },
        {
          title: "Alerts that open a list",
          icon: "bell",
          body: "Lapsed licences, late reports and serious findings, each one a short list to act on.",
          shot: crop(
            "alerts",
            "Alerts of an invented authority: a serious appeal decision, a licence that expires in 12 days, a late report and a weather alert, each with its region. Sample data. Beta",
          ),
        },
      ],
    },
    {
      _type: "ovsCards",
      _key: "act",
      anchor: "inspections",
      shape: "shelf",
      rail: {
        region: "Inspect, follow up, decide",
        previous: "Previous cards",
        next: "Next cards",
      },
      label: { lead: "Act" },
      title: "Inspect, follow up, decide",
      lede: "Findings and corrective actions carry dates the academy answers to. Cases move one step at a time, each with its reason.",
      cards: [
        {
          title: "Inspections, offline",
          body: "Plan visits by risk and inspect from a tablet or phone that keeps working without a signal.",
          shot: crop(
            "inspections",
            "An inspector's day of four visits that works offline: two done, one on site now and one unannounced visit next. Sample data. Beta",
          ),
        },
        {
          title: "Cases and the enforcement ladder",
          body: "Every step carries a reason and evidence, and the academy can appeal within 14 days.",
          shot: crop(
            "cases",
            "A case on the enforcement ladder for an invented academy: advice, warning, conditions on the licence, new members paused since 6 Nov, with suspension not reached. Sample data. Beta",
          ),
        },
        {
          title: "Evidence review",
          body: "Documents open through a signed link for 5 minutes, and every opening is logged.",
          shot: crop(
            "evidence",
            "Evidence to review: an insurance certificate opened through a signed link for 5 minutes and logged, with approve and ask for more, and a self-declared policy that counts half. Sample data. Beta",
          ),
        },
      ],
    },
    {
      _type: "ovsCases",
      _key: "cases",
      anchor: "cases",
      eyebrow: "Cases",
      title: "Findings become cases with an owner",
      lede: "Each finding opens a case with an owner, a due date and a status. The academy answers it from its own console, and the authority closes it with a reason.",
      items: [
        "One owner and one due date per case",
        "The academy replies from its own console",
        "Closed with a reason, kept in the record",
        "Counts and statuses only, never a child",
      ],
    },
    {
      _type: "ovsPrivacy",
      _key: "privacy",
      anchor: "privacy",
      label: { lead: "Privacy by levels" },
      worry: {
        kicker: "The worry",
        title: "Oversight must not become a national file on children",
        body: "Families trust academies with names, health and photos. An authority needs to know academies are safe, not who the children are.",
      },
      title: "Numbers and statuses, never a child",
      lede: "What an authority may see is set in four levels. Counts are worked out where the academy's data lives, and small numbers are held back before they leave.",
      checks: [
        'Counts under 6 show as "Fewer than 6"; rates need a base of 20',
        "One named record only on a request a second official approves",
        "The academy sees every opening: who, when and why",
        "Families see official reads in their own access log",
      ],
      shot: {
        frame: "stage",
        src: "/shots/oversight/privacy-levels.webp",
        width: 1600,
        height: 1728,
        theme: "dark",
        status: "beta",
        alt: "A request for one named record, asked by the head of licensing, approved by a second official and answered by the academy, shown in every log; then the four levels: public register facts, status and evidence, counts held back under 6, and one named record. Sample data. Beta",
      },
      phoneShot: {
        frame: "stage",
        src: "/shots/oversight/privacy-levels-phone.webp",
        width: 1170,
        height: 1803,
        theme: "dark",
        status: "beta",
        alt: "A request for one named record approved by a second official and answered by the academy, then the four levels of what an authority may see. Sample data. Beta",
      },
      never: {
        title: "Never, at any level",
        note: "Set by Academorix, not by a setting",
        items: [
          "A child's name, or who raised a concern",
          "Medical data of any kind",
          "Messages, pickup people and their photos",
          "A safeguarding case or its notes",
          "A photo with a child in it",
          "Academies outside an official's reach",
        ],
        footnote:
          "Safeguarding reaches an authority as counts and times only. A mandatory report goes to the child protection body through its own channel.",
      },
    },
    {
      _type: "ovsCards",
      _key: "parts",
      anchor: "four-parts",
      label: { lead: "Four parts, one set of figures" },
      title: "The academy, the public and the portal",
      lede: "Each academy answers from where it already works. Families check a licence before a child joins. Academies on other systems still report.",
      cards: [
        {
          title: "The academy sees the same",
          body: "Requirements, findings and the score arrive in the academy's own console, worked out from its records.",
          shot: crop(
            "academy-requirements",
            "Requirements from the invented authority in the sample Elite Sports Academy's console: first aid that needs the academy, a premises approval in review and an approved insurance certificate. Sample data. Beta",
          ),
        },
        {
          title: "A public register families trust",
          body: "Licence, band word and last inspection, under the authority's own name and address.",
          shot: crop(
            "public-register",
            "The public register of sports academies of an invented authority: search by name or licence number, each academy with its band, licence and last inspection. Sample data. Beta",
          ),
        },
        {
          title: "A free portal for everyone else",
          body: "Academies not on Academorix send counts and evidence at no cost, never names.",
          shot: crop(
            "portal",
            "The free academy portal: a quarterly report of athlete counts by age from the academy's own register, small numbers held back as fewer than 6, sent or uploaded as a CSV. Sample data. Beta",
          ),
        },
      ],
    },
    {
      _type: "ovsBuilt",
      _key: "built",
      label: { lead: "In the beta" },
      title: "Built for how authorities work",
      note: "Everything here is in the beta, on sample data until a pilot starts.",
      columns: [
        {
          icon: "layers",
          title: "Licences and standards",
          items: [
            "A licence register with expiry dates",
            "Standards packs: pillars, weights and gates",
            "Self-declared answers count half until checked",
            "Evidence opened through signed links",
            "The academy sees the same score",
            "A public register under your name",
          ],
        },
        {
          icon: "checklist",
          title: "Inspections and cases",
          items: [
            "Visits planned from the risk list",
            "Tablet checklists that work offline",
            "Photos of empty facilities, never children",
            "Corrective actions with dates",
            "An enforcement ladder with reasons",
            "Appeals within 14 days",
          ],
        },
        {
          icon: "lock",
          title: "Privacy and access",
          items: [
            "Children as counts, under 6 held back",
            "Named records after two approvals",
            "Every opening logged for the academy",
            "Single sign-on with SAML, users by SCIM",
            "Roles per office and per federation",
            "Data kept in the country's own cell",
          ],
        },
      ],
      also: {
        label: "Also in the beta",
        items: [
          "GIS maps and layers",
          "The Assistant for officials",
          "Participation by sport and age",
          "Reports for leadership",
          "The authority's own brand",
        ],
      },
      providers: {
        label: "Sign-in and maps",
        items: ["Microsoft Entra ID", "Okta", "Google Workspace", "OpenStreetMap"],
      },
    },
    {
      _type: "ovsCase",
      _key: "story",
      anchor: "for-academies",
      label: { lead: "Sample story", rest: "An invented case on sample data" },
      title: "The academy answers from its own console",
      lede: "Academies on Academorix report without typing anything twice. The ones that are not use the free portal.",
      shot: {
        frame: "stage",
        src: "/shots/oversight/sample-story.webp",
        width: 1600,
        height: 1319,
        theme: "dark",
        alt: "Requirements from the invented authority in the sample Elite Sports Academy's console, with first aid that needs the academy, and in front the academy's scorecard on pack v3: 86, meets standards. Sample data",
      },
      phoneShot: {
        frame: "stage",
        src: "/shots/oversight/sample-story-phone.webp",
        width: 1050,
        height: 1143,
        theme: "dark",
        alt: "Requirements from the invented authority in the sample academy's console, and its scorecard on pack v3: 86, meets standards. Sample data",
      },
      meta: "Elite Sports Academy · 3 branches · 412 athletes",
      caseTitle: "A new first-aid rule, met in two days",
      body: "When the authority changed its first-aid standard, the academy saw it the same morning and the score caught up that night.",
      timeline: [
        {
          when: "Mon 09:10",
          text: "NYSA publishes standards pack v3. First aid now needs renewing every 2 years.",
        },
        {
          when: "Mon 09:12",
          text: 'Mariam sees "Needs you" on Requirements, in the academy\'s own console.',
        },
        {
          when: "Tue 14:30",
          text: 'Two coaches renew; she uploads the certificates. Officials see "In date", not the documents.',
        },
        {
          when: "Wed 02:00",
          text: "The nightly run moves the score from 84 to 86. The academy and NYSA see the same number.",
        },
      ],
    },
    {
      _type: "ovsStart",
      _key: "start",
      anchor: "how-it-starts",
      label: { lead: "How it starts" },
      title: "From a briefing to a pilot",
      steps: [
        {
          number: "1",
          status: "beta",
          title: "A briefing",
          body: "Thirty minutes with your team on what Oversight holds and how privacy is set.",
        },
        {
          number: "2",
          status: "beta",
          title: "A demo on sample data",
          body: "Your officials try the command centre, the register and the portal with an invented authority.",
        },
        {
          number: "3",
          status: "coming",
          title: "A pilot",
          body: "One office or one federation, with your standards pack and a group of academies.",
        },
        {
          number: "4",
          status: "coming",
          title: "The national stage",
          body: "The register and the portal under your name, and every academy invited.",
        },
      ],
      askedTitle: "Asked in briefings",
      plan: {
        title: "Pricing",
        status: "coming",
        rows: [
          { term: "Authority", value: "Priced per authority, agreed in the pilot" },
          { term: "Academies", value: "Reporting is free, on Academorix or through the portal" },
          {
            term: "Billing",
            value: `One invoice from us, in ${planValue("plans.currency")}. Prices exclude VAT`,
          },
        ],
      },
      faq: [
        {
          q: "Is Oversight available now?",
          a: "Oversight is in beta and offered by invitation. We start with a briefing and a demo on sample data; pilots follow.",
        },
        {
          q: "Can officials see children's names?",
          a: 'No. Officials see numbers and statuses, and counts under 6 show as "Fewer than 6". One named record opens only on a request a second official approves, and the academy and the family see that it was opened.',
        },
        {
          q: "What about academies that don't use Academorix?",
          a: "They use the free portal. They send counts and evidence at no cost, never names, and appear in the same register as everyone else.",
        },
        {
          q: "Does the academy see what we see?",
          a: "Yes. Requirements, findings and the score arrive in the academy's own console, worked out from its records, so the academy and the authority see the same number.",
        },
        {
          q: "Where is the data kept?",
          a: "An authority's data is kept in the country's own cell. Counts are worked out where each academy's data lives, and only counts and statuses leave it.",
        },
      ],
    },
    {
      _type: "ovsBriefing",
      _key: "briefing",
      anchor: "request-a-briefing",
      label: { lead: "Request a briefing" },
      title: "See Oversight with your team",
      lede: "A briefing on the command centre, the register and the portal, with sample data from an invented authority. A person from our team reads every request.",
      steps: [
        "A call about your offices, standards and how academies report today.",
        "A demo for your officials on the sample authority.",
        "A pilot plan, when pilots open.",
      ],
      form: {
        namePlaceholder: "Your name",
        emailPlaceholder: "you@authority.example",
        organization: "Authority or federation",
        organizationPlaceholder: "Its full name",
        role: "Your role",
        rolePlaceholder: "Choose one",
        roles: [
          { id: "licensing", label: "Licensing" },
          { id: "inspection", label: "Inspection" },
          { id: "safeguarding", label: "Safeguarding" },
          { id: "leadership", label: "Leadership" },
          { id: "it-data-protection", label: "IT or data protection" },
        ],
        scope: "You oversee",
        scopeOptions: [
          { id: "one-office", label: "One office" },
          { id: "several-offices", label: "Several offices" },
          { id: "federation", label: "A federation" },
        ],
        message: "Message",
        // in brackets, as every other form on the site says it; the bare word read as an identifier
        // and was never translated (ACA-2822)
        optional: "(optional)",
        messagePlaceholder:
          "Three offices and a swimming federation. We want licences and inspections in one place.",
        consent: "Academorix may contact me about this request. No newsletters unless I ask.",
        submit: "Send the request",
        note: "Your request is hosted on Amazon Web Services in Milan, Italy.",
        successTitle: "Request sent",
        successBody:
          "Thank you. A person from our team reads it and replies to {email} to set up the briefing.",
        errors: {
          organization: "Enter the name of your authority or federation.",
          role: "Choose your role.",
          scope: "Choose what you oversee.",
          consent: "Tick the box so we may contact you about this request.",
        },
      },
    },
    { _type: "ovsNext", _key: "next", anchor: "keep-exploring" },
  ],
};

export const DOCS: AnyDoc[] = [OVERSIGHT_PAGE];
