/**
 * "How academies are verified" (`/trust/how-academies-are-verified`): the page the Verified mark
 * leads to (academy site, family app, public certificate check). Redesigned for ACA-2323 (design
 * "Academy Verification Marks"): the four marks as the page's tiers, the academy's five checks as
 * stages, the life of a mark, where each mark shows and what a family sees.
 *
 * Every fact is from the console boards of the recognition canvas: VerifyMap (how each mark is
 * obtained, who sees it, how it renews and is lost), VerifiedMarks (the shield, "remove, never grey
 * out"), AcademyVerification (the steps), MarkPopovers (what a mark says to a family) and
 * VerifiedMarksPublic (the table), and from the verification service (`badgeOf` is display only, an
 * expired check is no mark, a minor is never a subject). Nothing here describes a check the boards
 * do not state. The three promises, the table and the first four questions keep their words.
 *
 * People and the academy in the drawn screens are samples (board names), labelled as samples.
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
      _type: "verifyHero",
      _key: "hero",
      eyebrow: "Trust",
      title: "How academies are verified",
      titleMark: "verified",
      body: "A Verified academy mark means Academorix has checked the academy and checks it again every year. Families and the public see the mark and the date it was last checked, never a document.",
      primary: { label: "Check a certificate", href: "/check", variant: "primary" },
      secondary: { label: "What is checked", href: "#what-is-checked", variant: "secondary" },
      marksLabel: "The four marks",
      marks: [
        { kind: "academy", name: "Verified academy" },
        { kind: "coach", name: "Verified coach" },
        { kind: "identity", name: "Identity checked" },
        { kind: "guardian", name: "Guardian verified" },
      ],
      example: {
        label:
          "Example: an academy name with the Verified academy mark and the day it was last checked",
        name: "Elite Sports Academy",
        place: "Dubai · 2 branches",
        mark: "Verified academy",
        date: "Last checked 10 Nov 2026",
        sample: "Example academy · sample data",
      },
    },
    {
      _type: "verifyMarks",
      _key: "marks",
      anchor: "the-marks",
      eyebrow: "The marks",
      title: "Four marks, each with one job",
      lede: "One shield, four meanings. Each mark says one thing about one academy or one person, and always shows with its name beside it.",
      labels: {
        checked: "What is checked",
        seenBy: "Who sees it",
        renewed: "Checked again",
        off: "Goes off when",
      },
      items: [
        {
          kind: "academy",
          name: "Verified academy",
          for: "For the academy",
          job: "Tells a family the academy is a real, licensed business that names who keeps children safe.",
          checked: [
            "The five checks below: the business, the owner's identity, a sports authority licence where one is asked for, the safeguarding lead and deputy, and every person who works with children.",
          ],
          seenBy:
            "Everyone: beside the academy's name on its site, at the top of its page in the family app, and on the public certificate check.",
          renewed: "Every year by Academorix, and on the date each step runs out.",
          off: "Any one of the five stops being true. It stays off until the academy fixes it.",
        },
        {
          kind: "coach",
          name: "Verified coach",
          for: "For each coach and staff member who works with children",
          job: "Tells a family that the person with their child has passed the checks the academy asks for.",
          checked: [
            "Background check for working with children",
            "Coaching licence and first aid, all valid",
            "Identity, with UAE PASS or a document check",
            "An approved official photo",
          ],
          seenBy:
            "Families see the mark on the official photo. Staff and admins see each credential and its date.",
          renewed: "Each credential on its own date. Reminders 30 days before, then every week.",
          off: "A required credential runs out or is missing. Until it is renewed, the coach can't be put on a team or a session.",
        },
        {
          kind: "identity",
          name: "Identity checked",
          for: "For adults: staff, guardians and adult athletes",
          job: "Tells the academy a person is who they say they are. It adds no rights.",
          checked: [
            "The name matches an official ID",
            "The face matches the ID photo",
            "The person agreed to the check",
          ],
          seenBy:
            "The person and their academy's staff. Never other families, never a public page. A child is never asked for a document or a selfie.",
          renewed: "Only when the document on file runs out.",
          off: "The check runs out. A new check shows its new date.",
        },
        {
          kind: "guardian",
          name: "Guardian verified",
          for: "For guardians, at pickup",
          job: "Tells the coach on duty at release that the adult collecting is a checked guardian.",
          checked: [
            "The guardian signs in with UAE PASS or passes a document check. Each pickup person is added by a guardian and shown by photo and one-time code.",
          ],
          seenBy:
            "The coach on duty, from 30 minutes before the session to 30 minutes after. Co-guardians see each other's mark.",
          renewed: "Once per guardian. A pickup person is confirmed again each season.",
          off: "A guardian is removed or a pickup person runs out. Pickup still follows the child's pickup list.",
        },
      ],
      fit: {
        label: "How the marks fit together",
        inputs: [
          { kind: "identity", name: "Identity checked", text: "on the owner" },
          {
            kind: "coach",
            name: "Verified coach",
            text: "on every person who works with children",
          },
        ],
        output: {
          kind: "academy",
          name: "Verified academy",
          text: "stands on both, plus the business and the safeguarding lead and deputy. When one person's check lapses, the academy mark is checked too.",
        },
      },
    },
    {
      _type: "verifyChecks",
      _key: "checks",
      anchor: "what-is-checked",
      eyebrow: "What is checked",
      title: "Five things have to be true",
      lede: "The mark is on while every one of them holds. When one stops being true, the mark goes off until it is fixed.",
      items: [
        {
          kind: "business",
          title: "The business",
          body: "Trade licence, bank account and tax registration.",
          neverShown: "Never shown: licence, bank account, tax number",
        },
        {
          kind: "owner",
          title: "The owner's identity",
          body: "Checked with the owner's consent.",
          neverShown: "Never shown: the document or the method used",
        },
        {
          kind: "licence",
          title: "A sports authority licence",
          body: "Where an authority asks for one.",
        },
        {
          kind: "safeguarding",
          title: "A safeguarding lead and deputy",
          body: "Both named, both with valid safeguarding training.",
        },
        {
          kind: "staff",
          title: "Every person who works with children",
          body: "Background check, licence and first aid all valid.",
          neverShown: "Never shown: checks, licences, reference numbers",
        },
      ],
      demo: {
        label:
          "Example: an academy's five checks complete one by one, then the Verified academy mark is on",
        bar: "Settings › Verification › Verified academy",
        steps: "Steps",
        done: "5 of 5 done",
        rows: [
          { label: "Business", status: "Verified" },
          { label: "Owner identity", status: "Verified" },
          { label: "Sports authority licence", status: "Valid" },
          { label: "Safeguarding lead and deputy", status: "Named" },
          { label: "Staff working with children", status: "14 of 14" },
        ],
        mark: "Verified academy",
        markNote: "Submitted for review. Academorix answers within 2 working days.",
        sample: "Example · sample data",
        replay: "Play again",
      },
    },
    {
      _type: "verifyLifecycle",
      _key: "life",
      anchor: "life-of-a-mark",
      eyebrow: "Life of a mark",
      title: "A mark is never permanent",
      lede: "It is checked, shown with its date, checked again, and taken down the day something stops being true.",
      steps: [
        {
          kind: "waiting",
          title: "Checked",
          body: "The owner submits the academy for review once the five checks are in.",
          chip: "Answer within 2 working days",
        },
        {
          kind: "on",
          title: "Shown",
          body: "The mark goes on, with the day it was last checked. The owner and admin are told.",
          chip: "Mark and date only",
        },
        {
          kind: "on",
          title: "Checked again",
          body: "Every year by Academorix, and on the date each step runs out. The owner and admin hear 30 days before.",
          chip: "Yearly, and on each expiry",
        },
        {
          kind: "off",
          title: "Off",
          body: "A step stops being true. The mark is removed, never greyed out. Families see no mark and no reason.",
          chip: "Until it is fixed",
        },
        {
          kind: "on",
          title: "Back on",
          body: "The academy fixes it, the step is checked, and the mark returns with its new date.",
          chip: "New date shown",
        },
      ],
      loop: "The same cycle runs for a Verified coach, on each credential's own date.",
    },
    {
      _type: "verifyPromises",
      _key: "never",
      anchor: "never-shown",
      title: "Three promises",
      items: [
        {
          kind: "document",
          title: "A mark never shows a document",
          body: "Families see the mark and the date it was last checked, never a licence, a number or an image of one.",
        },
        {
          kind: "rights",
          title: "A mark never grants rights",
          body: "It never opens a record, a payment or a pickup.",
        },
        {
          kind: "off",
          title: "A mark goes off when a check fails",
          body: "It stays off until the academy fixes it.",
        },
      ],
    },
    {
      _type: "verifyPlaces",
      _key: "where",
      anchor: "where-each-mark-shows",
      eyebrow: "The marks",
      title: "Where each mark shows",
      lede: "Families and the public see a mark and a date, never a document.",
      tabsLabel: "Where the marks show",
      tabs: [
        {
          frame: "site",
          label: "Academy site",
          alt: "Example academy site: the Verified academy chip beside the name opens What this means; coach cards carry the Verified coach shield on the official photo",
          url: "elitesports.academorix.com/coaches",
          academy: "Elite Sports Academy",
          chip: "Verified academy",
          nav: ["Programmes", "Coaches", "Register"],
          popTitle: "What this means",
          popBody:
            "Academorix has checked this academy and checks it again every year. Last checked 10 Nov 2026.",
          popLink: "How academies are verified",
          coaches: [
            { name: "Omar Haddad", role: "Head coach", chip: "Verified coach" },
            { name: "Sara Nasser", role: "Coach", chip: "Verified coach" },
            { name: "Leila Farouk", role: "Coach" },
          ],
          sample: "Example academy · sample names · photos drawn as initials",
          notes: [
            {
              kind: "academy",
              name: "Verified academy",
              body: 'Beside the academy\'s name on every page. It opens "What this means" with the day it was last checked.',
            },
            {
              kind: "coach",
              name: "Verified coach",
              body: "On the coach card and the coach page, at the corner of the official photo. A coach with no mark simply has none: no reason is shown.",
            },
          ],
        },
        {
          frame: "app",
          label: "Family app",
          alt: "Example family app: the Verified academy mark at the top of the academy page and on the registration step; the coach's photo carries the Verified coach shield",
          academy: "Elite Sports Academy",
          chip: "Verified academy",
          place: "Downtown Sports Park",
          sessions: [
            { title: "Saturday 09:00 · Pitch 2", line: "U10 Boys", coach: "Omar Haddad" },
            { title: "Sunday 16:00 · Pool", line: "Swim Level 3", coach: "Sara Nasser" },
          ],
          step: "Registration: you are joining a verified academy.",
          sample: "Sample data",
          notes: [
            {
              kind: "academy",
              name: "Verified academy",
              body: 'At the top of the academy page and on the registration step. A tap opens the same "What this means" as a sheet.',
            },
            {
              kind: "coach",
              name: "Verified coach",
              body: "On the coach profile, in the team and in session reminders.",
            },
            {
              kind: "guardian",
              name: "Guardian verified",
              body: "On the guardian profile. Co-guardians see each other's mark. Children keep their drawn avatars and never carry a mark.",
            },
          ],
        },
        {
          frame: "staff",
          label: "Academy staff",
          alt: "Example staff view: a guardian's profile with Identity checked beside the name, and the release screen showing Guardian verified to the coach on duty",
          bar: "People › Guardians",
          name: "Ahmed Rahman",
          sub: "Guardian of Zayd · U10 Boys",
          chip: "Identity checked",
          facts: [
            { label: "Checked", value: "4 Oct 2026" },
            { label: "Document", value: "Not shown" },
            { label: "Rights", value: "None added. Pickup follows Zayd's pickup list." },
          ],
          release: {
            label: "Release · Saturday 10:30 · coach on duty",
            chip: "Guardian verified",
            note: "Shown from 30 minutes before the session to 30 minutes after.",
          },
          sample: "Sample names · drawn avatar, never a photo of a family",
          notes: [
            {
              kind: "identity",
              name: "Identity checked",
              body: "Beside an adult's name on their profile and in staff views. Never on a public page or to other families.",
            },
            {
              kind: "guardian",
              name: "Guardian verified",
              body: "Seen by the coach on duty at release. The one-time code and the pickup list still decide who collects.",
            },
          ],
        },
      ],
      table: {
        caption: "Where each mark shows, and what is never shown",
        columns: ["Mark", "Academy site", "Family app", "Never shown"],
        rows: [
          {
            kind: "academy",
            cells: [
              "Verified academy",
              'Beside the name on every page; opens "What this means".',
              "Top of the academy page and on the registration step.",
              "Trade licence, bank account, tax number.",
            ],
          },
          {
            kind: "coach",
            cells: [
              "Verified coach",
              "On the coach card and the coach page, with the official photo.",
              "On the coach profile, in the team and in session reminders.",
              "Background check, licence, first aid, reference numbers.",
            ],
          },
          {
            kind: "identity",
            cells: [
              "Identity checked",
              "Not shown.",
              "Not shown to other families. A guardian sees it on their own child.",
              "Document type, number or image; the method used.",
            ],
          },
          {
            kind: "guardian",
            cells: [
              "Guardian verified",
              "Not shown.",
              "On the guardian profile. Co-guardians see each other.",
              "Emirates ID, passport, UAE PASS details.",
            ],
          },
        ],
      },
    },
    {
      _type: "verifyMeaning",
      _key: "meaning",
      anchor: "what-a-family-sees",
      eyebrow: "What a family sees",
      title: "What a mark tells you",
      lede: "Tap or focus any mark. It says what was checked, who confirmed it and when, and what it means for you. Never a document or a number.",
      items: [
        {
          kind: "academy",
          label: "Example: the Verified academy popover",
          title: "Verified academy",
          meaning: "Academorix has checked Elite Sports Academy and checks it again every year.",
          checkedLabel: "What was checked",
          checked: [
            "A valid business licence",
            "A named safeguarding lead and deputy",
            "Everyone who works with children is verified",
          ],
          by: "Confirmed by {who} on 10 Nov 2026",
          who: "Academorix",
          benefit: "You are joining a real, licensed academy that names who keeps children safe.",
          caption: "On the academy site and in the family app.",
        },
        {
          kind: "coach",
          label: "Example: the Verified coach popover",
          title: "Verified coach",
          meaning: "Elite Sports Academy has checked Omar Haddad and keeps his checks in date.",
          checkedLabel: "What was checked",
          checked: [
            "His identity",
            "A background check for working with children",
            "His coaching licence and first aid",
          ],
          by: "Confirmed by {who} on 12 Nov 2026",
          who: "Elite Sports Academy",
          benefit:
            "The coach with your child has passed the checks the academy asks for. If one lapses, the mark goes away.",
          caption: "On a coach's official photo.",
        },
      ],
      lapsed: {
        label: "When a check lapses",
        name: "Sara Nasser",
        role: "Coach · Swimming",
        family: "What families see: no mark, and no reason.",
        chip: "First aid expired 12 Nov",
        staff:
          "What staff see: no mark, and why. She can't be put on a session until it is renewed.",
        caption: "A lapsed mark is removed, never greyed out.",
      },
    },
    {
      _type: "trustQa",
      _key: "questions",
      anchor: "questions",
      layout: "split",
      variant: "accordion",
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
          q: "Which marks are there?",
          a: "Four. Verified academy is for the academy. Verified coach is for each person who works with children. Identity checked is for adults, seen inside the academy only. Guardian verified is seen by the coach on duty at pickup.",
        },
        {
          q: "Does a mark let anyone see more about my child?",
          a: "No. A mark never opens a record, a payment or a pickup. What a person can see and do is decided separately, every time.",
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
      lede: "A valid certificate carries the academy's seal. Check it on Academorix to see who issued it and whether it still stands.",
      primary: { label: "Check a certificate", href: "/check", variant: "primary" },
      secondary: { label: "Read the Trust page", href: "/trust", variant: "secondary" },
      seal: {
        label: "Example certificate with the certificate seal",
        award: "Player of the Month",
        name: "Zayd",
        line: "U10 Boys · October 2026",
        check: "Check at academorix.com/check",
      },
    },
  ],
};

export const DOCS: AnyDoc[] = [HOW_ACADEMIES_ARE_VERIFIED];
