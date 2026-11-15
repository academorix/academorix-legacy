/**
 * Documents of the "coach-studio" area in the 2026-11 redesign (part of the local snapshot, the seed of
 * the Sanity dataset). A document here with the same type and slug as an earlier one replaces it.
 *
 * The Coach Studio page, `/product/coach-studio` (`page` document `product-coach-studio`, served by
 * `/product/[slug]`). Boards: LandCoachStudioLayersP1–P3 (desktop) and LandCoachStudioLayersPhoneP1–P3
 * (phone): the board pulled apart into its seven layers, settling into the flat editor as the page
 * scrolls, then one section per layer with that layer lifted. The flat editor and the tablet in
 * Present mode are pictures in `public/shots/coach-studio/`; the layers are drawn by the page.
 *
 * Numbers are never typed where code has them: the pitch and court sizes come from Coach Studio's
 * surface geometry, the first plan's name and the trial length from the price book.
 */
import { ACADEMY_PLANS, SELF_SERVE_PLANS, TRIAL_DAYS, pitchSize } from "@academorix/domain";

import { DEMO_HREF, START_TRIAL_HREF } from "../../../site";
import type { AnyDoc, Cta, PageDoc, ProductShot, StudioLayer } from "../../schema";

/* ------------------------------------------------------------------------------------- shared */

const DEMO: Cta = { label: "Book a demo", href: DEMO_HREF, variant: "primary" };
const TRIAL: Cta = { label: `Start ${TRIAL_DAYS}-day free trial`, href: START_TRIAL_HREF };
/** The plan Coach Studio starts on (every plan has it). */
const FIRST_PLAN = ACADEMY_PLANS[SELF_SERVE_PLANS[0]!].name;

/** "73 × 46 m": a surface's size from Coach Studio's geometry. */
function size(surface: string): string {
  const s = pitchSize(surface);
  return `${s.length} × ${s.width} m`;
}
const PITCH = size("football-9");
const COURT = size("volleyball");

/** The flat editor the layers settle into: the console's Coach Studio with the board left empty. */
const EDITOR: ProductShot = {
  frame: "window",
  src: "/shots/coach-studio/editor.webp",
  width: 1600,
  height: 1000,
  theme: "dark",
  alt: "Coach Studio in the console: the drill Press in pairs on a 9-a-side pitch, with the session strip, the inspector and the Layers panel",
};

/** Present mode on the pitch tablet (board LandCoachStudioLayersP3). */
const PRESENT: ProductShot = {
  frame: "tablet",
  src: "/shots/coach-studio/present.webp",
  width: 1600,
  height: 1116,
  theme: "dark",
  alt: "Coach Studio in Present mode on a tablet at the touchline: the pitch full screen, step 2 of 3, layer chips with comments and AI drafts hidden",
  caption:
    "Comments and drafts stay off the tablet; the coach steps through the drill with the group.",
};

/** The board's seven layers, bottom to top, as the editor's Layers panel names them. */
const LAYERS: StudioLayer[] = [
  { key: "surface", title: "Pitch surface", note: `9-a-side, ${PITCH} · locked` },
  {
    key: "zones",
    title: "Zones",
    note: "Press zone 30 × 30 m, to scale",
    pills: ["30.0 × 30.0 m"],
  },
  {
    key: "players",
    title: "Players",
    note: "Press in pairs, 4 v 4, by shirt number",
    pills: ["No. 4 · inside pass"],
  },
  { key: "runs", title: "Runs and arrows", note: "Passes and runs in 3 steps" },
  {
    key: "setPieces",
    title: "Set pieces",
    note: "Corner left · 3 numbered runs",
    pills: ["Corner left · 3 runs"],
  },
  {
    key: "comments",
    title: "Comments",
    note: "Staff only · pinned where you mean",
    pills: ["Sara: zone 25 m?", "Omar: 4 stays goal side"],
  },
  {
    key: "ai",
    title: "AI drafts",
    note: "Kept apart until a coach keeps it",
    pills: ["Assistant draft · 13 of 19"],
  },
];

/* -------------------------------------------------------------------------------------- page */

