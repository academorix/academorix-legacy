/**
 * Documents of the "ai" area in the 2026-11 redesign (part of the local snapshot, the seed of
 * the Sanity dataset). A document here with the same type and slug as an earlier one replaces it.
 *
 * `/ai` (boards LandAIPageP1 to P3, canvas v43): Academorix AI. The night hero with the Assistant's
 * answer and its sources, the engine in seven phases from data in to data out, what comes out for
 * each group of people, for coaches, for the office, credits on every plan, consent and data use,
 * questions, the previous / next cards and the closing band. The product bar (drawn by the shell)
 * links to the anchors sidekick, for-coaches, for-the-office, safety-and-privacy and credits.
 *
 * Every figure is built here from the price book in `@academorix/domain` (credits, video hours,
 * plan prices, packs, trial days), never typed. AI processing in the United States or the European
 * Union is the one exception to UAE storage; nothing sent is used to train models.
 */
import {
  ACADEMY_PLANS,
  ACADEMY_PLAN_CURRENCY,
  ACADEMY_PLAN_IDS,
  AI_TOKEN_CREDITS_PER_MONTH,
  SIDEKICK_PACKS,
  SIDEKICK_PACK_IDS,
  TRIAL_DAYS,
  VIDEO_ANALYSES_PER_MONTH,
  VIDEO_MINUTES_PER_UNIT,
  currencyExponent,
  type AcademyPlanId,
} from "@academorix/domain";

import { DEMO_HREF, START_TRIAL_HREF } from "../../../site";
import type { AnyDoc, ProductShot } from "../../schema";

/* ------------------------------------------------------------------------- price book */

const PLAN_CURRENCY = ACADEMY_PLAN_CURRENCY;
const n = (v: number) => v.toLocaleString("en-US");
/** "AED 249.00": the code and every decimal the currency is charged in, from minor units. */
const price = (minor: number, currency = PLAN_CURRENCY) => {
  const exp = currencyExponent(currency);
  const amount = new Intl.NumberFormat("en-US", {
    minimumFractionDigits: exp,
    maximumFractionDigits: exp,
  }).format(minor / 10 ** exp);
  return `${currency} ${amount}`;
};
const credits = (p: AcademyPlanId) => n(AI_TOKEN_CREDITS_PER_MONTH[p] ?? 0);
/** Footage hours a month: videos × the minutes one video covers (price book D5). */
const hours = (p: AcademyPlanId) => n((VIDEO_ANALYSES_PER_MONTH[p] * VIDEO_MINUTES_PER_UNIT) / 60);
const planPrice = (p: AcademyPlanId) =>
  `${ACADEMY_PLANS[p].priceFrom ? "from " : ""}${price(ACADEMY_PLANS[p].monthlyPriceMinor)}`;

/** "500 credits for AED 49.00, 2,000 for AED 169.00, 10,000 for AED 699.00". */
const PACKS = SIDEKICK_PACK_IDS.map((id, i) => {
  const pack = SIDEKICK_PACKS[id];
  const cost = price(pack.prices[PLAN_CURRENCY] ?? 0);
  return i === 0 ? `${n(pack.credits)} credits for ${cost}` : `${n(pack.credits)} for ${cost}`;
}).join(", ");

const plan = (p: AcademyPlanId) => ACADEMY_PLANS[p].name;

/**
 * "Which plans include it?", written with the price book's figures (the Arabic and Russian
 * dictionaries import this key).
 */
export const AI_PLANS_ANSWER = `Every plan. ${plan("starter")} has ${credits("starter")} credits a month, ${plan("pro")} ${credits("pro")}, ${plan("business")} ${credits("business")} and ${plan("enterprise")} ${credits("enterprise")}. Unused credits don't roll over, and extra packs can be bought.`;

/* ---------------------------------------------------------------------------------- shots */

/** Screens captured from the boards (`scripts/land-shot.mjs`, canvas v43). */
const SHOTS = {
  answer: {
    frame: "browser",
    theme: "dark",
    src: "/shots/ai/assistant-answer.webp",
    width: 1600,
    height: 1016,
    alt: "The Assistant answering which U12 Girls families have not paid for November: three families, AED 1,125.00 in total, with the records it read listed as sources and a draft reminder that waits for approval",
  },
  sources: {
    frame: "stage",
    theme: "dark",
    src: "/shots/ai/assistant-sources.webp",
    width: 993,
    height: 459,
    alt: "Used 5 sources: the U12 Girls roster, three invoices and the registers for 30 days",
  },
  draft: {
    frame: "browser",
    theme: "light",
    tray: true,
    flush: ["b"],
    src: "/shots/ai/answer-draft.webp",
    width: 1368,
    height: 1503,
    alt: "One answer: three athletes owe AED 1,125.00, a table of Lina, Maya and Layla with their fees and days late, a reminder draft that has not been sent, and the five sources it used",
    caption: "The words, the figures, the draft and the five records it used.",
  },
} satisfies Record<string, ProductShot>;

