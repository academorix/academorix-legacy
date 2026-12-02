/**
 * Documents of the "ai" area in the 2026-11 redesign (part of the local snapshot, the seed of
 * the Sanity dataset). A document here with the same type and slug as an earlier one replaces it.
 *
 * `/ai` (boards LandAIPageP1 to P3, canvas v43, with the journey of the AI journey session restored,
 * `src/components/land/sections/ai/journey-notes.md`): Academorix AI. The sport carousel hero, then
 * "Academorix AI at work" as one scroll over a pinned stage (the engine, Sidekick, agents, vision,
 * controls, safety), then what comes out for each group of people, for coaches, for the office,
 * credits on every plan, consent and data use, questions, the previous / next cards and the closing
 * band. The product bar (drawn by the shell; this page's topics are kept by hand in
 * `src/functions/marketing/product-bar.function.ts`) links to the journey's six chapter anchors (how-it-works, sidekick,
 * agents, vision, controls, safety), then for-coaches, for-the-office, credits, safety-and-privacy
 * (the consent section) and questions. Every AI feature launches on day 1
 * (owner, 2026-11-14), so a step carries no "Coming" chip.
 *
 * Every figure is built here from the price book in `@academorix/domain` (credits, video hours,
 * trial days), never typed; every price is a price token the content loader fills from the public
 * catalogue (`src/constants/marketing/prices/tokens.constant.ts`). Where data lives is `DATA_LOCATION`
 * (`@academorix/domain/company-facts`): stored in one country, some AI and video processing in the
 * EU or the US with consent; nothing sent is used to train models.
 */
import {
  ACADEMY_PLANS,
  ACADEMY_PLAN_IDS,
  SIDEKICK_PACKS,
  SIDEKICK_PACK_IDS,
  VIDEO_ANALYSES_PER_MONTH,
  VIDEO_MINUTES_PER_UNIT,
  isAddOnComing,
  type AcademyPlanId,
} from "../../../../../functions/marketing/plan-facts.function";
import { comingStatusOf } from "../../../../../functions/marketing/addon-coming.function";

import { price as priceToken } from "../../../prices/tokens.constant";
import { DEMO_HREF, START_TRIAL_HREF } from "../../../../../functions/marketing/site.function";
import type { AnyDoc, ProductShot } from "../../schema";
import { TRIAL_DAYS_TOKEN, planValue } from "../../../prices/plan-tokens.constant";
import { DATA_LOCATION } from "@academorix/domain/company-facts";

const DL_EN = DATA_LOCATION.en;

/* ------------------------------------------------------------------------- price book */

const n = (v: number) => v.toLocaleString("en-US");
/** A plan's AI credits a month (a plan-value token, filled from the catalogue). */
const credits = (p: AcademyPlanId) => planValue(`${p}.ai_credits`);
/** Footage hours a month: videos × the minutes one video covers (price book D5). */
const hours = (p: AcademyPlanId) => n((VIDEO_ANALYSES_PER_MONTH[p] * VIDEO_MINUTES_PER_UNIT) / 60);
/**
 * Video analysis is Coming while the price book says so (ACA-3144, CTO 2 Dec): the plans' footage
 * hours stay listed, with the Coming chip, and the Vision chapter carries it too.
 */
const VIDEO_COMING = isAddOnComing("video_analysis");
const planPrice = (p: AcademyPlanId) =>
  `${ACADEMY_PLANS[p].priceFrom ? "from " : ""}${priceToken(`plan.${p}.month`)}`;

/** "500 credits for <price>, 2,000 for <price>, 10,000 for <price>" (a token each). */
const PACKS = SIDEKICK_PACK_IDS.map((id, i) => {
  const pack = SIDEKICK_PACKS[id];
  const cost = priceToken(`pack.${id}`);
  const size = planValue(`pack.${pack.id}.units`);
  return i === 0 ? `${size} credits for ${cost}` : `${size} for ${cost}`;
}).join(", ");

const plan = (p: AcademyPlanId) => ACADEMY_PLANS[p].name;

/**
 * "Which plans include it?", written with the price book's figures (the Arabic and Russian
 * dictionaries import this key).
 */
export const AI_PLANS_ANSWER = `Every plan. ${plan("starter")} has ${credits("starter")} credits a month, ${plan("pro")} ${credits("pro")}, ${plan("business")} ${credits("business")} and ${plan("enterprise")} ${credits("enterprise")}. Unused credits don't roll over, and extra packs can be bought.`;

