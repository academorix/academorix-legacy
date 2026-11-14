/**
 * `/ai` — Academorix AI. One page: hero, the sticky scroll-driven engine (eight phases, data in →
 * data out) and the "data out" cards. Every output card is one capability the apps ship today
 * (`services/insights/assistant/capabilities.ts`); every phase spec is something the engine
 * (`services/platform/ai`) enforces.
 */
import {
  AI_TOKEN_CREDITS_PER_MONTH,
  AI_TRIAL_TOKEN_CREDITS,
  VIDEO_ANALYSES_PER_MONTH,
  VIDEO_TRIAL_ANALYSES,
  type AcademyPlanId,
} from "@academorix/domain";
import { START_TRIAL_HREF } from "../../site";
import type { AiTeaserSection, PageDoc } from "../schema";

/** A plan's Sidekick credits a month (owner decision 2026-11-12): "500" … "10,000". */
const credits = (plan: AcademyPlanId): string =>
  (AI_TOKEN_CREDITS_PER_MONTH[plan] ?? 0).toLocaleString("en-US");

/** A plan's Video Analytics footage hours a month: "2" … "24" (D5; one video = 2 hours). */
const videos = (plan: AcademyPlanId): string =>
  (VIDEO_ANALYSES_PER_MONTH[plan] * 2).toLocaleString("en-US");

/**
 * "Which plans include it?": two allowances on every plan (owner decision 2026-11-12) — Sidekick
 * credits and Video Analytics videos — from the platform price list, so the page and the meters
 * agree.
 */
export const AI_PLAN_CREDITS_ANSWER = `Every plan includes two monthly AI allowances. Sidekick credits: Starter ${credits("starter")}, Pro ${credits("pro")}, Business ${credits("business")} and Enterprise ${credits("enterprise")} or more, and ${AI_TRIAL_TOKEN_CREDITS.toLocaleString("en-US")} during the free trial; a typical answer uses 2 or 3 credits. Video Analytics: Starter ${videos("starter")}, Pro ${videos("pro")}, Business ${videos("business")} and Enterprise ${videos("enterprise")} or more hours of match footage a month, and ${VIDEO_TRIAL_ANALYSES * 2} hours during the trial. Unused allowance doesn't roll over, extra AI packs can be bought (video packs are coming soon), and an academy can set a lower monthly cap.`;

