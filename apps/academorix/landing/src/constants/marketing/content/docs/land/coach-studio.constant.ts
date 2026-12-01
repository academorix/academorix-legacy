/**
 * Documents of the "coach-studio" area in the 2026-11 redesign (part of the local snapshot, the seed of
 * the Sanity dataset). A document here with the same type and slug as an earlier one replaces it.
 *
 * The Coach Studio page, `/product/coach-studio` (`page` document `product-coach-studio`, served by
 * `/product/[slug]`). Boards: LandCoachStudioLayersP1–P4 (desktop) and LandCoachStudioLayersPhoneP1–P4
 * (phone), canvas v43 "every sport": the board pulled apart into its seven layers over the surface of
 * the sport picked in the hero, then one section per layer, each lifted out of another sport's stack
 * (basketball, volleyball, football, handball, tennis, padel), session plans, Present mode on the
 * tablet, and the three kinds of board. The flat board, the tablet and the three boards are screens
 * captured from the canvas (`public/shots/coach-studio/`, drawn live once built); the stacks are
 * drawn by the page.
 *
 * Numbers are never typed where code has them: surface sizes come from Coach Studio's surface
 * geometry, the first plan's name and the trial length from the price book.
 */
import {
  ACADEMY_PLANS,
  SELF_SERVE_PLANS,
  TRIAL_DAYS,
} from "#functions/marketing/plan-facts.function";
import { pitchSize } from "@academorix/domain";

import { DEMO_HREF, START_TRIAL_HREF } from "#functions/marketing/site.function";
import type { AnyDoc, Cta, PageDoc, StudioLayer, StudioSport } from "#constants/marketing/content/schema/index";

/* ------------------------------------------------------------------------------------- shared */

const DEMO: Cta = { label: "Book a demo", href: DEMO_HREF, variant: "primary" };
const TRIAL: Cta = { label: `Start ${TRIAL_DAYS}-day free trial`, href: START_TRIAL_HREF };
/** The plan Coach Studio starts on (every plan has it). */
const FIRST_PLAN = ACADEMY_PLANS[SELF_SERVE_PLANS[0]!].name;

const num = (n: number) => String(Math.round(n * 100) / 100);
/** "28 × 15 m": a surface's size from Coach Studio's geometry. */
function size(surface: string): string {
  const s = pitchSize(surface);
  return `${num(s.length)} × ${num(s.width)} m`;
}
const FULL_COURT = pitchSize("basketball-full");
/** The half court: half the full court's length, its whole width. */
const HALF = `${num(FULL_COURT.length / 2)} × ${num(FULL_COURT.width)} m`;
const FULL = size("basketball-full");
const VOLLEY = size("volleyball");
const HANDBALL = size("handball");
const PADEL = size("padel");
const TENNIS = size("tennis");
const PITCH_9 = size("football-9");

/** The layers every stack shares from 02 up, with the words of the sport that differ. */
function stack(
  surface: StudioLayer,
  notes: {
    zones: string;
    players: string;
    runs: string;
    setPieces: string;
    comments?: string;
    ai?: string;
  },
  pills: Partial<Record<StudioLayer["key"], string[]>> = {},
): StudioLayer[] {
  return [
    surface,
    { key: "zones", title: "Zones", note: notes.zones, pills: pills.zones },
    { key: "players", title: "Players", note: notes.players, pills: pills.players },
    { key: "runs", title: "Runs and arrows", note: notes.runs },
    { key: "setPieces", title: "Set pieces", note: notes.setPieces, pills: pills.setPieces },
    {
      key: "comments",
      title: "Comments",
      note: notes.comments ?? "Staff only · pinned where you mean",
      pills: pills.comments,
    },
    {
      key: "ai",
      title: "AI drafts",
      note: notes.ai ?? "Kept apart until a coach keeps it",
      pills: pills.ai,
    },
  ];
}

/** A sport whose board is a set or a sequence: its surface, with the upper layers left empty. */
function plain(
  key: string,
  label: string,
  board: StudioSport["board"],
  s: {
    surface: string;
    drill: string;
    where: string;
    title: string;
    note: string;
  },
): StudioSport {
  return {
    key,
    label,
    board,
    drill: s.drill,
    surface: s.where,
    stackLabel: `Coach Studio's board for ${label.toLowerCase()} pulled apart into its seven layers, bottom to top: ${s.surface}, zones, players, runs and arrows, set pieces, comments and AI drafts, each labelled`,
    layers: stack(
      { key: "surface", title: s.title, note: s.note },
      {
        zones: "Drawn to scale",
        players: "By name or number",
        runs: "Numbered steps",
        setPieces: "Starts and changeovers",
      },
    ),
  };
}

