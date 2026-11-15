/**
 * Documents of the "coach-studio" area in the 2026-11 redesign (part of the local snapshot, the seed of
 * the Sanity dataset). A document here with the same type and slug as an earlier one replaces it.
 *
 * The Coach Studio page, `/product/coach-studio` (`page` document `product-coach-studio`, served by
 * `/product/[slug]`). Boards: LandCoachStudioShowcase (the top: the editor and the tiles) and
 * LandCoachStudioP1–P4 (the sections after it). The shots are the boards' own drawings, captured
 * into `public/shots/coach-studio/`; where a board plays a loop, its frames are captured at the loop's
 * steps and cross-fade in turn on the page.
 *
 * Numbers are never typed: the sport count, the kinds of board and the football surfaces are counted
 * from the sport registry and Coach Studio's config in `@academorix/domain`; the trial length comes
 * from the price book.
 */
import { REGISTRY_SPORTS, STUDIO_CONFIG, TRIAL_DAYS, sport } from "@academorix/domain";

import { DEMO_HREF, START_TRIAL_HREF } from "../../../site";
import type { AnyDoc, Cta, PageDoc, ProductShot, StudioMatch, StudioPlan } from "../../schema";

/* ------------------------------------------------------------------------------------- shared */

const DEMO: Cta = { label: "Book a demo", href: DEMO_HREF, variant: "primary" };
const TRIAL: Cta = { label: `Start ${TRIAL_DAYS}-day free trial`, href: START_TRIAL_HREF };
const HOST = "app.academorix.com";

/** Sports with their own board (the universal profile not counted). */
const SPORT_COUNT = REGISTRY_SPORTS.length;
/** Kinds of board: a field, swim sets, a sequence of moves. */
const BOARD_KINDS = new Set(Object.values(STUDIO_CONFIG).map((c) => c.mode)).size;
/** Football's surfaces, from the 11-a-side pitch to futsal. */
const FOOTBALL_SURFACES = sport("football").studio.surfaces.length;

/** A picture captured from a board into `public/shots/coach-studio/`. */
function shot(
  name: string,
  frame: ProductShot["frame"],
  width: number,
  height: number,
  alt: string,
  extra: Partial<ProductShot> = {},
): ProductShot {
  return {
    frame,
    src: `/shots/coach-studio/${name}.webp`,
    width,
    height,
    alt,
    ...(frame === "browser" ? { url: HOST } : {}),
    ...extra,
  };
}

/**
 * A tile picture drawn in the page's own theme: the light capture and its dark twin (same size and
 * words), so the tile follows the page's theme.
 */
function pair(name: string, width: number, height: number, alt: string) {
  return {
    shot: shot(name, "stage", width, height, alt, { theme: "light" }),
    shotDark: shot(`${name}-dark`, "stage", width, height, alt, { theme: "dark" }),
  };
}

const EDITOR_ALT =
  "Coach Studio in the console: the drill Press in pairs playing its three steps on a 9-a-side pitch, with the session strip, timeline and inspector";

const LIVE_ALT =
  "Two coaches on the same board: Sara Nasser's cursor makes the zone smaller while Omar Haddad's cursor moves a player, then Sara asks in a comment whether the zone can be 25 metres for U12s";