const COACH_STUDIO: PageDoc = {
  _type: "page",
  _id: "page.product-coach-studio",
  slug: "product-coach-studio",
  path: "/product/coach-studio",
  title: "Coach Studio",
  seo: {
    title: "Coach Studio",
    description:
      "One board, built in layers: the pitch, zones, players and their runs, set pieces, comments and the Assistant's drafts each on their own layer. On every Academorix plan.",
  },
  sections: [
    {
      _type: "studioLayersHero",
      _key: "hero",
      anchor: "layers",
      eyebrow: "Coach Studio · on every plan",
      title: "One board, built in layers",
      titleMark: "in layers",
      lede: "The pitch, the zones, the players and their runs, set pieces, comments and the Assistant's drafts each live on their own layer. Lock the pitch, hide the notes, share what players need, and keep a draft apart until you keep it.",
      ledeShort:
        "Pitch, zones, players, runs, set pieces, comments and AI drafts, each on its own layer.",
      ctas: [DEMO, { label: "Try the board", href: START_TRIAL_HREF }],
      steps: ["Lift the layers", "Let them settle", "Coach on one board"],
      stepsLabel: "Scroll states",
      layers: LAYERS,
      words: { lifted: "Lifted", hidden: "Hidden", shown: "Shown" },
      stackLabel:
        "Coach Studio's board pulled apart into its seven layers, bottom to top: pitch surface, zones, players, runs and arrows, set pieces, comments and AI drafts, each labelled",
      legendLabel: "The layers, top to bottom",
      note: {
        label: "Scroll to settle",
        body: "As you scroll, the layers settle into the board you work on. Every one is a real layer in the editor's Layers panel.",
      },
      editor: EDITOR,
      flatChips: [
        { label: "Pitch", state: "on" },
        { label: "Zones", state: "on" },
        { label: "Players", state: "on" },
        { label: "Runs", state: "on" },
        { label: "Set pieces" },
        { label: "Comments", state: "off" },
        { label: "AI drafts", state: "off" },
      ],
      flatChipsLabel: "Layers on the board",
    },
    {
      _type: "studioScrollStates",
      _key: "states",
      anchor: "scroll-states",
      eyebrow: "Scroll states",
      title: "From layers to the board you use",
      lede: "The hero is tied to the scroll. It opens fully apart, settles halfway, and lands as the editor itself, so the last frame is the real product, not a picture of it.",
      rail: ["0% scrolled", "50%", "100%"],
      states: [
        {
          title: "Fully apart",
          body: "Seven planes, evenly spaced, each with its leader line and name. The page opens here.",
          label: "State 1: the seven layers fully apart",
        },
        {
          title: "Halfway",
          body: "The tilt eases and the gaps close. The editor's frame starts to show around the board.",
          label: "State 2: the layers halfway, settling towards the flat board",
        },
        {
          title: "The flat editor",
          body: "The layers are one board again: Thursday's pressing drill in Coach Studio, with the plan strip and the Layers panel.",
          label: "State 3: the layers collapsed into the flat Coach Studio editor in a browser",
        },
      ],
      editor: EDITOR,
    },
    {
      _type: "studioRules",
      _key: "rules",
      anchor: "rules",
      tone: "muted",
      eyebrow: "Layers",
      title: "Each layer keeps its own rules",
      items: [
        { text: "Lock the pitch so nothing moves by accident", phone: true },
        { text: "Draw zones in real metres", phone: true },
        { text: "Place players by shirt number" },
        { text: "Step passes and runs in order" },
        { text: "Number the runs of a set piece" },
        { text: "Pin comments that only staff see", phone: true },
        { text: "Keep AI drafts apart until you keep them", phone: true },
        { text: "Share only the layers players need", phone: true },
        { text: "Present on the touchline from a tablet" },
        { text: "Undo any change, a draft included" },
      ],
    },
    {
      _type: "studioLayerRow",
      _key: "zones",
      anchor: "zones",
      eyebrow: "Zones",
      title: "Zones drawn to scale",
      lede: "Thirds, channels and a press zone in real metres, with a readout as you drag. Pick the sport and the surface changes with it.",
      layer: "zones",
      stackLabel:
        "The stack with the zones layer lifted and outlined in lime: the 30 by 30 metre press zone with cones on its corners",
      blocks: [
        {
          _key: "zone",
          kind: "card",
          only: "desktop",
          icon: "zone",
          title: "Zone · Press in pairs",
          meta: "Layer 02",
          fields: [
            { label: "Width", value: "30.0 m" },
            { label: "Length", value: "30.0 m" },
          ],
          chipIcon: "check",
          chips: [
            { label: "Cones on the corners", state: "on" },
            { label: "Thirds" },
            { label: "Channels" },
          ],
        },
        {
          _key: "surfaces",
          kind: "chips",
          title: "The surface follows the sport",
          chipIcon: "check",
          chips: [
            { label: `Pitch · ${PITCH}`, state: "on" },
            { label: `Court · ${COURT}` },
            { label: "Pool · 25 m, 6 lanes" },
            { label: "Mat · 8 × 8 m" },
          ],
        },
      ],
    },
    {
      _type: "studioLayerRow",
      _key: "runs",
      anchor: "runs",
      tone: "muted",
      eyebrow: "Players and runs",
      title: "Players move in steps",
      lede: "Place players by shirt number, then draw the passes and runs for each step. Press play and the board runs them in order, with the starting spots shown faint.",
      layer: "runs",
      flip: true,
      stackLabel:
        "The stack with the runs and arrows layer lifted: three numbered steps of passes and runs over faint starting positions",
      blocks: [
        {
          _key: "steps",
          kind: "card",
          icon: "steps",
          title: "Press in pairs · 3 steps",
          meta: "12 s",
          steps: ["1 · 0 s", "2 · 4 s", "3 · 8 s"],
          step: 1,
          runs: [
            "They play the ball back",
            "Press in pairs: {2} and {4} close, {4} covers inside",
            "Win it, play forward",
          ],
        },
      ],
    },
    {
      _type: "studioLayerRow",
      _key: "set-pieces",
      anchor: "set-pieces",
      eyebrow: "Set pieces",
      title: "Set pieces, run by number",
      lede: "Draw a corner or a restart once, number each run and step through it with the team before Saturday.",
      layer: "setPieces",
      stackLabel:
        "The stack with the set pieces layer lifted: a corner from the right with three numbered runs into the box",
      blocks: [
        {
          _key: "kinds",
          kind: "chips",
          chipIcon: "check",
          chips: [
            { label: "Corner", state: "on" },
            { label: "Free kick" },
            { label: "Throw-in" },
            { label: "Kick-off" },
          ],
        },
        {
          _key: "routine",
          kind: "card",
          only: "desktop",
          title: "Corner left · Saturday's routine",
          runs: [
            "{6} runs to the near post",
            "{9} attacks the space in front of the keeper",
            "{4} holds the edge of the box",
          ],
        },
      ],
      note: "Other sports bring their own restarts: an inbound play in basketball, a serve receive in volleyball.",
    },
    {
      _type: "studioLayerRow",
      _key: "comments",
      anchor: "comments",
      tone: "muted",
      eyebrow: "Comments and sharing",
      title: "Notes for staff, roles for players",
      lede: "Pin a comment to a zone, a player or a cone and mention a colleague. Share the board and each player gets the layers they need.",
      layer: "comments",
      flip: true,
      stackLabel:
        "The stack with the comments layer lifted: three numbered pins with short staff notes",
      blocks: [
        {
          _key: "thread",
          kind: "card",
          icon: "zone",
          title: "Zone · Press in pairs",
          badge: "Staff only",
          messages: [
            {
              name: "Sara Nasser",
              time: "16:38",
              photo: "img-040",
              text: "For U12s, can we make the zone 25 m? 30 is a lot of running for four.",
            },
            {
              name: "Omar Haddad",
              time: "16:40",
              photo: "img-038",
              mention: "@Sara Nasser",
              text: "agreed. Resizing it now, cones stay on the corners.",
            },
          ],
        },
        {
          _key: "share",
          kind: "card",
          only: "desktop",
          icon: "share",
          title: "Shared to U12 Girls · My role",
          chipIcon: "eye",
          chips: [
            { label: "Pitch", state: "on" },
            { label: "Zones", state: "on" },
            { label: "Players", state: "on" },
            { label: "Runs", state: "on" },
            { label: "Comments", state: "off" },
            { label: "AI drafts", state: "off" },
          ],
          note: "Each player sees their own instruction in the app. Comments and plans stay with the coaches.",
        },
      ],
    },
    {
      _type: "studioLayerRow",
      _key: "ai-drafts",
      anchor: "ai-drafts",
      tone: "night",
      eyebrow: "AI drafts",
      title: "The Assistant drafts on its own layer",
      lede: "Ask for a drill and the Assistant draws it on a separate layer for you to keep, change or discard. Nothing reaches the board, or a player, until a coach keeps it.",
      layer: "ai",
      stackLabel:
        "The stack with the AI drafts layer lifted: a dashed lime draft of six versus six to mini goals on the right half",
      blocks: [
        {
          _key: "draft",
          kind: "draft",
          icon: "ai",
          title: "Assistant · for Omar",
          meta: "drafting",
          progress: { label: "13 of 19 placed", meta: "Layer 07", done: 13, total: 19 },
          body: "6 v 6 to mini goals, on the right half. Nothing is on the board until you keep it.",
          actions: ["Discard", "Preview", "Keep"],
          cap: "AI draft · 1 credit so far · Undo takes it back",
        },
      ],
      note: "The Assistant works for staff. Players and families never see a draft, and under-18s never use the Assistant.",
    },
    {
      _type: "studioLayerRow",
      _key: "live",
      anchor: "live",
      eyebrow: "Live on the pitch tablet",
      title: "Run the session from the touchline",
      lede: "Open the board on a tablet in Present mode: the pitch full screen, big step buttons and only the layers players should see. Tap a player and their job shows while the group watches.",
      ledeShort:
        "Present mode on a tablet: the pitch full screen, big step buttons, comments and drafts hidden.",
      layer: "players",
      hidden: ["comments", "ai"],
      liftNote: "Tap a player to show their job",
      layout: "wide",
      stackLabel:
        "The stack with the players layer lifted and the comments and AI drafts layers hidden, as Present mode shows it",
      shot: PRESENT,
      blocks: [
        {
          _key: "present",
          kind: "chips",
          only: "phone",
          chipIcon: "eye",
          chips: [
            { label: "Players", state: "on" },
            { label: "Runs", state: "on" },
            { label: "Comments", state: "off" },
            { label: "AI drafts", state: "off" },
          ],
        },
      ],
    },
    {
      _type: "featureRow",
      _key: "season",
      anchor: "season",
      tone: "muted",
      status: "coming",
      title: "Plan the season by week and phase",
      body: "Set a theme for each week of the term, see the load build towards matches, and copy a week to the next. Every week links to its session plans.",
    },
    {
      _type: "faq",
      _key: "questions",
      anchor: "questions",
      eyebrow: "Questions",
      title: "Coach Studio, answered",
      structuredData: true,
      items: [
        {
          q: "Which sports does Coach Studio draw?",
          a: "Football, futsal, handball, basketball, volleyball, tennis and padel on a field board; swimming and athletics as sets by lane; karate and gymnastics as a sequence of moves. Any other sport gets an open field.",
        },
        {
          q: "Who can see a board?",
          a: "Coaches and staff of the team. When a coach shares a board, the players on it see the layers they need, read-only in their app. Session plans, comments and AI drafts stay with the coaches and never reach families.",
        },
        {
          q: "Can the Assistant draw a drill for me?",
          a: "Yes, in beta. Ask for a drill and the Assistant drafts it on its own layer. Nothing is on the board until you keep it, and Undo takes it back.",
        },
        {
          q: "Is Coach Studio on my plan?",
          a: `Yes. Coach Studio is on every plan, from ${FIRST_PLAN} up, for every coach on your team.`,
        },
      ],
    },
    {
      _type: "cta",
      _key: "start",
      anchor: "start",
      eyebrow: "Coach Studio",
      title: "Plan Thursday's session in layers",
      titleMark: "in layers",
      body: `Coach Studio is in every plan, from ${FIRST_PLAN} up. Book a demo and we'll draw one of your drills with you, on your sport's own surface.`,
      primary: DEMO,
      secondary: TRIAL,
    },
  ],
};

export const DOCS: AnyDoc[] = [COACH_STUDIO];