/* ----------------------------------------------------------------------------------- page */

export const DOCS: AnyDoc[] = [
  {
    _type: "page",
    _id: "page-ai",
    slug: "ai",
    path: "/ai",
    title: "Academorix AI",
    seo: {
      title: "Academorix AI: built for the people who coach kids",
      description:
        "Academorix AI reads what your academy already records and turns it into briefs, summaries and suggestions. Every answer is an editable draft, and a person decides what happens next.",
    },
    sections: [
      {
        _type: "aiHero",
        _key: "ai-hero",
        badge: "Academorix AI · On every plan",
        status: "beta",
        title: "AI built for the people who coach kids",
        titleMark: "kids",
        body: "Academorix AI reads what your academy already records and turns it into briefs, summaries and suggestions. Every answer is an editable draft, labelled as AI-generated, and a person decides what happens next.",
        ctas: [
          { label: "See how it works", href: "#sidekick", variant: "secondary" },
          { label: "What comes out", href: "#data-out", variant: "tertiary" },
        ],
        shot: SHOTS.answer,
        lift: SHOTS.sources,
        liftWidth: 330,
      },
      {
        _type: "aiPhases",
        _key: "ai-engine",
        anchor: "sidekick",
        tone: "muted",
        eyebrow: "How it works",
        title: "Eight phases, from data in to data out",
        titleMark: "out",
        lede: "Follow one request through the engine: what it may read, what is removed before anything leaves Academorix, and the checks that run before a draft reaches a person.",
        indexLabel: "Engine phases",
        phaseLabel: "Phase",
        specsLabel: "Specification",
        dataIn: "Data in",
        dataOut: "Data out",
        stackAlt:
          "The engine as a stack of seven layers, from the records it reads at the top to the checked draft at the bottom. Layer 3, removing contact details, is lit.",
        highlight: 3,
        phases: [
          {
            label: "Collect the records",
            title: "Start from records your academy already keeps",
            body: "The engine has no data of its own. Every answer starts from what coaches and staff have entered in Academorix, and only from a short, fixed list of facts for each kind of request.",
            specs: [
              "Only data your academy already holds: sessions, attendance, assessments and, for billing questions, balances and invoices, plus what you type",
              "A fixed list of facts for each kind of request",
              "Safeguarding and medical records are never read",
              "Only children whose family allowed AI are included",
            ],
          },
          {
            label: "Know who's asking",
            title: "Run with the asker's own permissions",
            body: "The same question means different things to a coach, an owner, a guardian and an athlete. The engine reads as the person asking, so it only uses records they could already open.",
            specs: [
              "Who is asking: a coach, an owner, a guardian or an athlete",
              "Only the academy, branches and teams they can see",
              "The record on screen, named beside the answer",
              "The sport's own attributes and scales",
            ],
          },
          {
            label: "Remove contact details",
            title: "Strip contact details and ID numbers",
            body: "Before anything leaves Academorix, email addresses and long numbers are replaced with placeholders. Children appear by first name. Only a count of what was removed is kept.",
            specs: [
              "Email addresses removed",
              "Phone, card and ID numbers removed",
              "Bank account numbers removed",
            ],
          },
          {
            label: "Draft the output",
            title: "Draft something useful",
            body: "What comes out is a draft: a brief before a session, a summary for a family or a suggestion for a coach, labelled as AI-generated and open for editing before anyone uses it.",
            specs: [
              "A brief, a summary or a suggestion, never a verdict",
              "Written in English, Arabic or Russian",
              "The record it is about named beside it",
            ],
          },
          {
            label: "Check before it's shown",
            title: "Check it before anyone uses it",
            body: "Before a draft reaches a screen it is checked for health or safeguarding terms that weren't in the request, for grading or ranking a child, and for the right language. A draft that fails is held back.",
            specs: [
              "Rating suggestions must name a real attribute of the sport and fit its scale",
              "The engine never saves ratings: it pre-fills, and a coach decides",
              "It never ranks or compares children",
              "A person approves anything that is saved or sent",
            ],
          },
          {
            label: "Your academy's controls",
            title: "Your academy decides when it runs",
            body: "Academorix AI stays off until an owner or admin turns it on, and they can set a monthly allowance. Limits per person and per academy keep use predictable.",
            specs: [
              "Off until an owner or admin switches it on",
              "Monthly AI credits by plan, and an optional lower cap",
              "Up to 20 requests a minute per person",
            ],
          },
          {
            label: "Safety and privacy",
            title: "Safety and privacy, all the way through",
            body: "These hold in every phase and on every plan. An academy can switch AI off at any time, and everything else keeps working.",
            specs: [
              "Child data minimised: only what a request needs",
              "Stored in the UAE. Requests are processed outside the UAE by a listed sub-processor, in the United States or the European Union",
              "Not used to train AI models",
              "Every use recorded in the audit log, with counts and never the text",
            ],
          },
        ],
        more: { label: "Questions", href: "#questions" },
      },
      {
        _type: "aiOutputs",
        _key: "ai-outputs",
        anchor: "data-out",
        eyebrow: "Data out",
        title: "What comes out the other end",
        titleMark: "end",
        lede: "Each output is an editable draft, labelled as AI-generated, that a person checks. Here they are by the people who use them.",
        shot: SHOTS.draft,
        groups: [
          {
            icon: "stopwatch",
            title: "Coaches",
            outputs: [
              {
                title: "Coach brief",
                body: "Before the day's sessions: what's on, where, which replies are pending and one thing to plan for this week.",
              },
              {
                title: "Player summary and session notes",
                body: "A player at a glance, and session notes drafted from the register for the coach to finish.",
              },
              {
                title: "Assessment suggestions",
                body: "Ratings suggested from a coach's observation, checked against the sport's attributes. The coach applies them, or doesn't.",
              },
            ],
          },
          {
            icon: "home",
            title: "Owners and staff",
            outputs: [
              {
                title: "Ask the assistant",
                body: "A question about the record on screen, answered from that record with its sources, or a pointer to where to look.",
              },
              {
                title: "Drafts you confirm",
                body: "Reminders and messages written for you, waiting for your yes before anything is sent.",
              },
            ],
          },
          {
            icon: "persons",
            title: "Families",
            outputs: [
              {
                title: "Family weekly summary",
                body: "One short summary per child: attendance so far and the week's sessions, in the family's language.",
              },
            ],
          },
          {
            icon: "medal",
            title: "Athletes 18 and over",
            outputs: [
              {
                title: "Progress and drills",
                body: "An encouraging progress note and three simple drills aimed at what they're working on. Never for athletes under 18.",
              },
            ],
          },
        ],
      },
      {
        _type: "aiChecks",
        _key: "for-coaches",
        anchor: "for-coaches",
        eyebrow: "For coaches",
        title: "A brief before the session, notes after it",
        lede: "The Assistant reads the register, the plan and the replies waiting, and drafts a one-page brief for the coach. After the session it drafts the notes from who was there. The coach edits and keeps them.",
        checks: [
          "A coach brief before the day's sessions",
          "A player at a glance, drafted from the register",
          "Assessment suggestions for the coach to approve",
          "Drafts stay apart until the coach keeps them",
        ],
      },
      {
        _type: "aiChecks",
        _key: "for-the-office",
        anchor: "for-the-office",
        eyebrow: "For the office",
        title: "The follow-ups nobody has time to write",
        lede: "Ask a question about fees, attendance or enrolments and get the answer with the records behind it. Reminders and messages are drafted for you and wait for your yes before they send.",
        checks: [
          "Who owes what, and how late",
          "Reminders drafted in English, Arabic or Russian",
          "Every answer lists the records it used",
          "Nothing is sent without a person approving it",
        ],
      },
      {
        _type: "aiAllowance",
        _key: "credits",
        anchor: "credits",
        tone: "muted",
        eyebrow: "Credits",
        title: "On every plan, with a monthly allowance",
        lede: `Every plan includes AI credits each month. A typical answer uses 2 or 3 credits, and the ${TRIAL_DAYS}-day trial includes credits too.`,
        checks: [
          "Unused credits don't roll over",
          `Extra packs: ${PACKS}`,
          "An owner can set a lower monthly cap",
          "Running out pauses the Assistant, and nothing else",
        ],
        link: { label: "Compare plans", href: "/pricing" },
        rowsLabel: "Allowance",
        columns: ACADEMY_PLAN_IDS.map((p) => ACADEMY_PLANS[p].name),
        rows: [
          { label: "AI credits a month", strong: true, values: ACADEMY_PLAN_IDS.map(credits) },
          {
            label: "Video hours a month",
            status: "beta",
            strong: true,
            values: ACADEMY_PLAN_IDS.map(hours),
          },
          { label: "Plan price a month", values: ACADEMY_PLAN_IDS.map(planPrice) },
        ],
      },
      {
        _type: "aiConsent",
        _key: "consent",
        anchor: "safety-and-privacy",
        eyebrow: "Consent and data use",
        title: "A yes for every child it reads",
        titleMark: "yes",
        lede: "Academorix AI only works with a child's records when their guardian has said yes, or the athlete has from 18. An athlete under 18 never gets an Assistant of their own.",
        cards: [
          {
            icon: "person",
            title: "Consent per child",
            body: "A child's data reaches Academorix AI only with a current yes in the Consent Centre. No decision means no.",
          },
          {
            icon: "lock",
            title: "Not for athletes under 18",
            body: "An athlete under 18 gets no Assistant of their own. Coaches and guardians may still use it, with the family's yes.",
          },
          {
            icon: "shield",
            title: "Never a verdict on a child",
            body: "It never selects, rates or ranks a child on its own. It suggests, and a person decides.",
          },
        ],
        whereLabel: "Where each part runs",
        regions: [
          {
            flag: "ae",
            name: "United Arab Emirates",
            body: "Your records, the answers and the drafts are stored here",
            kind: "stored",
            chip: "Stored",
          },
          {
            flag: "us",
            name: "United States",
            body: "Requests processed by Anthropic's Claude API, not used to train models",
            kind: "processed",
            chip: "Processed",
          },
          {
            flag: "eu",
            name: "European Union",
            body: "Amazon Bedrock in Sweden, if Academorix switches to it",
            kind: "processed",
            chip: "Processed",
          },
        ],
        whereNote:
          "Processing outside the UAE is the one stated exception to UAE storage. Nothing sent is used to train AI models, and every use is in the audit log with counts, never the text.",
        neverLabel: "What it never reads",
        never: [
          "Message text",
          "Medical records and the medical card",
          "Safeguarding cases and concerns",
          "Incident reports",
          "Pickup people and their pictures",
          "A child whose family hasn't allowed it",
          "Bank details and card numbers",
          "Anything outside the asker's role",
        ],
        link: { label: "Read the trust centre", href: "/trust" },
      },
      {
        _type: "aiQuestions",
        _key: "ai-faq",
        anchor: "questions",
        tone: "muted",
        eyebrow: "Questions",
        title: "Questions, answered",
        lede: "What owners, coaches and families ask us most about Academorix AI.",
        structuredData: true,
        items: [
          {
            q: "Is Academorix AI available now?",
            a: "Yes, as a beta. It is in the console and the apps today, and we are still improving it. An owner or admin turns it on in the academy's settings, and it stays off until they do.",
          },
          {
            q: "Will it make decisions about my athletes?",
            a: "No. It never selects, rates or grades a child on its own. It drafts and suggests, says which screen it was asked about, and a coach or owner decides.",
          },
          {
            q: "What data does it read?",
            a: "Only what your academy already records, and only a fixed list of facts for each kind of request: sessions, attendance, assessments and, for billing questions, balances and invoices. Message text, safeguarding and medical records are never read.",
          },
          {
            q: "Who can see what it produces?",
            a: "Only the person who asked. It uses the same permissions as the rest of Academorix, so a coach's brief covers their own teams.",
          },
          {
            q: "Is our data used to train AI models?",
            a: "No. Your data is stored in the UAE. Requests are processed outside the UAE by Anthropic's Claude API in the United States, or by Amazon Bedrock in the EU if Academorix switches to it. Contact details and ID numbers are removed first.",
          },
          {
            q: "Which languages does it write in?",
            a: "English, Arabic and Russian. Each person gets drafts in the language they use Academorix in.",
          },
          {
            q: "Can my academy switch it off?",
            a: "Yes. An owner or admin can turn it off at any time, and every other part of Academorix keeps working as before.",
          },
          { q: "Which plans include it?", a: AI_PLANS_ANSWER },
        ],
      },
      { _type: "aiNext", _key: "next", anchor: "keep-exploring" },
      {
        _type: "cta",
        _key: "ai-cta",
        anchor: "start",
        eyebrow: "Academorix AI",
        title: "See it with your own academy",
        body: "We show you the Assistant on a practice academy set up with your sports, then answer your questions.",
        primary: { label: "Book a demo", href: DEMO_HREF, variant: "primary" },
        secondary: { label: `Start ${TRIAL_DAYS}-day free trial`, href: START_TRIAL_HREF },
        fine: "The trial needs no card. No VAT charged on Academorix prices.",
      },
    ],
  },
];