/* ---------------------------------------------------------------------------------- shots */

/**
 * The screens captured from the boards (`scripts/land-shot.mjs`, canvas v43): the Assistant answering
 * (a working frame beside "at the heart of the console") and the answer with its draft beside "what
 * comes out".
 */
const SHOTS = {
  draft: {
    frame: "browser",
    tray: true,
    flush: ["b"],
    src: "/shots/ai/answer-draft.webp",
    width: 1368,
    height: 1503,
    alt: "One answer: three athletes owe AED 1,125.00, a table of Lina, Maya and Layla with their fees and days late, a reminder draft that has not been sent, and the five sources it used",
    caption: "The words, the figures, the draft and the five records it used.",
  },
  heart: {
    frame: "browser",
    theme: "dark",
    tray: true,
    src: "/shots/ai/assistant-answer.webp",
    width: 1600,
    height: 1016,
    alt: 'The Assistant answering "Who in U12 Girls hasn\'t paid for November?": three of the 14 athletes owe AED 1,125.00 in total, one athlete is left out because her family has not allowed the Assistant, and a reminder draft waits for a yes',
    caption: "An answer with its figures and records, and a draft that waits for your yes.",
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
      title: "Academorix AI: assistant, agents and video for academies",
      description:
        "How Academorix AI works at a sports academy: what it reads, what it removes, what it prepares and what it never does. A person approves what is saved or sent.",
    },
    sections: [
      {
        _type: "aiJourneyHero",
        _key: "ai-hero",
        eyebrow: "Academorix AI",
        title: "From the final whistle to the morning brief",
        titleMark: "morning brief",
        body: "Academorix AI is the Assistant at the heart of the console: ask it about your academy, or tell it what to do. It proposes, you approve. Follow one training session to see what it reads, what it removes before anything leaves, what it has ready by morning and what it will never do.",
        chips: ["Beta", "On every plan", "Personal data hosted in Doha, Qatar"],
        ctas: [
          { label: "Book a demo", href: DEMO_HREF, variant: "primary" },
          { label: "Start free trial", href: START_TRIAL_HREF },
        ],
        aiName: "Academorix AI",
        carouselLabel: "Academorix AI in each sport",
        pauseLabel: "Pause the slides",
        playLabel: "Play the slides",
        slides: [
          {
            sport: "football",
            character: "char-zayd",
            focus: "50% 18%",
            subject: { x: 0.2, y: 0.04, w: 0.6, h: 0.92 },
            moment: "Tuesday, 18:40. The under-11s finish training.",
            aiTitle: "Session notes for the under-11s",
            aiBody: "14 of 16 attended. Zayd's first touch is much better; next, his weaker foot.",
            aiLabel: "AI draft · check before sending",
          },
          {
            sport: "swimming",
            character: "char-lina",
            focus: "50% 18%",
            subject: { x: 0.2, y: 0.04, w: 0.6, h: 0.92 },
            moment: "Thursday, 07:10. Lina's morning session at the pool.",
            aiTitle: "Lina's week, for her family",
            aiBody: "3 of 3 sessions this week. Next: Saturday at 09:00, pool 1.",
            aiLabel: "Weekly summary · written by Academorix AI",
          },
          {
            sport: "karate",
            character: "char-hana",
            focus: "50% 18%",
            subject: { x: 0.2, y: 0.04, w: 0.6, h: 0.92 },
            moment: "Monday, 17:30. Kata practice in the dojo.",
            aiTitle: "Assessment wording for Hana",
            aiBody:
              "Suggested from Coach Yusuf's notes, on the karate scale. He decides what is saved.",
            aiLabel: "AI suggestion · the coach decides",
          },
          {
            sport: "volleyball",
            character: "char-layla",
            focus: "50% 18%",
            subject: { x: 0.2, y: 0.04, w: 0.6, h: 0.92 },
            moment: "Wednesday, 08:00. Before the first lesson.",
            aiTitle: "Coach Maya's brief for today",
            aiBody: "4 lessons on court 2. Two replies still missing for Saturday.",
            aiLabel: "Ready at 08:00 · for coaches who ask for it",
          },
          {
            sport: "athletics",
            character: "char-idris",
            focus: "50% 18%",
            subject: { x: 0.2, y: 0.04, w: 0.6, h: 0.92 },
            moment: "Saturday, 09:00. Starts on the red track.",
            aiTitle: "Player summary for Idris",
            aiBody: "11 of 12 sessions this term. 100m assessed last week.",
            aiLabel: "AI draft · check before sending",
          },
          {
            sport: "gymnastics",
            character: "char-maya",
            focus: "50% 18%",
            subject: { x: 0.2, y: 0.04, w: 0.6, h: 0.92 },
            moment: "Tuesday, 16:00. Beam session in the main hall.",
            aiTitle: "Session notes for the beam group",
            aiBody: "Two new beam skills passed this week. Next: the same skills on the high beam.",
            aiLabel: "AI draft · check before sending",
          },
        ],
        follow: { label: "See it at work", href: "#how-it-works" },
      },
      {
        _type: "aiHeart",
        _key: "ai-heart",
        anchor: "assistant",
        eyebrow: "At the heart of the console",
        status: "beta",
        title: "Ask it, or tell it what to do",
        titleMark: "tell it what to do",
        lede: "The Assistant sits at the heart of the console. Ask it about your academy, or tell it what to do: it proposes, you approve.",
        shot: SHOTS.heart,
        points: [
          {
            title: "Ask about your own records",
            body: "Who owes what, who missed a session, what is due this week. Every answer lists the records it used.",
          },
          {
            title: "Tell it what to do",
            body: "It prepares reminders, messages and bookings, and waits for your yes before anything is saved or sent.",
          },
          {
            title: "It works as you",
            body: "It sees only what your role may see, and every change it makes is recorded.",
          },
        ],
        never: "Never: pay, delete, send without your yes or change permissions.",
      },
      {
        _type: "aiJourney",
        _key: "ai-journey",
        eyebrow: "How it works",
        title: "Academorix AI at work",
        titleMark: "at work",
        lede: "Scroll through one academy week with Academorix AI: what it reads, what it prepares, what it sees and what it never does.",
        railLabel: "Chapters",
        pauseLabel: "Pause the cases",
        playLabel: "Play the cases",
        stepLabel: "Step",
        chapterLabel: "Chapter",
        specsLabel: "In detail",
        statusWords: { beta: "Beta", coming: "Coming" },
        chapters: [
          {
            anchor: "how-it-works",
            number: "01",
            label: "The data engine",
            time: "Tuesday, 18:45",
            title: "One request, followed through the engine",
            titleMark: "the engine",
            lede: "Coach Omar asks Sidekick to draft tonight's session notes from the register. This is everything that happens to that one request before he reads a word.",
            steps: [
              {
                label: "Records in",
                title: "It starts from records your academy already keeps",
                body: "The engine has no data of its own. Each kind of request has a short, fixed list of facts it may read, and it reads them through the same services the apps use.",
                scene: "engine-in",
                specs: [
                  "Sessions, attendance and assessments; balances and invoices only for billing questions",
                  "Children by first name, with age, team, squad role and shirt number",
                  "Never read: safeguarding, medical, injury and incident records, or the text of any message",
                  "Never copied: contact details, exact dates of birth, register notes and documents",
                ],
              },
              {
                label: "Who is asking",
                title: "It reads with the asker's own permissions",
                body: "The same question means something different from a coach, an owner or a guardian. The engine reads as the person asking, so it only sees what they could already open.",
                scene: "engine-asker",
                specs: [
                  "Every read goes through the same permission checks as the apps",
                  "Three layers that can only narrow: the academy's limits, the person's role, their own choices",
                  "Athletes under 18 do not use Academorix AI themselves",
                  "Staff whose only roles are medical or safeguarding get no AI",
                ],
              },
              {
                label: "Removed before it leaves",
                title: "What is taken out before anything leaves Academorix",
                body: "Children whose family has not said yes to AI are left out. Email addresses and long numbers are replaced with placeholders in every part of the request, including what the engine looked up.",
                scene: "engine-removed",
                specs: [
                  "A child is included only with their family's AI consent, checked on every request; no answer counts as no",
                  "Email addresses, phone, card and ID numbers and IBANs become placeholders",
                  "Only a count of what was removed is kept, never the values",
                  "When a family withdraws consent, the stored drafts about their child are deleted",
                ],
              },
              {
                label: "One gate",
                title: "Every request passes one gate",
                body: "Before a model sees anything, the gate checks that AI is switched on, that the academy has credits left and that the limits hold. Then it sends each step to a model sized for it.",
                scene: "engine-gate",
                specs: [
                  "Three switches: the platform, the academy and each feature; off means no call at all",
                  "Up to 20 requests a minute per person and 600 an hour per academy",
                  "At most 6 steps and 60,000 tokens for one question",
                  "Short tasks, such as naming a conversation, use a smaller model; drafting uses the main one",
                ],
              },
              {
                label: "Checked",
                title: "Each draft is checked before anyone sees it",
                body: "A draft that brings up health or safeguarding words the question did not contain, suggests a rating outside the sport's scale or answers in the wrong language is written again once. If it fails again, it is held back.",
                scene: "engine-checks",
                specs: [
                  "Health and safeguarding words that were not in the question",
                  "Ratings must name a real attribute of the sport and fit its scale",
                  "The language the person uses Academorix in: English, Arabic or Russian",
                  "A draft that is held back keeps no text",
                ],
              },
              {
                label: "Draft out",
                title: "Out comes a draft, never a decision",
                body: "The session notes arrive as a draft marked as written by AI, next to the register they came from. Omar edits them, or doesn't. Nothing is saved or sent until he does.",
                scene: "engine-out",
                specs: [
                  "Marked as an AI draft to check, with the credits it used",
                  "It never rates, ranks or selects a child on its own",
                  "Drafts are kept for 90 days, then deleted",
                  "Each use is logged with ids and counts, never the text",
                ],
              },
            ],
          },
          {
            anchor: "sidekick",
            number: "02",
            label: "Sidekick",
            time: "Wednesday, 08:00",
            title: "By morning, Sidekick has done the reading",
            titleMark: "done the reading",
            lede: "Sidekick is the assistant in the console and the apps. It does not wait for a question: it sums up, points at what needs a person and has the next step ready.",
            steps: [
              {
                label: "The brief",
                title: "A brief before the day starts",
                body: "Omar's brief lists today's sessions and where they are, the replies still missing and one thing to plan for the week. He can ask for it any time, or have it ready every morning.",
                scene: "assistant-brief",
                specs: [
                  "Today's sessions and places, and the replies still missing",
                  "One thing to plan for the week",
                  "Ready at 08:00 UAE time for coaches who ask for it",
                  "The notification only says the brief is ready; it never names a child",
                ],
              },
              {
                label: "What needs you",
                title: "It points at what needs a person",
                body: "For a coach: players who missed their last sessions and goals due a check-in. For a family: invoices due and sessions waiting for an answer.",
                scene: "assistant-attention",
                specs: [
                  "Only for the coach's own teams, or the family's own children",
                  "Counts and first names; notes and goal titles people wrote are never sent to the model",
                  "Only children whose family allowed AI",
                ],
              },
              {
                label: "Ready to approve",
                title: "The next step is prepared, one press away",
                body: "A note to the families of two players who missed sessions is drafted and waiting. Omar reads it, changes a word and sends it. Actions such as booking a session arrive as a card he approves.",
                scene: "assistant-prepared",
                specs: [
                  "Actions arrive on a card Academorix builds; the model can never press it",
                  "One press approves; the approval works once and expires after 15 minutes",
                  "A note goes out from the coach, with the academy's usual copy to guardians",
                  "A draft stays marked as AI until a person edits or approves it",
                ],
              },
              {
                label: "Answers",
                title: "Answers you can check",
                body: "Ask about a team, a player or a session, and point at it with @. Answers come back as blocks whose figures are read from your records, and when a question is unclear, Sidekick asks with a few choices.",
                scene: "assistant-blocks",
                specs: [
                  "Figures in an answer come from your records, never from the model's own words",
                  "When a question is unclear, Sidekick offers two to six choices",
                  "Type @ to say which team, player or session you mean",
                  "Saved conversations are kept for 90 days",
                ],
              },
            ],
          },
          {
            anchor: "agents",
            number: "03",
            label: "Agents",
            time: "Overnight",
            title: "Agents that stop where a decision starts",
            titleMark: "a decision",
            lede: "Some work runs by itself: a few steps in a row, or on a schedule. It always runs as a person, with that person's access, and it waits for them before anything changes.",
            steps: [
              {
                label: "Steps",
                title: "It works in steps you can see",
                body: "Asked to remind the families about Saturday, Sidekick reads the fixture, the replies and the team list, one step at a time. Each step shows as it runs, and Omar can stop it.",
                scene: "agents-steps",
                specs: [
                  "A closed list of tools: schedules, sessions, teams, children, the family week, billing and bookings",
                  "Each tool reads as the person asking",
                  "At most 6 steps for one question, and a Stop button throughout",
                  "Records reach the model as short handles, never as their ids",
                ],
              },
              {
                label: "On a schedule",
                title: "Some of it runs before you wake up",
                body: "The coach brief is prepared at 08:00 UAE time, and the family summary every Sunday at 19:00, for the people who asked for them. Term reports are drafted for each coach to review.",
                scene: "agents-schedule",
                specs: [
                  "Each person opts in, in their own settings",
                  "Runs with that person's access, read only",
                  "A family summary covers only children with AI consent",
                  "Term report drafts go to the coach; nothing reaches a family until the coach shares it",
                ],
              },
              {
                label: "Approve and record",
                title: "Nothing changes without a press, and every step is recorded",
                body: "Booking, sending or changing anything waits for a person. Some things AI never does at all. Every tool it runs is recorded, and families can see when AI read their child's records.",
                scene: "agents-decision",
                specs: [
                  "Each person chooses: AI may only read, or must ask first (the default)",
                  "Never: pay, delete, send on your behalf or change permissions",
                  "Every tool run is in the audit log, with ids and never the content",
                  "Guardians see each time AI read their child's records: who asked, when and for what",
                ],
              },
            ],
          },
          {
            anchor: "vision",
            number: "04",
            label: "Vision",
            ...comingStatusOf("video_analysis"),
            time: "Saturday, 10:30",
            title: "Saturday's match, read from the video",
            titleMark: "the video",
            lede: "The match is filmed from the side of the pitch and uploaded. The vision system follows the players and the ball, never faces, and turns the game into numbers a coach checks.",
            steps: [
              {
                label: "Detect",
                title: "It follows players and the ball, never faces",
                body: "Each player and the ball is found and followed through the match. Who is who comes from shirt numbers and the coach's confirmation, and only players whose family allowed video are named.",
                scene: "vision-detect",
                specs: [
                  "No faces, no face recognition, no stored frames or crops",
                  "Players named only with their family's video consent; opponents stay anonymous",
                  "Video is analysed on our own servers, and no frame is sent to a language model",
                  "The raw video is deleted after 30 days",
                ],
              },
              {
                label: "Measure",
                title: "From tracks to numbers a coach approves",
                body: "Distance, high-speed running, top speed, sprints, passes and shots, each with how sure the system is. The coach reviews them first; a family sees only their own child's approved numbers.",
                scene: "vision-metrics",
                specs: [
                  "Every number carries a confidence",
                  "A family sees a number only when the coach approved it and its confidence is 0.7 or higher",
                  "Minutes on the pitch and a heat map for each player, for the coach",
                  "Positions and numbers only, never a picture of a player",
                ],
              },
              {
                label: "Highlights",
                title: "Highlight clips with everyone else blurred",
                body: "A reel for one player keeps only that player in view. Everyone else is blurred, and a clip that would show anyone else is not made at all.",
                scene: "vision-highlights",
                specs: [
                  "Only coach-confirmed players with video consent stay visible",
                  "No sound",
                  "A coach approves each reel before the family sees it",
                  "Withdrawing consent deletes the reels",
                ],
              },
              {
                label: "Suggest",
                title: "Measured data becomes a suggestion, not a rating",
                body: "After three matches, the measured top speed suggests a change on the player card. With a Footbar sensor, training data does the same. The coach approves, and nothing reaches the card until the coach saves it.",
                scene: "vision-suggest",
                specs: [
                  "A fixed rule turns measurements into suggestions; no language model decides",
                  "Footbar data for football, with a guardian's consent",
                  "Approving fills in the coach's assessment; saving it updates the card",
                  "Families see the saved card, never a suggestion",
                ],
              },
            ],
          },
          {
            anchor: "controls",
            number: "05",
            label: "Your controls",
            time: "Any time",
            title: "Your academy sets the limits",
            titleMark: "the limits",
            lede: "An owner or admin decides how much AI the academy uses, which parts are on and who can use what. Families can see every time AI read their child's records.",
            steps: [
              {
                label: "Credits",
                title: "Credits on every plan, and a cap you choose",
                body: "Every plan includes Sidekick credits each month: {credits.starter} on Starter, {credits.pro} on Pro, {credits.business} on Business and {credits.enterprise} on Enterprise. Match video has its own allowance, in hours.",
                scene: "controls-credits",
                specs: [
                  "{credits.trial} credits during the free trial",
                  VIDEO_COMING
                    ? "Coming: match video, with {video.starter}, {video.pro}, {video.business} or {video.enterprise} hours of footage a month, by plan"
                    : "Match video: {video.starter}, {video.pro}, {video.business} or {video.enterprise} hours of footage a month, by plan",
                  "Alerts at 80% and 100%, in the app and by email",
                  "A monthly cap for the academy, and one for each member",
                  "Unused credits do not roll over",
                ],
              },
              {
                label: "Switches",
                title: "On and off, part by part",
                body: "One switch turns Academorix AI off for the whole academy. Smaller switches turn off one part, such as scheduled briefs or billing answers for families. Everything else keeps working.",
                scene: "controls-switches",
                specs: [
                  "An owner or admin reads a short notice before switching AI on",
                  "Separate switches for chat, billing answers, Coach Studio, scheduled briefs, on-screen help and guides",
                  "Switching AI off stops every call at once",
                ],
              },
              {
                label: "People",
                title: "Who can use what, and who looked",
                body: "Each person chooses how much Sidekick may do for them. Guardians get a line in their access log every time AI read their child's records: who asked, when and for what.",
                scene: "controls-people",
                specs: [
                  "Read only, or ask first (the default)",
                  "The academy can narrow what members choose, never widen it",
                  "The access log names what was read: attendance, profile, goals, schedule, billing, progress or a term report",
                ],
              },
            ],
          },
          {
            anchor: "safety",
            number: "06",
            label: "Safety and privacy",
            time: "Always",
            title: "Safety and privacy, plainly",
            titleMark: "plainly",
            lede: "These hold on every plan, for every academy, in every step above.",
            steps: [
              {
                label: "Where data lives",
                title: "Hosted in Doha, Qatar, with one exception for AI processing",
                body: `${DL_EN.long} ${DL_EN.processing} AI requests go to Anthropic's Claude API in the United States, and nothing is used to train AI models.`,
                scene: "safety-where",
                specs: [
                  "Personal data hosted in Doha, Qatar",
                  "AI requests processed by Anthropic in the United States, the one exception",
                  "Not used to train AI models",
                  "Match video analysed on our own servers",
                ],
              },
              {
                label: "Never",
                title: "What Academorix AI never does",
                body: "It never reads safeguarding or medical records or the text of messages. It never decides anything about a child. It never looks at faces. It never acts without a press.",
                scene: "safety-never",
                specs: [
                  "No safeguarding, medical, injury or incident records",
                  "It never rates, ranks or selects a child on its own",
                  "No AI for athletes under 18 using it themselves",
                  "No change, booking or message without a person's approval",
                ],
              },
              {
                label: "What is kept",
                title: "What is kept, and for how long",
                body: "AI drafts and saved conversations are deleted after 90 days. Raw match video goes after 30 days. Usage counts are kept for 13 months, then without the person's name.",
                scene: "safety-kept",
                specs: [
                  "The audit log records ids and counts, never what was written",
                  "Everything is erased with the member or the academy",
                ],
              },
            ],
          },
        ],
        stage: [
          // the engine
          { key: "req", text: "Session notes · Under-11s" },
          { key: "lane-sessions", text: "Sessions" },
          { key: "lane-attendance", text: "Attendance" },
          { key: "lane-assessments", text: "Assessments" },
          { key: "lane-billing", text: "Balances and invoices" },
          { key: "lane-typed", text: "What Omar typed" },
          { key: "lane-safeguarding", text: "Safeguarding" },
          { key: "lane-medical", text: "Medical" },
          { key: "never-read", text: "Never read" },
          { key: "intake", text: "Engine" },
          { key: "asker", text: "Coach Omar · Under-11s" },
          { key: "outside", text: "Other teams: not his to read" },
          { key: "tray", text: "Left out" },
          { key: "tray-sub", text: "No AI consent · 2 children" },
          { key: "sw-platform", text: "Platform on" },
          { key: "sw-academy", text: "Academy on" },
          { key: "sw-feature", text: "Session notes on" },
          { key: "model-small", text: "Smaller model · short tasks" },
          { key: "model-main", text: "Main model · drafting" },
          { key: "limits", text: "Credits and limits checked" },
          { key: "check-health", text: "Health words" },
          { key: "check-ratings", text: "Ratings" },
          { key: "check-language", text: "Language" },
          { key: "held", text: "Written again once" },
          { key: "card-title", text: "Session notes" },
          { key: "card-meta", text: "Under-11s · Tuesday" },
          { key: "card-l1", text: "14 of 16 players attended." },
          { key: "card-l2", text: "Passing under pressure improved in the second drill." },
          { key: "card-l3", text: "Zayd: a much better first touch. Next: his weaker foot." },
          { key: "card-label", text: "AI draft · check before sending · 3 credits" },
          { key: "card-edit", text: "Edit" },
          { key: "card-use", text: "Use the notes" },
          // Sidekick
          { key: "sk-name", text: "Sidekick" },
          { key: "sk-hello", text: "Good morning, Omar" },
          { key: "sk-today", text: "Today" },
          { key: "sk-s1", text: "17:00 · Under-11s · Pitch 2" },
          { key: "sk-s2", text: "18:30 · Under-9s · Pitch 1" },
          { key: "sk-s3", text: "3 replies still missing for Saturday" },
          { key: "sk-s4", text: "Plan this week: first touch under pressure" },
          { key: "sk-needs", text: "Needs you" },
          { key: "sk-n1", text: "2 players missed their last two sessions" },
          { key: "sk-n2", text: "4 goals due a check-in this week" },
          { key: "sk-p-title", text: "Note to 2 families about missed sessions" },
          { key: "sk-p-label", text: "AI draft · check before sending" },
          { key: "sk-p-edit", text: "Edit" },
          { key: "sk-p-send", text: "Send" },
          { key: "sk-sent", text: "Sent" },
          { key: "sk-q", text: "How did attendance go this month?" },
          { key: "sk-mention", text: "@Under-11s" },
          { key: "sk-kpi", text: "86%" },
          { key: "sk-kpi-label", text: "attendance across 12 sessions" },
          { key: "sk-pick", text: "Compare with:" },
          { key: "sk-c1", text: "Last month" },
          { key: "sk-c2", text: "Same month last year" },
          { key: "sk-ask", text: "Ask Sidekick" },
          // agents
          { key: "ag-title", text: "Reminder for Saturday's match" },
          { key: "ag-r1", text: "Read Saturday's fixture" },
          { key: "ag-r2", text: "Read the replies so far" },
          { key: "ag-r3", text: "Read the team list" },
          { key: "ag-r4", text: "Drafting the reminder" },
          { key: "ag-r5", text: "Ask Omar to approve" },
          { key: "ag-stop", text: "Stop" },
          { key: "ag-tz", text: "UAE time" },
          { key: "ag-brief", text: "Coach brief, every day" },
          { key: "ag-family", text: "Family summary, Sundays" },
          { key: "ag-push", text: "Your brief is ready" },
          { key: "ag-wait", text: "Waiting for you" },
          { key: "ag-ask", text: "Send the reminder to 14 families?" },
          { key: "ag-not", text: "Not now" },
          { key: "ag-approve", text: "Approve" },
          { key: "ag-sent", text: "Approved" },
          { key: "ag-never", text: "Never, whatever the settings" },
          { key: "ag-n1", text: "Pay" },
          { key: "ag-n2", text: "Delete" },
          { key: "ag-n3", text: "Send on your behalf" },
          { key: "ag-n4", text: "Change permissions" },
          { key: "ag-log1", text: "08:02 Sidekick read the fixture and the replies (ids only)" },
          {
            key: "ag-log2",
            text: "Family access log: Academorix AI read attendance for Coach Omar",
          },
          // vision
          { key: "vis-b1", text: "Bibs 7" },
          { key: "vis-b2", text: "Navy 4" },
          { key: "vis-b3", text: "Bibs 3" },
          { key: "vis-b4", text: "Bibs 9" },
          { key: "vis-b5", text: "Navy 11" },
          { key: "vis-ball", text: "Ball" },
          { key: "vis-noface", text: "No faces · no face recognition" },
          { key: "vis-timeline", text: "The match, event by event" },
          { key: "vis-m1", text: "Distance 1.8 km" },
          { key: "vis-m2", text: "Top speed 19.6 km/h" },
          { key: "vis-m3", text: "Sprints 7" },
          { key: "vis-waiting", text: "Waiting for the coach" },
          { key: "vis-kept", text: "Kept: video consent" },
          { key: "vis-blurred", text: "Everyone else blurred" },
          { key: "vis-clips", text: "4 clips · no sound" },
          { key: "vis-approve", text: "The coach approves the reel" },
          { key: "vis-speed", text: "Top speed, last three matches" },
          { key: "vis-s1", text: "Match 1 · 18.9 km/h" },
          { key: "vis-s2", text: "Match 2 · 19.4 km/h" },
          { key: "vis-s3", text: "Match 3 · 19.6 km/h" },
          { key: "vis-sug-title", text: "Suggested for Zayd's player card" },
          { key: "vis-pace", text: "Pace" },
          { key: "vis-src", text: "From match video and Footbar" },
          { key: "vis-sug-wait", text: "Waiting for Coach Omar" },
          { key: "vis-sug-approve", text: "Approve" },
          { key: "vis-sug-done", text: "Added to the assessment" },
          // controls
          { key: "ct-title", text: "Sidekick credits a month" },
          { key: "ct-p1", text: "Starter · {credits.starter}" },
          { key: "ct-p2", text: "Pro · {credits.pro}" },
          { key: "ct-p3", text: "Business · {credits.business}" },
          { key: "ct-p4", text: "Enterprise · {credits.enterprise}" },
          { key: "ct-meter", text: "This month on Pro: 612 used" },
          { key: "ct-alert", text: "Alert at 80%" },
          { key: "ct-s0", text: "Academorix AI" },
          { key: "ct-s1", text: "Chat" },
          { key: "ct-s2", text: "Billing answers for families" },
          { key: "ct-s3", text: "Coach Studio" },
          { key: "ct-s4", text: "Scheduled briefs" },
          { key: "ct-s5", text: "On-screen help" },
          { key: "ct-s6", text: "Guides" },
          { key: "ct-on", text: "On" },
          { key: "ct-off", text: "Off" },
          { key: "ct-may", text: "What Sidekick may do for me" },
          { key: "ct-ro", text: "Read only" },
          { key: "ct-af", text: "Ask first" },
          { key: "ct-log", text: "Access log · Zayd" },
          { key: "ct-l1", text: "Today 08:02 · AI read attendance · for Coach Omar" },
          { key: "ct-l2", text: "Tuesday 18:45 · AI read attendance · for Coach Omar" },
          { key: "ct-l3", text: "Monday 16:10 · AI read goals · for Coach Omar" },
          { key: "ct-l4", text: "Sunday 19:00 · AI read the schedule · weekly summary" },
          { key: "ct-l5", text: "Last week · AI read progress · term report" },
          // safety
          { key: "sf-store", text: "Hosted in Doha, Qatar" },
          { key: "sf-away", text: "AI processing" },
          { key: "sf-exception", text: "EU or US: the one exception" },
          { key: "sf-training", text: "Not used to train models" },
          { key: "sf-out", text: "Request" },
          { key: "sf-back", text: "Draft" },
          { key: "sf-n1", text: "Safeguarding records" },
          { key: "sf-n2", text: "Medical records" },
          { key: "sf-n3", text: "Injury and incident reports" },
          { key: "sf-n4", text: "Message text" },
          { key: "sf-n5", text: "Faces in video" },
          { key: "sf-never", text: "Never" },
          { key: "sf-k1", text: "AI drafts · 90 days" },
          { key: "sf-k2", text: "Saved conversations · 90 days" },
          { key: "sf-k3", text: "Raw match video · 30 days" },
          { key: "sf-k4", text: "Usage counts · 13 months, then without names" },
        ],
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
        lede: `Every plan includes AI credits each month. A typical answer uses 2 or 3 credits, and the ${TRIAL_DAYS_TOKEN}-day trial includes credits too.`,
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
            status: VIDEO_COMING ? "coming" : "beta",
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
            flag: "qa",
            name: "Doha, Qatar (Google Cloud)",
            body: "Your records, the answers and the drafts are hosted here",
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
        ],
        whereNote: `${DL_EN.long} ${DL_EN.processing} Nothing sent is used to train AI models, and every use is in the audit log with counts, never the text.`,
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
            a: "Yes. Every AI feature on this page is part of every plan from day one. An owner or admin reads a short notice and switches it on for the academy, and can switch it off at any time.",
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
            a: "No. Your data is hosted on Google Cloud in Doha, Qatar. If your academy turns on AI features, the questions and the records needed to answer them are processed by Anthropic's Claude API in the United States. Contact details and ID numbers are removed first.",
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
        secondary: { label: `Start ${TRIAL_DAYS_TOKEN}-day free trial`, href: START_TRIAL_HREF },
        fine: "The trial needs no card. Prices exclude VAT; VAT is added where the law requires it.",
      },
    ],
  },
];
