/**
 * `/ai` — "The Academorix Engine" (coming soon). One page: hero, the sticky scroll-driven
 * engine (eight phases, data in → data out), the "data out" cards and the waitlist.
 *
 * Nothing here is live: every surface is badged "Coming soon" and the copy says so.
 */
import type { AiTeaserSection, PageDoc } from "../schema";

const OUTPUT_OPTIONS = [
  { id: "coach-brief", label: "Coach brief" },
  { id: "academy-insights", label: "Academy insights" },
  { id: "athlete-progress", label: "Athlete progress" },
  { id: "parent-summary", label: "Family weekly summary" },
];

export const AI_PAGES: PageDoc[] = [
  {
    _type: "page",
    _id: "page-ai",
    slug: "ai",
    path: "/ai",
    title: "The Academorix Engine",
    seo: {
      title: "The Academorix Engine: AI for sports academies (coming soon)",
      description:
        "Coming soon: AI that turns what your academy already records into briefs, summaries and suggestions a coach checks. Sources shown, people decide.",
    },
    sections: [
      {
        _type: "aiEngine",
        _key: "ai-engine",
        tone: "night",
        eyebrow: "Academorix Engine",
        title: "AI built for the people who coach kids",
        titleMark: "coach kids",
        lede: "The Academorix Engine reads what your academy already records and turns it into briefs, summaries and suggestions a coach can check. It shows its sources, it never decides for you, and it isn't live yet.",
        specBadge: "Academorix Engine · Coming soon",
        ctas: [
          { label: "Join the waitlist", href: "#waitlist", variant: "primary" },
          { label: "See how it works", href: "#how-it-works", variant: "secondary" },
        ],
        engineAnchor: "how-it-works",
        engineEyebrow: "How it works",
        engineTitle: "Eight phases, from data in to data out",
        engineTitleMark: "data out",
        engineLede:
          "Follow one request through the engine: what it may read, how it weighs what it finds, and the checks that run before anything reaches a person.",
        indexLabel: "Engine phases",
        phaseLabel: "Phase",
        specsLabel: "Specification",
        dataInLabel: "Data in",
        dataOutLabel: "Data out",
        illustrationLabel:
          "Diagram of the Academorix Engine: a stack of layers, from the signals it reads at the top to the checked output at the bottom. The layer for the current phase is highlighted.",
        phases: [
          {
            label: "Collect the signals",
            title: "Start from records your academy already keeps",
            body: "The engine has no data of its own. Every answer starts from what coaches and staff have already entered in Academorix, and only from what the person asking may see.",
            illustrationStep: 1,
            specs: [
              {
                code: "1.1",
                text: "Only data your academy already holds: attendance, assessments, sessions, match events and Footbar",
              },
              { code: "1.2", text: "Consent checked for every athlete" },
              { code: "1.3", text: "Safeguarding and medical records are never read" },
              { code: "1.4", text: "Scoped to the asker's permissions" },
            ],
          },
          {
            label: "Understand the context",
            title: "Know who's asking, and about what",
            body: "The same question means different things to a coach, an owner, a guardian and an athlete. Before it reads a single record, the engine settles who is asking and what they are asking about.",
            illustrationStep: 2,
            specs: [
              { code: "2.1", text: "Who is asking: a coach, an owner, a guardian or an athlete" },
              { code: "2.2", text: "Which team the question is about" },
              { code: "2.3", text: "The season and the age group" },
              { code: "2.4", text: "The sport's own rules, positions and attributes" },
            ],
          },
          {
            label: "Weigh what matters",
            title: "Weigh the evidence like a good coach would",
            body: "Not every record counts the same. A few plain rules make sure one bad session or a noisy sensor never outweighs what a coach has seen with their own eyes.",
            illustrationStep: 3,
            specs: [
              { code: "3.1", text: "Recent records count more than old ones" },
              { code: "3.2", text: "A coach's judgement counts more than sensor data" },
              { code: "3.3", text: "Trends count more than single sessions" },
              { code: "3.4", text: "Gaps in the data are flagged, never guessed" },
            ],
          },
          {
            label: "Draft the output",
            title: "Draft something useful, sources attached",
            body: "What comes out is a draft: a brief before a session, a summary for a family or a suggestion for a coach. Every statement in it links back to the record it came from.",
            illustrationStep: 4,
            specs: [
              { code: "4.1", text: "A brief, a summary or a suggestion, never a verdict" },
              { code: "4.2", text: "Written in English or Arabic" },
              { code: "4.3", text: "Every claim linked to its source record" },
            ],
          },
          {
            label: "Check before it's shown",
            title: "Check it before anyone sees it",
            body: "Every draft passes a set of checks before it reaches a screen. A draft that fails is held back, not softened.",
            illustrationStep: 5,
            specs: [
              { code: "5.1", text: "Facts validated against the records they cite" },
              {
                code: "5.2",
                text: "The engine never writes ratings: it pre-fills, and a coach decides",
              },
              { code: "5.3", text: "Tone adjusted for children and their families" },
              { code: "5.4", text: "A person approves anything that is saved" },
            ],
          },
          {
            label: "Learn from your coaches",
            title: "Get better at your academy, and only yours",
            body: "When a coach edits or rejects a suggestion, the engine takes note. Those lessons shape future suggestions for the same academy and go nowhere else.",
            illustrationStep: 6,
            specs: [
              { code: "6.1", text: "Edits and rejections tune future suggestions" },
              { code: "6.2", text: "Tuning stays inside your academy" },
            ],
          },
          {
            label: "Safety & privacy",
            title: "Safety and privacy, all the way through",
            body: "These hold in every phase and on every plan. An academy can also switch the engine off entirely, and everything else keeps working.",
            illustrationStep: 7,
            specs: [
              { code: "7.1", text: "Child data minimised: only what a request needs" },
              {
                code: "7.2",
                text: "Hosted in the UAE; AI providers listed as sub-processors first",
              },
              { code: "7.3", text: "Never used to train third-party models" },
              { code: "7.4", text: "Every use recorded in the audit log" },
            ],
          },
          {
            label: "FAQs",
            title: "Questions, answered",
            body: "What owners, coaches and families ask us most about the engine.",
            illustrationStep: 8,
            specs: [],
            showFaqs: true,
          },
        ],
        faqs: [
          {
            q: "Is the Academorix Engine live?",
            a: "No. It's coming soon, and nothing on this page is live yet. Join the waitlist to hear first and to try early previews.",
          },
          {
            q: "Will it make decisions about my athletes?",
            a: "No. It never selects, rates or grades a child on its own. It pre-fills and suggests, shows its sources, and a coach or owner decides.",
          },
          {
            q: "What data does it read?",
            a: "Only what your academy already records in Academorix: attendance, assessments, sessions, match events and Footbar data, for athletes whose consent is on file. It never reads safeguarding or medical records.",
          },
          {
            q: "Who can see what it produces?",
            a: "Only people who could already see the records behind it. The engine uses the same permissions as the rest of Academorix, so a coach's brief covers their own teams.",
          },
          {
            q: "Is our data used to train AI models?",
            a: "Child data is never used to train third-party models. Lessons from your coaches' edits tune suggestions for your academy only.",
          },
          {
            q: "Does it work in Arabic?",
            a: "Yes. Every output can be written in English or Arabic, and families read their summary in the language they chose.",
          },
          {
            q: "Can my academy switch it off?",
            a: "Yes. An academy can turn the engine off entirely, and every other part of Academorix keeps working as before.",
          },
          {
            q: "How much will it cost?",
            a: "AI assistants will be included in the Pro, Business and Enterprise plans when they launch. Waitlist members hear first.",
          },
        ],
        outputsAnchor: "data-out",
        outputsEyebrow: "Data out",
        outputsTitle: "What comes out the other end",
        outputsTitleMark: "other end",
        outputsLede: "Four outputs, each a draft a person checks. All of them are coming soon.",
        outputs: [
          {
            title: "Coach brief",
            body: "Before each session: who's missing, who's improving and one thing to watch, with the records behind every line.",
            icon: "checklist",
            badge: "Coming soon",
          },
          {
            title: "Academy insights",
            body: "Attendance, retention and arrears trends across teams and branches, in plain words, for owners and directors.",
            icon: "chartLine",
            badge: "Coming soon",
          },
          {
            title: "Athlete progress",
            body: "Progress notes pre-filled against the athlete's own history, for the coach to confirm or change.",
            icon: "target",
            badge: "Coming soon",
          },
          {
            title: "Family weekly summary",
            body: "One short summary per child each week, in English or Arabic, approved by the coach before it's sent.",
            icon: "mail",
            badge: "Coming soon",
          },
        ],
        note: "Illustrative. Nothing on this page is live yet.",
      },
      {
        _type: "aiWaitlist",
        _key: "ai-waitlist",
        anchor: "waitlist",
        eyebrow: "Waitlist",
        title: "Help us build it",
        body: "Join the waitlist and tell us which output you'd use first. Early members get previews, and a say in what we build next.",
        points: [
          "Early previews before general release",
          "A short call with the team, if you'd like one",
          "No newsletters unless you ask",
        ],
        roles: [
          { id: "owner", label: "Owner or director" },
          { id: "coach", label: "Coach" },
          { id: "admin", label: "Admin or finance" },
          { id: "parent", label: "Guardian or family member" },
          { id: "other", label: "Something else" },
        ],
        assistants: OUTPUT_OPTIONS,
        consentLabel:
          "Academorix may email me about the Academorix Engine. I can leave the waitlist at any time.",
        submitLabel: "Join the waitlist",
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
  badge: "✦ Soon",
  status: "Coming soon",
  title: "An assistant for everyone at the academy",
  titleMark: "everyone",
  summary: "Your records in, explainable suggestions out, and a person makes every call.",
  assistants: [
    {
      name: "Coaches",
      line: "Plans and a pre-session heads-up",
      icon: "clock",
    },
    { name: "Owners", line: "Answers in plain language", icon: "chart" },
    { name: "Athletes", line: "One thing to work on next", icon: "target" },
    { name: "Families", line: "A weekly digest, EN or AR", icon: "mail" },
  ],
  link: { label: "Explore Academorix AI", href: "/ai" },
};