const SPORTS: StudioSport[] = [
  {
    key: "football",
    label: "Football",
    board: "football",
    drill: "Press in pairs, 4 v 4",
    surface: "Football · 9-a-side",
    stackLabel:
      "Coach Studio's board for football pulled apart into its seven layers, bottom to top: the 9-a-side pitch, zones, players, runs and arrows, set pieces, comments and AI drafts, each labelled",
    layers: stack(
      { key: "surface", title: "Pitch surface", note: `9-a-side, ${PITCH_9} · locked` },
      {
        zones: "Press zone 30 × 30 m, to scale",
        players: "Press in pairs, 4 v 4, by shirt number",
        runs: "Passes and runs in 3 steps",
        setPieces: "Corner left · 3 numbered runs",
      },
      {
        zones: ["30.0 × 30.0 m"],
        players: ["No. 4 · inside pass"],
        setPieces: ["Corner left · 3 runs"],
        comments: ["Sara: zone 25 m?", "Omar: 4 stays goal side"],
        ai: ["Assistant draft · 13 of 19"],
      },
    ),
  },
  {
    key: "basketball",
    label: "Basketball",
    board: "basketball",
    drill: "Horns, 5 v 5",
    surface: "Basketball · half court",
    stackLabel:
      "Coach Studio's board for basketball pulled apart into its seven layers, bottom to top: the half court, zones, players, runs and arrows, set pieces, comments and AI drafts, each labelled",
    layers: stack(
      { key: "surface", title: "Court surface", note: `Half court, ${HALF} · locked` },
      {
        zones: "The paint and both corners, to scale",
        players: "Horns, 5 v 5, by shirt number",
        runs: "Pick and roll in 3 steps",
        setPieces: "Baseline inbound · 3 numbered cuts",
      },
      {
        zones: ["Paint 5.8 × 4.9 m"],
        players: ["No. 5 · sets the screen"],
        setPieces: ["Baseline inbound · box"],
        comments: ["Hold the screen a beat", "Stay wide"],
        ai: ["Draft · shell drill, 4 v 4"],
      },
    ),
  },
  {
    key: "volleyball",
    label: "Volleyball",
    board: "volleyball",
    drill: "Serve receive, rotation 1",
    surface: "Volleyball · court",
    stackLabel:
      "Coach Studio's board for volleyball pulled apart into its seven layers, bottom to top: the court, zones, players, runs and arrows, set pieces, comments and AI drafts, each labelled",
    layers: stack(
      { key: "surface", title: "Court surface", note: `Volleyball, ${VOLLEY} · locked` },
      {
        zones: "Rotation zones 1 to 6",
        players: "5-1 serve receive, by shirt number",
        runs: "The setter's release in 3 steps",
        setPieces: "Serve reception into attack",
      },
      {
        zones: ["Rotation zones 1 to 6"],
        players: ["No. 7 · setter, position 1"],
        setPieces: ["Serve reception · attack"],
        comments: ["Libero takes the middle", "Target 1 m off the net"],
        ai: ["Draft · three-person reception"],
      },
    ),
  },
  {
    key: "handball",
    label: "Handball",
    board: "handball",
    drill: "7-metre throw",
    surface: "Handball · court",
    stackLabel:
      "Coach Studio's board for handball pulled apart into its seven layers, bottom to top: the court, zones, players, runs and arrows, set pieces, comments and AI drafts, each labelled",
    layers: stack(
      { key: "surface", title: "Court surface", note: `Handball, ${HANDBALL} · locked` },
      {
        zones: "Goal area and the 9 m line, to scale",
        players: "Six court players, by shirt number",
        runs: "Fast break in 3 steps",
        setPieces: "7-metre throw · 3 numbered runs",
      },
      {
        zones: ["Goal area 6 m · keep out"],
        players: ["No. 9 · on the 7 m line"],
        setPieces: ["7-metre throw"],
        comments: ["Low to the far corner", "Wait for the release"],
        ai: ["Draft · back on defence"],
      },
    ),
  },
  {
    key: "tennis",
    label: "Tennis",
    board: "tennis",
    drill: "Serve and poach",
    surface: "Tennis · doubles",
    stackLabel:
      "Coach Studio's board for tennis doubles pulled apart into its seven layers, bottom to top: the court, zones, players, runs and arrows, set pieces, comments and AI drafts, each labelled",
    layers: stack(
      { key: "surface", title: "Court surface", note: `Doubles, ${TENNIS} · locked` },
      {
        zones: "Service boxes and targets, to scale",
        players: "Up and back, by name",
        runs: "Serve, poach and cover in 3 steps",
        setPieces: "Serve from the deuce side",
        comments: "Two notes, staff only",
      },
      {
        zones: ["Deuce box · target at the T"],
        players: ["Up and back · net player left"],
        setPieces: ["Serve · deuce side"],
        comments: ["Poach on the return", "Serve to the T"],
        ai: ["Draft · both back, then in"],
      },
    ),
  },
  {
    key: "padel",
    label: "Padel",
    board: "padel",
    drill: "Lob and switch, 2 v 2",
    surface: "Padel · court",
    stackLabel:
      "Coach Studio's board for padel pulled apart into its seven layers, bottom to top: the court, zones, players, runs and arrows, set pieces, comments and AI drafts, each labelled",
    layers: stack(
      { key: "surface", title: "Court surface", note: `Padel, ${PADEL} · locked` },
      {
        zones: "The net zone, to scale",
        players: "Two pairs, by name",
        runs: "The lob and the switch in 3 steps",
        setPieces: "Serve from the right side",
        ai: "Lob and switch, kept apart",
      },
      {
        zones: ["Net zone"],
        setPieces: ["Serve · right side"],
        comments: ["Watch the lob"],
        ai: ["Draft · lob and switch, 2 v 2"],
      },
    ),
  },
  plain("swimming", "Swimming", "pool", {
    surface: "the pool",
    drill: "Tuesday aerobic set",
    where: "Swimming · pool, 25 m",
    title: "Pool surface",
    note: "25 m, 6 lanes · locked",
  }),
  plain("athletics", "Athletics", "track", {
    surface: "the track",
    drill: "6 × 200 m on 1:30",
    where: "Athletics · track",
    title: "Track surface",
    note: "The straight, 8 lanes · locked",
  }),
  plain("gymnastics", "Gymnastics", "mat", {
    surface: "the floor",
    drill: "Floor routine, Level 4",
    where: "Gymnastics · floor",
    title: "Floor surface",
    note: "Floor area · locked",
  }),
  plain("karate", "Karate", "mat", {
    surface: "the mat",
    drill: "Heian Shodan, first half",
    where: "Karate · mat",
    title: "Mat surface",
    note: "Competition area · locked",
  }),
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
      "One board, built in layers, for every sport: the court or pitch, zones, players and their runs, set pieces, comments and the Assistant's drafts each on their own layer. A field board, a set builder and a technique sequence. On every Academorix plan.",
  },
  sections: [
    {
      _type: "studioLayersHero",
      _key: "hero",
      lockupLabel: "Studio by Academorix",
      badge: "On every plan",
      title: "One board, built in layers",
      titleMark: "in layers",
      lede: "The court or pitch, the zones, the players and their runs, set pieces, comments and the Assistant's drafts each live on their own layer. Pick the sport and the surface follows, drawn to scale.",
      ledeShort:
        "Court or pitch, zones, players, runs, set pieces, comments and AI drafts, each on its own layer. Pick the sport and the surface follows.",
      ctas: [DEMO, { label: "Try the board", href: START_TRIAL_HREF }],
      sportsLabel: "Sport: the board draws that sport's surface",
      sports: SPORTS,
      sport: "basketball",
      words: { lifted: "Lifted", hidden: "Hidden", shown: "Shown" },
      legendLabel: "The layers, top to bottom",
    },
    {
      _type: "studioScrollStates",
      _key: "states",
      anchor: "one-board",
      eyebrow: "One board",
      title: "From layers to the board you use",
      lede: "Every layer is a real layer in the editor's Layers panel. Pull them apart to see how a drill is built, then coach from one flat board.",
      ledeShort:
        "Every layer is a real layer in the editor's Layers panel. Pull them apart, then coach from one flat board.",
      sport: "basketball",
      states: [
        {
          title: "Apart",
          body: "Seven layers over one court, each with its name and its own rules.",
          label: "Apart: the seven layers over the basketball half court",
        },
        {
          title: "Together",
          body: "The layers close up in the same coordinates, so nothing shifts.",
          label: "Together: the layers closing up over the court",
          phone: false,
        },
        {
          title: "One board",
          body: "The drill in Coach Studio, ready to share or present.",
          label:
            "The layers as one flat board in Coach Studio: Horns into pick and roll on a basketball half court, with zones, players and runs",
        },
      ],
      shot: {
        frame: "browser",
        src: "/shots/coach-studio/flat-board.webp",
        width: 1152,
        height: 903,
        theme: "light",
        tray: true,
        bar: "none",
        alt: "The layers as one flat board in Coach Studio: Horns into pick and roll for U14 Boys basketball on a half court, with zones, players and runs",
      },
    },
    {
      _type: "studioRules",
      _key: "rules",
      anchor: "layers",
      tone: "muted",
      eyebrow: "Layers",
      title: "Each layer keeps its own rules",
      items: [
        { text: "Lock the court or pitch so nothing moves by accident", phone: true },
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
      lede: "The paint, the corners, a press zone: draw them in real metres with a readout as you drag. Pick the sport and the surface changes with it.",
      ledeShort:
        "The paint, the corners, a press zone, in real metres. Pick the sport and the surface changes with it.",
      sport: "basketball",
      layer: "zones",
      stackLabel:
        "The basketball stack with the zones layer lifted and outlined in lime: the paint and both corner spots, drawn to scale",
      blocks: [
        {
          _key: "zone",
          kind: "card",
          only: "desktop",
          icon: "zone",
          title: "Zone · Paint",
          meta: "Layer 02",
          fields: [
            { label: "Width", value: "4.9 m" },
            { label: "Length", value: "5.8 m" },
          ],
          chipIcon: "check",
          chips: [
            { label: "Snap to the lines", state: "on" },
            { label: "Shade" },
            { label: "Label" },
          ],
        },
        {
          _key: "surfaces",
          kind: "chips",
          title: "The surface follows the sport",
          chipIcon: "check",
          chips: [
            { label: `Half court · ${HALF}`, state: "on" },
            { label: `Full court · ${FULL}` },
            { label: `Volleyball · ${VOLLEY}` },
            { label: `Handball · ${HANDBALL}` },
            { label: `Padel · ${PADEL}` },
          ],
        },
      ],
    },
    {
      _type: "studioLayerRow",
      _key: "players",
      anchor: "players",
      tone: "muted",
      eyebrow: "Players",
      title: "Players by number, in rotation",
      lede: "Start from the sport's own formations, then place each player by shirt number. On a volleyball court the six positions follow the rotation.",
      ledeShort: "Start from the sport's formations and place each player by shirt number.",
      sport: "volleyball",
      layer: "players",
      flip: true,
      stackLabel:
        "The volleyball stack with the players layer lifted: six players by shirt number in the 5-1 serve receive, the setter starting at position 1",
      blocks: [
        {
          _key: "rotation",
          kind: "card",
          only: "desktop",
          icon: "players",
          title: "U12 Girls volleyball · Rotation 1",
          meta: "6 players",
          chipIcon: "check",
          chips: [
            { label: "Base rotation" },
            { label: "5-1 serve receive (W)", state: "on" },
            { label: "6-2" },
          ],
          runs: [
            "{7} starts at position 1 and releases to the target",
            "{9} {5} and {14} take the serve",
            "{11} holds the middle for the quick set",
          ],
        },
        {
          _key: "rotation-phone",
          kind: "card",
          only: "phone",
          chipIcon: "check",
          chips: [{ label: "5-1 serve receive (W)", state: "on" }, { label: "6-2" }],
          runs: [
            "{7} starts at position 1 and releases to the target",
            "{9} {5} and {14} take the serve",
          ],
        },
      ],
    },
    {
      _type: "studioLayerRow",
      _key: "runs",
      anchor: "runs",
      eyebrow: "Runs and arrows",
      title: "Runs and passes, step by step",
      lede: "Draw the passes and runs for each step. Press play and the board runs them in order, with the starting spots shown faint.",
      ledeShort:
        "Draw the passes and runs for each step, press play and the board runs them in order.",
      sport: "football",
      layer: "runs",
      stackLabel:
        "The football stack with the runs and arrows layer lifted: three numbered steps of passes and runs over faint starting positions",
      blocks: [
        {
          _key: "steps",
          kind: "card",
          only: "desktop",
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
        {
          _key: "steps-phone",
          kind: "card",
          only: "phone",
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
      tone: "muted",
      eyebrow: "Set pieces",
      title: "Set pieces, run by number",
      lede: "Draw a restart once, number each run and step through it with the team before Saturday.",
      ledeShort: "Draw a restart once, number each run and step through it before Saturday.",
      sport: "handball",
      layer: "setPieces",
      flip: true,
      stackLabel:
        "The handball stack with the set pieces layer lifted: a 7-metre throw with three numbered runs",
      blocks: [
        {
          _key: "kinds",
          kind: "chips",
          chipIcon: "check",
          chips: [
            { label: "Throw-off" },
            { label: "Free throw (9 m)" },
            { label: "7-metre throw", state: "on" },
            { label: "Throw-in" },
          ],
        },
        {
          _key: "routine",
          kind: "card",
          only: "desktop",
          title: "7-metre throw · Saturday's routine",
          meta: "U14 Boys handball",
          runs: [
            "{9} throws low to the far corner",
            "{6} follows in for the rebound from outside the 9 m line",
            "{2} is first back on defence",
          ],
        },
      ],
      note: "Each sport brings its own restarts: an inbound play in basketball, serve and reception in volleyball, a serve from each side in tennis and padel.",
    },
    {
      _type: "studioLayerRow",
      _key: "comments",
      anchor: "comments",
      eyebrow: "Comments and sharing",
      title: "Notes for staff, roles for players",
      lede: "Pin a comment to a player, a zone or the path of the ball and mention a colleague. Share the board and each player gets the layers they need.",
      ledeShort:
        "Pin a comment where you mean it and mention a colleague. Each player gets only the layers they need.",
      sport: "tennis",
      layer: "comments",
      stackLabel:
        "The tennis doubles stack with the comments layer lifted: two numbered pins with short staff notes on the poach and the serve",
      blocks: [
        {
          _key: "thread",
          kind: "card",
          only: "desktop",
          icon: "players",
          title: "Net player · Serve and poach",
          badge: "Staff only",
          messages: [
            {
              name: "Sara Nasser",
              time: "16:38",
              photo: "img-040",
              text: "Can she poach on the return? Start her a step nearer the centre line.",
            },
            {
              name: "Omar Haddad",
              time: "16:40",
              photo: "img-038",
              mention: "@Sara Nasser",
              text: "agreed. Moving her up, the serve stays on the T.",
            },
          ],
        },
        {
          _key: "thread-phone",
          kind: "card",
          only: "phone",
          icon: "players",
          title: "Net player · Serve and poach",
          badge: "Staff only",
          messages: [
            {
              name: "Sara Nasser",
              time: "16:38",
              photo: "img-040",
              text: "Can she poach on the return? Start her a step nearer the centre line.",
            },
          ],
        },
        {
          _key: "share",
          kind: "card",
          only: "desktop",
          icon: "share",
          title: "Shared to Squad tennis · My role",
          chipIcon: "eye",
          chips: [
            { label: "Court", state: "on" },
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
      tone: "muted",
      eyebrow: "AI drafts",
      title: "The Assistant drafts on its own layer",
      lede: "Ask for a drill and the Assistant draws it on a separate layer for you to keep, change or discard. Nothing reaches the board, or a player, until a coach keeps it.",
      ledeShort:
        "Ask for a drill and the Assistant draws it on a separate layer. Nothing reaches the board, or a player, until a coach keeps it.",
      sport: "padel",
      layer: "ai",
      flip: true,
      stackLabel:
        "The padel stack with the AI drafts layer lifted: a dashed lime draft of a lob and switch, two against two",
      blocks: [
        {
          _key: "draft",
          kind: "draft",
          only: "desktop",
          icon: "ai",
          title: "Assistant · for Omar",
          meta: "drafting",
          progress: { label: "9 of 14 placed", meta: "Layer 07", done: 9, total: 14 },
          body: "Lob and switch: 2 v 2 from the net, on the padel court. Nothing is on the board until you keep it.",
          actions: ["Discard", "Preview", "Keep"],
          cap: "AI draft · 1 credit so far · Undo takes it back",
        },
        {
          _key: "draft-phone",
          kind: "draft",
          only: "phone",
          icon: "ai",
          title: "Assistant · 9 of 14 placed",
          progress: { done: 9, total: 14 },
          body: "Lob and switch, 2 v 2 on the padel court. Nothing is on the board until you keep it.",
          actions: ["Discard", "Keep"],
        },
      ],
      note: "The Assistant works for staff. Players and families never see a draft, and under-18s never use the Assistant.",
    },
    {
      _type: "studioSessionPlans",
      _key: "session-plans",
      anchor: "session-plans",
      eyebrow: "Session plans",
      title: "Plan the whole session, not one drill",
      lede: "Chain drills into a timed plan with a coaching point for each, and attach the board, the set or the sequence it needs. Share it with your staff and run it on the day.",
      ledeShort:
        "Chain drills into a timed plan and attach the board, the set or the sequence each one needs.",
      blocks: [
        {
          _key: "thursday",
          kind: "card",
          icon: "plan",
          title: "Thursday · U12 Girls volleyball · 75 min",
          meta: "3 drills",
          runs: [
            "Warm-up with the ball · 15 min",
            "Serve reception, rotation 1 · 25 min · [[Board attached]]",
            "6 v 6 wash drill · 30 min",
          ],
        },
        {
          _key: "week",
          kind: "card",
          icon: "week",
          title: "Also this week",
          meta: "3 groups",
          week: [
            {
              day: "Tue",
              title: "Squad swim",
              meta: "Aerobic set · 1,300 m",
              chip: "Set attached",
            },
            {
              day: "Wed",
              title: "Orange belts karate",
              meta: "Heian Shodan, first half",
              chip: "Sequence attached",
            },
            {
              day: "Sat",
              title: "U14 Boys handball",
              meta: "7-metre throw routine",
              chip: "Board attached",
            },
          ],
        },
      ],
    },
    {
      _type: "studioPresent",
      _key: "live",
      anchor: "live-on-the-pitch",
      tone: "muted",
      eyebrow: "Present mode",
      title: "Live on the touchline",
      lede: "Open the board on a tablet in Present mode: the court full screen, big step buttons and only the layers players should see. Tap a player and their job shows while the group watches.",
      ledeShort:
        "Present mode on a tablet: the court full screen, big step buttons, comments and drafts hidden.",
      shot: {
        frame: "tablet",
        src: "/shots/coach-studio/present.webp",
        width: 1600,
        height: 1120,
        theme: "light",
        alt: "Coach Studio in Present mode on a tablet at the touchline: a handball fast break full screen, step 2 of 3, with comments and AI drafts hidden",
        caption:
          "Comments and drafts stay off the tablet; the coach steps through the drill with the group.",
      },
      lift: {
        title: "Step 2 of 3",
        body: "Long pass to number 7 on the wing",
        bodyShort: "Pass to No. 7",
      },
    },
    {
      _type: "studioKinds",
      _key: "by-sport",
      anchor: "by-sport",
      eyebrow: "By sport",
      title: "Three kinds of board, one for every sport",
      lede: "The sport decides the editor. Pick it once and the board brings that sport's surface, words, restarts and equipment.",
      ledeShort: "The sport decides the editor: its surface, words, restarts and equipment.",
      kinds: [
        {
          title: "Field board",
          body: "Team and court sports: football from 5-a-side to 11-a-side and futsal, basketball, handball, volleyball, tennis and padel, plus an open field.",
          shot: {
            frame: "browser",
            src: "/shots/coach-studio/kind-field.webp",
            width: 1152,
            height: 1800,
            theme: "light",
            tray: true,
            bar: "none",
            alt: "The field board's surface picker: football in five sizes, futsal, basketball full and half court, handball, volleyball, tennis and padel, with the half court chosen",
          },
        },
        {
          title: "Set builder",
          body: "Swimming and athletics: write a set the way you write it on the whiteboard and it totals by zone. Athletics: 6 × 200 m on 1:30.",
          shot: {
            frame: "browser",
            src: "/shots/coach-studio/kind-swim.webp",
            width: 1152,
            height: 1800,
            theme: "light",
            tray: true,
            bar: "none",
            alt: "The swim set builder: Tuesday aerobic set for Squad swim in a 25 metre pool, the main set 4 × 100 free on 1:50 at threshold, 1,300 metres in total split by zone, and three lanes with their send-off gaps",
          },
        },
        {
          title: "Technique sequence",
          body: "Karate and gymnastics: numbered steps with stance, side, reps and a cue, timed at your tempo.",
          shot: {
            frame: "browser",
            src: "/shots/coach-studio/kind-sequence.webp",
            width: 1152,
            height: 1869,
            theme: "light",
            tray: true,
            bar: "none",
            alt: "A technique sequence: Heian Shodan, first half, for Orange belts, four numbered steps with stance, side, reps and a coaching cue, step 2 playing, one pass about 12 seconds at 2 seconds a rep",
          },
        },
      ],
    },
    {
      _type: "studioNext",
      _key: "next",
      anchor: "keep-exploring",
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
      fine: "The trial needs no card. No VAT charged on Academorix prices.",
    },
  ],
};

export const DOCS: AnyDoc[] = [COACH_STUDIO];