/** Thursday's session plan, as the week's Tuesday card and the line's second stop draw it. */
const PLAN: StudioPlan = {
  date: "Thu 19 Nov · 16:30 to 17:45",
  fit: "Fits the session",
  blocks: [
    { time: "16:30 to 16:45", label: "Warm-up", title: "Rondo 5 v 2", minutes: "15 min" },
    { time: "16:45 to 17:05", label: "Drill", title: "Press in pairs, 4 v 4", minutes: "20 min" },
    { time: "17:05 to 17:35", label: "Game", title: "6 v 6 to mini goals", minutes: "30 min" },
    { time: "17:35 to 17:45", label: "Cool-down", title: "Stretch and review", minutes: "10 min" },
  ],
  kitLabel: "Equipment to set up",
  kit: [
    { count: "18", label: "Cones" },
    { count: "6", label: "Mini goals" },
    { count: "10", label: "Balls" },
    { count: "14", label: "Bibs" },
  ],
};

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
      "Tactics boards on your sport's own surface, session plans with the minutes worked out, and one link that puts the board in every player's app. On every Academorix plan.",
  },
  sections: [
    {
      _type: "studioShowcase",
      _key: "hero",
      hero: true,
      eyebrow: "Coach Studio · on every plan",
      title: "Draw it once. Play it to the team",
      titleMark: "team",
      lede: "A tactics board on your sport's own surface that plays in steps, a session plan that counts the minutes and the kit, and one share that puts the board in every player's app.",
      links: [
        { label: "Try the board", href: "#try" },
        { label: "See it by sport", href: "#surfaces" },
      ],
      editor: shot("editor", "browser", 1600, 1000, EDITOR_ALT, { theme: "dark" }),
      caption:
        "Draw the drill in steps, then play it: the back pass, the press in pairs, win it and play forward.",
      playback: {
        label: "Playback of the drill",
        steps: ["1 · 0 s", "2 · 4 s", "3 · 8 s"],
        scrubLabel: "Position in the drill",
        length: "12 s",
        pill: "Maya H. · No. 4",
        pauseLabel: "Pause",
        playLabel: "Play",
      },
      tiles: [
        {
          _key: "formations",
          kind: "formations",
          wide: true,
          kicker: "Formations",
          title: "Drop a shape, watch the team move into it",
          body: "Shapes come with the sport, from 7 v 7 to 11 v 11, and your academy saves its own. Pick one and the players on the board take their places; save the board as a new version without breaking the lineups that use the old one.",
          formations: {
            label: "Formation on the board",
            options: [
              { key: "332", label: "3-3-2" },
              { key: "323", label: "3-2-3" },
              { key: "2321", label: "2-3-2-1" },
            ],
            boardLabel: "Nine players on a 9-a-side pitch in a {shape}",
            listLabel: "9 v 9 shapes",
            cards: [
              { title: "3-3-2", source: "Academorix · any phase", use: "Used in 1 lineup" },
              {
                title: "Diamond 3-1-3-1",
                source: "Your academy · in possession · version 1",
                use: "Used in 4 lineups",
              },
              { title: "3-2-3", source: "Academorix · any phase", use: "Used in 3 lineups" },
            ],
          },
        },
        {
          _key: "layers",
          kind: "layers",
          kicker: "Layers",
          title: "Lock the pitch, hide the notes",
          body: "Cones and lines on a locked layer, the drill on its own, coach notes hidden from players, and anything the Assistant drafts kept apart until you keep it.",
          ...pair(
            "tile-layers",
            1152,
            1494,
            "A board pulled apart into its layers: pitch and cones locked, the drill, and an Assistant draft on top, with the layers list",
          ),
        },
        {
          _key: "set-pieces",
          kind: "setPieces",
          kicker: "Set pieces",
          title: "Corners and restarts, run by number",
          body: "Draw the routine once, number the runs and step through it with the team. Other sports get their own: an inbound play, a serve receive.",
          tags: ["Corner", "Free kick", "Throw-in", "Kick-off"],
          shot: shot(
            "tile-set-pieces",
            "stage",
            1152,
            1044,
            "A corner routine on a half pitch: the ball curls to the near post, three numbered runs attack two zones",
            { theme: "dark" },
          ),
        },
        {
          _key: "plan",
          kind: "plan",
          wide: true,
          kicker: "Session plan",
          title: "The session, in minutes, with the kit counted",
          body: "Drag drills into the plan and the minutes add up against the session in the schedule. Cones, goals, balls and bibs are counted from each block's board, and the groups come from the players who said they are coming.",
          ...pair(
            "tile-plan",
            1600,
            796,
            "Thursday's session plan, 75 of 75 minutes: four timed blocks, each with its board, then 18 cones, 6 mini goals, 10 balls and 14 bibs to set up, and two bib groups of the players who are coming",
          ),
        },
        {
          _key: "surfaces",
          kind: "surfaces",
          kicker: "Zones and surfaces",
          title: "To scale, on your sport's own surface",
          body: "Thirds, channels and a press zone in real metres, with a live readout as you drag. Pick the sport and the board becomes its court, pool, mat or track.",
          shot: shot(
            "tile-surfaces",
            "stage",
            1152,
            1128,
            "A pitch in thirds with a 25 by 25 metre press zone measured on it, and the court, pool, mat and track below",
            { theme: "dark" },
          ),
        },
        {
          _key: "comments",
          kind: "comments",
          kicker: "Comments",
          title: "Pinned to the thing you mean",
          body: "Comment on a zone, a player or a cone, mention a colleague, resolve it when it's done. Only staff see comments; players never do.",
          shot: shot(
            "tile-comments",
            "stage",
            1152,
            1290,
            "Comments pinned to a zone, a player and a mini goal on the board, with Sara Nasser and Omar Haddad agreeing a smaller zone",
            { theme: "dark" },
          ),
        },
        {
          _key: "export",
          kind: "export",
          kicker: "Export",
          title: "A PDF for the clipboard, a video for the team",
          body: "Every step as a page or the drill as a short video. Players show as shirt numbers, so names never go into a file.",
          ...pair(
            "tile-export",
            1152,
            1290,
            "The export menu with video chosen, and the finished video file with three frames of the drill",
          ),
        },
        {
          _key: "shared",
          kind: "shared",
          kicker: "Shared to the team",
          title: "Every player knows their job",
          body: "Share the board and each player sees it in the app under My role, with their own instruction. Session plans and comments stay with the coaches.",
          shot: shot(
            "tile-role",
            "phone",
            756,
            1635,
            "Maya's app on an iPhone, My role: the shared board at step 2 with her as number 4, told to cover the inside pass",
            { theme: "light" },
          ),
        },
        {
          _key: "live",
          kind: "live",
          wide: true,
          status: "beta",
          kicker: "Live, with the Assistant",
          title: "Plan together, and let the Assistant draft the next block",
          body: "Coaches edit the same board at once and see each other's cursor. Ask the Assistant for a drill and it draws a draft on the board for you to keep, change or discard; Undo takes it back.",
          shot: shot(
            "tile-live",
            "stage",
            1600,
            1091,
            "Omar and Sara on the same board, Sara's cursor on the zone, and the Assistant drafting the next block with dashed lime rings, with Keep, Preview and Discard",
            { theme: "dark" },
          ),
        },
      ],
    },
    {
      _type: "facts",
      _key: "numbers",
      title: "Coach Studio in numbers",
      items: [
        { value: String(SPORT_COUNT), label: "sports, each on its own board" },
        {
          value: String(BOARD_KINDS),
          label: "kinds of board: a field, swim sets, a sequence of moves",
        },
        {
          value: String(FOOTBALL_SURFACES),
          label: "football surfaces, from the 11-a-side pitch to futsal",
        },
        { value: "Every", label: "plan includes Coach Studio, from Starter up" },
      ],
    },
    {
      _type: "studioSurfaces",
      _key: "surfaces",
      anchor: "surfaces",
      tone: "muted",
      eyebrow: "Every sport's surface",
      title: "A pitch, a court, a pool or a mat",
      titleMark: "mat",
      lede: "Pick the sport and the board turns into its surface, with the right tools. A swim coach writes sets by lane. A karate coach draws the kata line. Nobody gets a football pitch they didn't ask for.",
      checks: [
        "Sizes drawn to scale, like a 25 m pool or an 8 × 8 m mat",
        "The tools follow the sport: no ball in the pool, no arrows on the mat",
        "Formations, defences and set pieces for the sports that have them",
        "The sport's own words, like court, squad, lane or grading",
      ],
      pickerLabel: "Surface",
      seconds: 3,
      pauseLabel: "Pause",
      playLabel: "Play",
      surfaces: [
        {
          key: "pitch",
          title: "Pitch",
          body: "Football, handball",
          shot: shot(
            "surface-pitch",
            "detail",
            1600,
            881,
            "The board as a football pitch, with a drill's players and a pass",
          ),
        },
        {
          key: "court",
          title: "Court",
          body: "Basketball",
          shot: shot(
            "surface-court",
            "detail",
            1600,
            881,
            "The board as a basketball court, with a half-court set",
          ),
        },
        {
          key: "pool",
          title: "Pool",
          body: "Swimming",
          shot: shot(
            "surface-pool",
            "detail",
            1600,
            881,
            "The board as a 25 m pool by lanes, with a set of 8 × 100 written on the lanes",
          ),
        },
        {
          key: "tennis",
          title: "Tennis",
          body: "Tennis, padel, volleyball",
          shot: shot(
            "surface-tennis",
            "detail",
            1600,
            881,
            "The board as a tennis court, with serve targets on the deuce side",
          ),
        },
        {
          key: "mat",
          title: "Mat",
          body: "Karate, gymnastics floor",
          shot: shot(
            "surface-mat",
            "detail",
            1600,
            881,
            "The board as a karate mat, with the kata line drawn as five numbered moves",
          ),
        },
      ],
    },
    {
      _type: "studioWeek",
      _key: "week",
      anchor: "week",
      eyebrow: "The coach's week",
      title: "From Monday's idea to Saturday's match",
      titleMark: "match",
      lede: "One board follows the week: drawn, planned into a session, shared with the players, and on the touchline at the weekend.",
      cells: [
        {
          day: "Mon",
          step: "Draw",
          title: "Draw it on the sport's surface",
          body: "Players, cones, passes and runs, drawn in steps you can play back. Shirt numbers come from the squad, so the board already knows who is who.",
          shot: shot(
            "week-board",
            "detail",
            1600,
            1293,
            "The board: Press in pairs, 4 v 4, with runs and a dribble drawn as arrows",
          ),
          span: 7,
        },
        {
          day: "Tue",
          step: "Plan",
          title: "Plan the session in minutes",
          body: "Drills in order, with minutes for each block, checked against the session in the schedule.",
          plan: PLAN,
          span: 5,
        },
        {
          day: "Thu",
          step: "Share",
          title: "Every player knows their job",
          body: "Share the board and each player sees it in their app under My role, with their own instructions. Session plans stay with the coaches.",
          shot: shot(
            "week-role",
            "phone",
            959,
            2076,
            "The athlete's app on an iPhone: My role, with the shared board and number 4's instruction to cover the inside pass",
            { theme: "light" },
          ),
          span: 5,
        },
        {
          day: "Sat",
          step: "Touchline",
          title: "Match day from the touchline",
          body: "The lineup comes from the board. Log goals, shots, substitutions and cards on a phone, kept offline until full time. A guardian sees their own child's goals, never another child's.",
          match: {
            tag: "Football · match",
            programme: "team",
            live: "Live",
            clock: "2nd half · 52:14",
            home: "U12 Girls",
            homeNote: "Lineup from Thursday's board · 3-3-2",
            away: "Palm Coast Youth",
            awayNote: "Away team, players not recorded",
            homeScore: "2",
            awayScore: "1",
            to: "to",
            events: ["Goal, ours", "Goal, theirs", "Shot", "Substitution", "Card", "End of half"],
            log: [
              { minute: "48'", text: "Goal, number 10", note: "scored" },
              { minute: "41'", text: "On: number 14, off: number 7", note: "sub" },
              { minute: "30'", text: "Palm Coast Youth scored", note: "theirs" },
            ],
          },
          span: 7,
        },
      ],
    },
    {
      _type: "studioLive",
      _key: "together",
      anchor: "together",
      tone: "night",
      eyebrow: "Coach together",
      title: "Two coaches, one board",
      titleMark: "board",
      lede: "Your assistant coach opens the same board and you see each other at work. Talk it through in comments, right on the pitch.",
      checks: [
        "Each coach's name on their pointer, and follow one with a click",
        "Comments for staff only, with mentions; never seen by families",
        "Every change in the history, and Undo takes it back",
        "Someone who may only read sees the board without the tools",
      ],
      loop: {
        frames: [
          shot("live-1", "browser", 1600, 1040, LIVE_ALT, { theme: "dark" }),
          shot("live-2", "browser", 1600, 1040, LIVE_ALT, { theme: "dark" }),
        ],
        seconds: 5,
        note: "Two coaches working on one board, on a 10-second loop.",
      },
      pauseLabel: "Pause",
      playLabel: "Play",
    },
    {
      _type: "studioDrills",
      _key: "drills",
      anchor: "drills",
      eyebrow: "Drills",
      title: "Start from a good drill",
      titleMark: "drill",
      lede: "Your drills, the academy's shared drills and a starter set from Academorix. Each card is drawn from the drill's own board. Copy any drill to make it yours.",
      kinds: { mine: "Mine", academy: "Academy", starter: "Starter set" },
      items: [
        {
          title: "Press in pairs, 4 v 4",
          meta: "Tactical · 20 min · U10 to U14",
          sport: "football",
          programme: "team",
          kind: "academy",
          shot: shot(
            "drill-1",
            "detail",
            1161,
            657,
            "The drill's board: pressing in pairs inside a marked zone on half a pitch",
          ),
        },
        {
          title: "Rondo 5 v 2",
          meta: "Warm-up · 15 min · U10 to U14",
          sport: "football",
          programme: "team",
          kind: "academy",
          shot: shot(
            "drill-2",
            "detail",
            1164,
            657,
            "The drill's board: five players keep the ball from two in the centre circle",
          ),
        },
        {
          title: "6 v 6 to mini goals",
          meta: "Game · 30 min · U12",
          sport: "football",
          programme: "team",
          kind: "mine",
          shot: shot(
            "drill-3",
            "detail",
            1161,
            657,
            "The drill's board: a small-sided game with mini goals on both ends",
          ),
        },
        {
          title: "Serve targets, deuce side",
          meta: "Technical · 15 min · U10 to U16",
          sport: "tennis",
          programme: "academic",
          kind: "academy",
          shot: shot(
            "drill-4",
            "detail",
            1161,
            654,
            "The drill's board: a serve from the baseline to a target box on the deuce side",
          ),
        },
        {
          title: "Aerobic 8 × 100",
          meta: "Physical · 25 min · U10 and up",
          sport: "swimming",
          programme: "aquatic",
          kind: "starter",
          shot: shot(
            "drill-5",
            "detail",
            1164,
            654,
            "The set on the pool by lanes: swimmers spread over the lanes",
          ),
        },
        {
          title: "Heian Shodan, first half",
          meta: "Kata · 10 min · from orange belt",
          sport: "karate",
          programme: "combat",
          kind: "starter",
          shot: shot(
            "drill-6",
            "detail",
            1161,
            654,
            "The kata line on the mat: the first moves joined in order",
          ),
        },
      ],
      note: "A few drills as examples. Academy drills are changed by owners and admins; coaches copy them to adapt them for a team.",
    },
    {
      _type: "studioLine",
      _key: "line",
      anchor: "line",
      tone: "muted",
      eyebrow: "One line through the week",
      title: "From the board to match day",
      titleMark: "day",
      lede: "Nothing is typed twice. The drill on the board becomes the block in the plan, the role in each player's app and the lineup on Saturday.",
      stops: [
        {
          title: "The board",
          body: "Draw the drill in steps.",
          hand: "Kept in the plan",
          shot: shot(
            "line-1",
            "detail",
            846,
            753,
            "The board with the drill drawn in three steps, 12 seconds long",
          ),
        },
        {
          title: "The session plan",
          body: "The drill becomes a 20-minute block.",
          hand: "Shared to the team",
          plan: {
            date: "Thu 19 Nov · 75 min",
            fit: "Fits",
            blocks: PLAN.blocks.map(({ label, title, minutes }) => ({ label, title, minutes })),
          },
        },
        {
          title: "The player's app",
          body: "Number 4 sees their role.",
          hand: "Lineup for Saturday",
          shot: shot(
            "line-3",
            "detail",
            846,
            753,
            "The player's app: My role, number 4, cover the inside pass, on the shared board",
          ),
        },
        {
          title: "Match day",
          body: "The lineup comes from the board.",
          hand: "Full time, families told",
          match: {
            tag: "Football · match",
            programme: "team",
            live: "Live",
            home: "U12 Girls",
            away: "Palm Coast",
            homeNote: "Lineup: 3-3-2 from Thursday's board",
            homeScore: "2",
            awayScore: "1",
            to: "to",
            log: [
              { minute: "48'", text: "Goal, number 10", note: "ours" },
              { minute: "30'", text: "Palm Coast scored", note: "theirs" },
            ],
          } satisfies StudioMatch,
        },
      ],
    },
    {
      _type: "studioSandbox",
      _key: "try",
      anchor: "try",
      eyebrow: "Try it here",
      title: "Move a player, press play",
      titleMark: "press play",
      lede: "Drag number 8 or number 10 to a new spot, change the pass, then press Play and watch the move run. This board is a demo: nothing you do here is saved.",
      checks: [
        "Drag a player to move them",
        "Drag the end of the arrow to change the pass",
        "Play runs the move; Reset puts everyone back",
      ],
      pitch: shot("sandbox-pitch", "detail", 1600, 971, "An empty football pitch"),
      boardLabel: "Demo board",
      toolsLabel: "Demo board tools",
      tools: {
        move: "Move",
        arrow: "Pass arrow",
        add: "Add a player",
        play: "Play",
        stop: "Stop",
        reset: "Reset",
      },
      hint: "Drag me",
      player: "Number {n}",
      opponent: "Opponent {n}",
      moveHelp: "Drag it, or use the arrow keys",
      arrowEnd: "End of the pass",
      note: "Demo only. Your own boards, with your squads, are in the console.",
    },
    {
      _type: "studioSeason",
      _key: "season",
      anchor: "season",
      tone: "muted",
      status: "coming",
      title: "Plan the season by week and phase",
      body: "Set a theme for each week of the term, see the load build towards matches, and copy a week to the next. Every week links to its session plans.",
      label:
        "Season plan for U12 Girls, weeks 9 to 15 of term 1: possession, then pressing and transitions, then a festival week",
      team: "U12 Girls · term 1",
      range: "Weeks 9 to 15",
      weeks: [
        { week: "Week 9", title: "Switch the play" },
        { week: "Week 10", title: "1 v 1 defending" },
        { week: "Week 11", title: "Pressing triggers", phase: true },
        { week: "Week 12", title: "Press in pairs", phase: true },
        { week: "Week 13", title: "Win it, play forward", phase: true },
        { week: "Week 14", title: "Small-sided games", phase: true },
        { week: "Week 15", title: "Festival week" },
      ],
      phaseNote: "Phase: pressing and transitions, weeks 11 to 14",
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
          a: "Coaches and staff of the team. When a coach shares a board, the players on it see it read-only in their app. Session plans and comments stay with the coaches and never reach families.",
        },
        {
          q: "Can the Assistant draw a drill for me?",
          a: "Yes, in beta. Ask for a drill and the Assistant drafts it on the board. Nothing is on the board until you keep it, and Undo takes it back.",
        },
        {
          q: "Is Coach Studio on my plan?",
          a: "Yes. Coach Studio is on every plan, from Starter up, for every coach on your team.",
        },
      ],
    },
    {
      _type: "cta",
      _key: "demo",
      title: "Bring your coaches to a demo",
      body: "We set up a practice academy with your sports and your squads, then draw Thursday's session with you on Coach Studio.",
      primary: DEMO,
      secondary: TRIAL,
    },
  ],
};

export const DOCS: AnyDoc[] = [COACH_STUDIO];