export const AI_PAGES: PageDoc[] = [
  {
    _type: "page",
    _id: "page-ai",
    slug: "ai",
    path: "/ai",
    title: "Academorix AI",
    seo: {
      title: "Academorix AI: assistants for sports academies",
      description:
        "AI in the Academorix console and apps that turns what your academy already records into briefs, summaries and suggestions a person checks. Editable drafts that name the record they used; people decide.",
    },
    sections: [
      {
        _type: "aiEngine",
        _key: "ai-engine",
        tone: "night",
        eyebrow: "Academorix AI",
        title: "AI built for the people who coach kids",
        titleMark: "coach kids",
        lede: "Academorix AI reads what your academy already records and turns it into briefs, summaries and suggestions. Every answer is an editable draft, labelled as AI-generated, and a person decides what happens next.",
        specBadge: "Academorix AI · Beta · On every plan",
        ctas: [
          { label: "Start free trial", href: START_TRIAL_HREF, variant: "primary" },
          { label: "See how it works", href: "#how-it-works", variant: "secondary" },
        ],
        engineAnchor: "how-it-works",
        engineEyebrow: "How it works",
        engineTitle: "Eight phases, from data in to data out",
        engineTitleMark: "data out",
        engineLede:
          "Follow one request through the engine: what it may read, what is removed before anything leaves Academorix, and the checks that run before a draft reaches a person.",
        indexLabel: "Engine phases",
        phaseLabel: "Phase",
        specsLabel: "Specification",
        dataInLabel: "Data in",
        dataOutLabel: "Data out",
        illustrationLabel:
          "Diagram of the Academorix AI engine: a stack of layers, from the records it reads at the top to the checked draft at the bottom. The layer for the current phase is highlighted.",
        phases: [
          {
            label: "Collect the records",
            title: "Start from records your academy already keeps",
            body: "The engine has no data of its own. Every answer starts from what coaches and staff have already entered in Academorix, and only from a short, fixed list of facts for each kind of request.",
            illustrationStep: 1,
            specs: [
              {
                code: "1.1",
                text: "Only data your academy already holds: sessions, attendance, assessments and, for billing questions, balances and invoices, plus what you type",
              },
              { code: "1.2", text: "A fixed list of facts for each kind of request" },
              { code: "1.3", text: "Safeguarding and medical records are never read" },
              {
                code: "1.4",
                text: "Only children whose family allowed AI are included; what you type is sent as you typed it",
              },
            ],
          },
          {
            label: "Know who's asking",
            title: "Run with the asker's own permissions",
            body: "The same question means different things to a coach, an owner, a guardian and an athlete. The engine reads as the person asking, so it can only use records they could already open.",
            illustrationStep: 2,
            specs: [
              { code: "2.1", text: "Who is asking: a coach, an owner, a guardian or an athlete" },
              { code: "2.2", text: "Only the academy, branches and teams they can see" },
              { code: "2.3", text: "The record on screen, named beside the answer" },
              { code: "2.4", text: "The sport's own attributes and scales" },
            ],
          },
          {
            label: "Remove contact details",
            title: "Strip contact details and ID numbers",
            body: "Before anything leaves Academorix, email addresses and long numbers (phone, card, ID, IBAN) are replaced with placeholders. Children appear by first name; their age, teams, attendance and assessment values are sent. Only a count of what was removed is kept.",
            illustrationStep: 3,
            specs: [
              { code: "3.1", text: "Email addresses removed" },
              { code: "3.2", text: "Phone, card and ID numbers removed" },
              { code: "3.3", text: "Bank account numbers (IBANs) removed" },
            ],
          },
          {
            label: "Draft the output",
            title: "Draft something useful",
            body: "What comes out is a draft: a brief before a session, a summary for a family or a suggestion for a coach, labelled as AI-generated and open for editing before anyone uses it.",
            illustrationStep: 4,
            specs: [
              { code: "4.1", text: "A brief, a summary or a suggestion, never a verdict" },
              { code: "4.2", text: "Written in English, Arabic or Russian" },
              { code: "4.3", text: "The record it is about named beside it" },
            ],
          },
          {
            label: "Check before it's shown",
            title: "Check it before anyone uses it",
            body: "Before a draft reaches a screen, it is checked for health or safeguarding terms that weren't in the request, for grading or ranking a child, and for the right language. A draft that fails is held back.",
            illustrationStep: 5,
            specs: [
              {
                code: "5.1",
                text: "Rating suggestions must name a real attribute of the sport and fit its scale",
              },
              {
                code: "5.2",
                text: "The engine never saves ratings: it pre-fills, and a coach decides",
              },
              { code: "5.3", text: "It never ranks or compares children" },
              { code: "5.4", text: "A person approves anything that is saved or sent" },
            ],
          },
          {
            label: "Your academy's controls",
            title: "Your academy decides when it runs",
            body: "Academorix AI stays off until an owner or admin turns it on, and they can set a monthly allowance. Limits per person and per academy keep usage predictable.",
            illustrationStep: 6,
            specs: [
              { code: "6.1", text: "Off until an owner or admin switches it on" },
              {
                code: "6.2",
                text: "Monthly AI credits by plan, and an optional lower cap per academy",
              },
              { code: "6.3", text: "Up to 20 requests a minute per person" },
            ],
          },
          {
            label: "Safety & privacy",
            title: "Safety and privacy, all the way through",
            body: "These hold in every phase and on every plan. An academy can switch AI off at any time, and everything else keeps working.",
            illustrationStep: 7,
            specs: [
              { code: "7.1", text: "Child data minimised: only what a request needs" },
              {
                code: "7.2",
                text: "Stored in the UAE. AI requests are processed outside the UAE by a listed sub-processor: Anthropic (the Claude API) in the United States, or Amazon Bedrock in the EU (Sweden) if Academorix switches to it",
              },
              { code: "7.3", text: "Not used to train AI models" },
              {
                code: "7.4",
                text: "Every use recorded in the audit log, with counts and never the text",
              },
            ],
          },
          {
            label: "FAQs",
            title: "Questions, answered",
            body: "What owners, coaches and families ask us most about Academorix AI.",
            illustrationStep: 8,
            specs: [],
            showFaqs: true,
          },
        ],
        faqs: [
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
            a: "Only what your academy already records in Academorix, and only a fixed list of facts for each kind of request: sessions, attendance, assessments and, for billing questions, session balances and invoices. Whatever you type is sent too. Message text is never sent. It never reads safeguarding or medical records.",
          },
          {
            q: "Who can see what it produces?",
            a: "Only the person who asked. The engine uses the same permissions as the rest of Academorix, so a coach's brief covers their own teams.",
          },
          {
            q: "Is our data used to train AI models?",
            a: "No. Your data is stored in the UAE. Requests are processed outside the UAE by Anthropic's Claude API in the United States, or by Amazon Bedrock in the EU (Sweden) if Academorix switches to it. Email addresses and ID numbers are removed before they are sent, a child's data is included only with their family's AI consent, and nothing is used to train AI models.",
          },
          {
            q: "Which languages does it write in?",
            a: "English, Arabic and Russian. Each person gets their drafts in the language they use Academorix in.",
          },
          {
            q: "Can my academy switch it off?",
            a: "Yes. An owner or admin can turn it off at any time, and every other part of Academorix keeps working as before.",
          },
          {
            q: "Which plans include it?",
            a: AI_PLAN_CREDITS_ANSWER,
          },
        ],
        outputsAnchor: "data-out",
        outputsEyebrow: "Data out",
        outputsTitle: "What comes out the other end",
        outputsTitleMark: "other end",
        outputsLede:
          "Six kinds of output, each an editable draft, labelled as AI-generated, that a person checks.",
        outputs: [
          {
            title: "Coach brief",
            body: "Before the day's sessions: what's on, where, which replies are still pending and one thing to plan for this week.",
            icon: "checklist",
            badge: "Coaches",
          },
          {
            title: "Player summary and session notes",
            body: "An at-a-glance summary of a player, and session notes drafted from the register for the coach to finish.",
            icon: "file",
            badge: "Coaches",
          },
          {
            title: "Assessment suggestions",
            body: "Updated ratings suggested from a coach's observation and checked against the sport's attributes. The coach applies them, or doesn't.",
            icon: "target",
            badge: "Coaches",
          },
          {
            title: "Athlete progress and drills",
            body: "For athletes aged 18 and over: an encouraging progress note, and three simple drills aimed at what they're working on.",
            icon: "chartLine",
            badge: "Athletes",
          },
          {
            title: "Family weekly summary",
            body: "One short summary per child: attendance so far and the week's sessions, in the family's language.",
            icon: "mail",
            badge: "Families",
          },
          {
            title: "Ask the assistant",
            body: "A question about the record on screen, answered from that record, or a pointer to where in the app to look.",
            icon: "sparkles",
            badge: "Everyone",
          },
        ],
        note: "Academorix AI is in beta. Every output is a draft labelled as AI-generated. Data is stored in the UAE; requests are processed by Anthropic's Claude API in the United States, or by Amazon Bedrock in the EU (Sweden) if Academorix switches to it.",
      },
    ],
  },
];

/**
 * Home-page teaser for the Academorix Engine. The lead places it on the home page; it is
 * deliberately not part of `/ai` and shares no copy or layout with its sections.
 */
export const AI_HOME_SECTION: AiTeaserSection = {
  _type: "aiTeaser",
  _key: "ai-teaser",
  eyebrow: "Academorix Intelligence",
  badge: "✦ Beta",
  status: "On every plan",
  title: "An assistant for everyone at the academy",
  titleMark: "everyone",
  summary: "Your records in, explainable suggestions out, and a person makes every call.",
  assistants: [
    {
      name: "Coaches",
      line: "A brief before every session",
      icon: "clock",
    },
    { name: "Owners", line: "Answers in plain language", icon: "chart" },
    { name: "Athletes", line: "One thing to work on next", icon: "target" },
    { name: "Families", line: "A weekly summary in their language", icon: "mail" },
  ],
  link: { label: "Explore Academorix AI", href: "/ai" },
};
