/**
 * "How academies are verified" (`/trust/how-academies-are-verified`): the page the Verified mark
 * leads to (academy site, family app, public certificate check). Every fact is from the console
 * boards of the recognition canvas: VerifyMap (how the mark is obtained, who sees it, how it renews
 * and is lost), AcademyVerification (the steps), MarkPopovers (what the mark says to a family) and
 * VerifiedMarksPublic (the table of where each mark shows and what is never shown). Nothing here
 * describes a check the boards do not state.
 */
import type { AnyDoc, PageDoc } from "../../schema";

const HOW_ACADEMIES_ARE_VERIFIED: PageDoc = {
  _type: "page",
  _id: "page.how-academies-are-verified",
  slug: "how-academies-are-verified",
  path: "/trust/how-academies-are-verified",
  title: "How academies are verified",
  seo: {
    title: "How academies are verified",
    description:
      "What the Verified academy mark means, what Academorix checks before an academy has it, and what families and the public never see.",
  },
  sections: [
    {
      _type: "hero",
      _key: "hero",
      title: "How academies are verified",
      body: "A Verified academy mark means Academorix has checked the academy and checks it again every year. Families and the public see the mark and the date it was last checked, never a document.",
    },
    {
      _type: "trustChecks",
      _key: "checks",
      anchor: "what-is-checked",
      layout: "split",
      eyebrow: "What is checked",
      title: "Five things have to be true",
      lede: "The mark is on while every one of them holds. When one stops being true, the mark goes off until it is fixed.",
      checks: [
        "The business: trade licence, bank account and tax registration",
        "The owner's identity, checked with the owner's consent",
        "A sports authority licence, where an authority asks for one",
        "A named safeguarding lead and deputy, both with valid safeguarding training",
        "Every person who works with children: background check, licence and first aid all valid",
      ],
    },
    {
      _type: "trustSays",
      _key: "never",
      anchor: "never-shown",
      items: [
        {
          title: "A mark never shows a document",
          body: "Families see the mark and the date it was last checked, never a licence, a number or an image of one.",
        },
        {
          title: "A mark never grants rights",
          body: "It never opens a record, a payment or a pickup.",
        },
        {
          title: "A mark goes off when a check fails",
          body: "It stays off until the academy fixes it.",
        },
      ],
    },
    {
      _type: "table",
      _key: "where",
      anchor: "where-each-mark-shows",
      eyebrow: "The marks",
      title: "Where each mark shows",
      lede: "Families and the public see a mark and a date, never a document.",
      caption: "Where each mark shows, and what is never shown",
      columns: ["Mark", "Academy site", "Family app", "Never shown"],
      rows: [
        [
          "Verified academy",
          'Beside the name on every page; opens "What this means".',
          "Top of the academy page and on the registration step.",
          "Trade licence, bank account, tax number.",
        ],
        [
          "Verified coach",
          "On the coach card and the coach page, with the official photo.",
          "On the coach profile, in the team and in session reminders.",
          "Background check, licence, first aid, reference numbers.",
        ],
        [
          "Identity checked",
          "Not shown.",
          "Not shown to other families. A guardian sees it on their own child.",
          "Document type, number or image; the method used.",
        ],
        [
          "Guardian verified",
          "Not shown.",
          "On the guardian profile. Co-guardians see each other.",
          "Emirates ID, passport, UAE PASS details.",
        ],
      ],
    },
    {
      _type: "trustQa",
      _key: "questions",
      anchor: "questions",
      layout: "split",
      eyebrow: "Questions",
      title: "What families and academies ask",
      items: [
        {
          q: "How does an academy get the mark?",
          a: "The owner submits the academy for review. Academorix answers within 2 working days.",
        },
        {
          q: "How often is an academy checked again?",
          a: "Every year by Academorix, and on the date each step runs out. The owner and admin are told 30 days before.",
        },
        {
          q: "Can I see the academy's documents?",
          a: "No. Documents stay with the academy. You only see the mark and a date.",
        },
        {
          q: "Is verifying a web address the same thing?",
          a: "No. Domain verification proves an academy owns its web address. It is not a mark.",
        },
      ],
    },
    {
      _type: "trustClosing",
      _key: "closing",
      anchor: "certificates",
      eyebrow: "Certificates",
      title: "Got a certificate from an academy?",
      primary: { label: "Check a certificate", href: "/check", variant: "primary" },
      secondary: { label: "Read the Trust page", href: "/trust", variant: "secondary" },
    },
  ],
};

export const DOCS: AnyDoc[] = [HOW_ACADEMIES_ARE_VERIFIED];
