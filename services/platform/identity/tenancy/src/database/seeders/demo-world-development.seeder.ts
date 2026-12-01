import {
  applyFormation,
  batteryFor,
  emptyBoardContent,
  formation,
  normFor,
  PERFORMANCE_CONFIG,
  PERFORMANCE_TESTS,
  roundTestValue,
  sport,
} from "@academorix/domain";
import { BOARD_SHAPE, Y, docFromJson, toBase64 } from "@academorix/collaboration";
import {
  assistant,
  competitions as competition,
  player_development as development,
  people,
  scheduling,
  studio,
  tenancy,
  wearables,
} from "~encore/clients";

import { blockRunner, type DemoAreaSeed, type DemoSeedContext } from "./demo-world-context.seeder";
import { rondoDiagram } from "./demo-world-diagram.seeder";

/*
 * Demo world — development area (tenancy/demo-run.ts runs it for Elite after the tenancy seed,
 * the original goals seed and the platform / operations / money areas).
 *
 *   development  academy name read model, player-card settings, assessments (cards), two
 *                testing sessions (results, PBs → card suggestions), a goal + a guardian's cheer,
 *                special cards, a card photo, an award, a share link, a swimming pathway with
 *                recommendations and a promotion (a people transfer request), scouting
 *                (prospects, notes, a watch list)
 *                + goal settings, two coach notes on Adam (staff-only, family)
 *   studio       drills (academy + own), a board, a session plan, a lineup, an academy
 *                formation, shots tagged on the event map at the last U10 session
 *   wearables    Footbar SANDBOX only: Adam's guardian consent + a token-less connection and
 *                four sessions (wearables' private demo writer — no Footbar secret exists here),
 *                then a coach's EPTS quote. The imports' `wearable-session-imported` events make
 *                development queue pending card suggestions (coach approval).
 *
 * Every write goes through the owning service's endpoint as a demo person with a stable
 * Idempotency-Key, and each block first checks the table counts (the services' own
 * `demoCoverage`), so a second run creates nothing. `studio.athlete_medical_status` is a read
 * model of medical's `medical-status-changed` events: the care area's clearances fill it.
 */

type Caller = { authData: DemoSeedContext["owner"]["authData"] };

interface TeamInfo {
  id: string;
  name: string;
  sportKey: string;
  scopePath: string;
  ageGroup: string;
  status: string;
}

interface RosterAthlete {
  athleteId: string;
  enrollmentId: string;
  firstName: string;
  lastName: string;
}

const DAY = 86_400_000;

/** A deterministic 0..1 per (string, salt) — stable demo numbers without a PRNG. */
function jitter(s: string, salt: number): number {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return ((h >>> 0) % 1000) / 1000;
}

const round = (v: number, d: number) => Math.round(v * 10 ** d) / 10 ** d;

interface JourneyGoal {
  type: "commitment" | "milestone";
  title: string;
  description: string;
  /** The note of the commitment's first check-in. */
  checkIn: string;
  /** A milestone the coach confirms (achieved). */
  achieve: boolean;
}

/**
 * The journey athletes' goals per sport: two commitments kept active (three check-ins a week)
 * and a milestone the coach confirms, so the Progress tab shows active, checked-in and achieved
 * goals. Seed data; a sport not listed uses the generic set.
 */
const JOURNEY_GOALS: Readonly<Record<string, readonly JourneyGoal[]>> = {
  swimming: [
    {
      type: "commitment",
      title: "Dryland core work",
      description: "Fifteen minutes of planks and streamline holds, three times a week.",
      checkIn: "Planks and streamline holds done.",
      achieve: false,
    },
    {
      type: "commitment",
      title: "Kick sets after school",
      description: "An extra kick set on the days without squad training.",
      checkIn: "Kick set with fins, 400 m.",
      achieve: false,
    },
    {
      type: "milestone",
      title: "Legal butterfly turn",
      description: "Two-hand touch and a clean turn on every length.",
      checkIn: "",
      achieve: true,
    },
  ],
  tennis: [
    {
      type: "commitment",
      title: "Serve practice",
      description: "A basket of serves to each box, three times a week.",
      checkIn: "Fifty serves, mostly deuce side.",
      achieve: false,
    },
    {
      type: "commitment",
      title: "Footwork ladder",
      description: "Ten minutes of ladder drills before every session.",
      checkIn: "Ladder drills before the session.",
      achieve: false,
    },
    {
      type: "milestone",
      title: "Win a tie-break in match play",
      description: "Stay calm at 6–6 and play the percentages.",
      checkIn: "",
      achieve: true,
    },
  ],
  generic: [
    {
      type: "commitment",
      title: "Home practice",
      description: "Fifteen minutes of practice, three times a week.",
      checkIn: "Practice done.",
      achieve: false,
    },
    {
      type: "commitment",
      title: "Stretching routine",
      description: "Stretch after every session.",
      checkIn: "Stretched after training.",
      achieve: false,
    },
    {
      type: "milestone",
      title: "First competition",
      description: "Take part in a competition this term.",
      checkIn: "",
      achieve: true,
    },
  ],
};

export const seedDevelopment: DemoAreaSeed = async (ctx) => {
  const {
    block,
    done: summary,
    failures,
  } = blockRunner(ctx, "development", { format: (n, r) => `${n} ${r}` });

  const root = ctx.rootPath;
  const day = (d: number) => new Date(ctx.now.getTime() + d * DAY).toISOString().slice(0, 10);
  const year = ctx.now.getUTCFullYear();

  // --- the world as the owning services see it ---------------------------------------------------
  const teams: TeamInfo[] = (await tenancy.adminTeams(ctx.owner)).teams.map((r) => ({
    id: r.team.id,
    name: r.team.name,
    sportKey: r.team.sportKey,
    scopePath: r.team.scopePath,
    ageGroup: r.team.ageGroup,
    status: r.team.status,
  }));
  const team = (name: string) => teams.find((t) => t.name === name && t.status === "active");
  const u10 = team("U10 Boys");
  const u12g = team("U12 Girls");
  const swim = team("Advanced Swim Squad");
  const tennis = team("Junior Tennis Group");
  const riyadh = team("Riyadh Performance Squad");

  const rosters = new Map<string, RosterAthlete[]>();
  const roster = async (t: TeamInfo | undefined): Promise<RosterAthlete[]> => {
    if (!t) return [];
    const have = rosters.get(t.id);
    if (have) return have;
    const r = (await people.teamRosterEntries({ teamId: t.id }, ctx.owner)).entries
      .map((e) => ({
        athleteId: e.athlete.id,
        enrollmentId: e.enrollment.id,
        firstName: e.athlete.firstName,
        lastName: e.athlete.lastName,
      }))
      .sort((x, y) => `${x.lastName} ${x.firstName}`.localeCompare(`${y.lastName} ${y.firstName}`));
    rosters.set(t.id, r);
    return r;
  };
  const named = (rs: RosterAthlete[], first: string, last: string) =>
    rs.find((x) => x.firstName === first && x.lastName === last);

  const u10Roster = await roster(u10);
  const adam = named(u10Roster, "Adam", "Al Mansoori");

  // Demo people (iam roles on the paths the tenancy seed granted them).
  const reem = ctx.as("reem@elite.academy", [["owner", root]]);
  const farah = ctx.as("farah@elite.academy", [["admin", root]]);
  const omar = ctx.as("omar@elite.academy", [
    ...(u10 ? [["head_coach", u10.scopePath] as const] : []),
    ...(u12g ? [["coach", u12g.scopePath] as const] : []),
  ]);
  const daniel = ctx.as("daniel@elite.academy", [
    ...(u12g ? [["head_coach", u12g.scopePath] as const] : []),
    ...(tennis ? [["head_coach", tennis.scopePath] as const] : []),
    ...(u10 ? [["coach", u10.scopePath] as const] : []),
  ]);
  const lina = ctx.as("lina@elite.academy", swim ? [["head_coach", swim.scopePath]] : []);
  const sara = ctx.as("sara@elite.academy", [["guardian", root]]);
  const coachOf = (t: TeamInfo): Caller =>
    t.id === u10?.id ? omar : t.id === swim?.id ? lina : t.id === u12g?.id ? daniel : daniel;

  // "Already there?" — row counts of the owners' tenant-owned tables (this tenant only).
  const countsOf = async (r: Promise<{ tables: { table: string; rows: number }[] }>) => {
    const m = new Map((await r).tables.map((t) => [t.table, t.rows]));
    return (table: string) => m.get(table) ?? 0;
  };
  const dev = () => countsOf(development.demoCoverage({ tenantIds: [ctx.tenantId] }));
  const std = () => countsOf(studio.demoCoverage({ tenantIds: [ctx.tenantId] }));
  const wrb = () => countsOf(wearables.demoCoverage({ tenantIds: [ctx.tenantId] }));
  let devRows = await dev();

  // --- development: academy name (certificates, share pages) ---------------------------------------
  await block("academy", async () => {
    if (devRows("dev_tenant") > 0) return null;
    const name =
      (await tenancy.tenantSummaries({ ids: [ctx.tenantId] })).tenants[0]?.name ??
      "Elite Sports Academy";
    await development.syncAcademy({ tenantId: ctx.tenantId, name });
    return "named";
  });

  // --- development: player-card settings (numbers hidden on cards of under-8s) ---------------------
  await block("card settings", async () => {
    if (devRows("card_settings") > 0) return null;
    await development.savePlayerCardSettings(
      { idempotencyKey: ctx.key("dev", "card-settings"), settings: { hideNumbersUnderAge: 8 } },
      reem,
    );
    return "saved";
  });

  // --- development: goal settings (5 active goals per athlete, above the default 3) ------------------
  await block("goal settings", async () => {
    if (devRows("dev_settings") > 0) return null;
    await development.saveGoalSettings(
      { idempotencyKey: ctx.key("dev", "goal-settings"), goalLimit: 5 },
      reem,
    );
    return "saved";
  });

  // --- development: the academy's own norms for the 20 m sprint (boys of 10) -------------------------
  await block("norm table", async () => {
    if ((await dev())("dev_settings") > 0) return null;
    await development.saveNormTable(
      {
        idempotencyKey: ctx.key("dev", "norms", "sprint_20m"),
        testKey: "sprint_20m",
        rows: [
          {
            testKey: "sprint_20m",
            gender: "male",
            age: 10,
            p10: 4.8,
            p25: 4.5,
            p50: 4.2,
            p75: 3.9,
            p90: 3.6,
          },
        ],
      },
      reem,
    );
    return "norm table";
  });

  // --- development: assessments → cards ------------------------------------------------------------
  const ratingValues = (sportKey: string, a: RosterAthlete, base: number) => {
    const out: Record<string, number | string> = {};
    for (const [i, def] of sport(sportKey).attributeSet.attributes.entries()) {
      // A per-athlete level (±10) on top of the squad's base, so the cards spread across the
      // tiers (bronze · silver · gold) instead of all sitting in one band.
      if (def.type === "rating")
        out[def.key] = Math.min(
          95,
          Math.round(base - 8 + (jitter(a.athleteId, 90) - 0.3) * 24 + jitter(a.athleteId, i) * 18),
        );
      else if (def.type === "select" && def.options?.length)
        out[def.key] = def.options[Math.floor(jitter(a.athleteId, 50 + i) * def.options.length)]!;
    }
    return out;
  };
  const swimValues = (a: RosterAthlete) => ({
    free50: round(29 + jitter(a.athleteId, 1) * 5, 2),
    back50: round(34 + jitter(a.athleteId, 2) * 5, 2),
    breast50: round(38 + jitter(a.athleteId, 3) * 5, 2),
    fly50: round(33 + jitter(a.athleteId, 4) * 6, 2),
    stroke: ["Freestyle", "Backstroke", "Breaststroke", "Butterfly", "IM"][
      Math.floor(jitter(a.athleteId, 5) * 5)
    ]!,
  });
  // Every rostered athlete of the four live squads gets two looks from their coach: the
  // start-of-term assessment and this month's (a little better), so every card shows values, a
  // tier (football / tennis) and a history. Checked per athlete, so a run that stopped half-way
  // finishes the rest and a full rerun saves nothing.
  await block("assessments", async () => {
    let n = 0;
    const skipped: string[] = [];
    for (const [t, base] of [
      [u10, 58],
      [u12g, 62],
      [swim, 0],
      [tennis, 56],
    ] as const) {
      if (!t) continue;
      for (const a of await roster(t)) {
        const isAdam = a.athleteId === adam?.athleteId;
        const have = (await development.athleteAssessments({ athleteId: a.athleteId }, reem))
          .assessments.length;
        if (have >= 2) continue;
        const current =
          t.sportKey === "swimming"
            ? swimValues(a)
            : isAdam
              ? // Adam's pace / shooting sit low on purpose: his Footbar data argues them up.
                { ...ratingValues(t.sportKey, a, base), pac: 52, sho: 50, position: "FWD" }
              : ratingValues(t.sportKey, a, base);
        // Start of term: ratings a few points lower, swim times a little slower.
        const earlier = Object.fromEntries(
          Object.entries(current).map(([k, v]) => [
            k,
            typeof v !== "number"
              ? v
              : t.sportKey === "swimming"
                ? round(v * (1.02 + jitter(a.athleteId, 70) * 0.03), 2)
                : Math.max(35, v - 2 - Math.round(jitter(a.athleteId, 71) * 5)),
          ]),
        );
        const looks = [
          {
            key: "assess-start",
            values: earlier,
            note: isAdam ? null : "Start-of-term assessment.",
          },
          {
            key: "assess",
            values: current,
            note: isAdam
              ? "Brave on the ball; work on his weaker left foot."
              : "Good progress this term — keep it up.",
          },
        ].slice(have);
        for (const look of looks) {
          const req = {
            idempotencyKey: ctx.key("dev", look.key, a.enrollmentId),
            enrollmentId: a.enrollmentId,
            values: look.values,
            note: look.note,
          };
          try {
            await development.saveAssessment(req, coachOf(t));
          } catch (e) {
            // The academy admin may assess any card (a coach's grant can lag the read model).
            skipped.push(`${a.firstName}: ${e instanceof Error ? e.message : String(e)}`);
            await development.saveAssessment(req, farah);
          }
          n++;
        }
      }
    }
    const adamLooks = adam
      ? (await development.athleteAssessments({ athleteId: adam.athleteId }, reem)).assessments
          .length
      : 3;
    if (adam && adamLooks < 3) {
      // A third look a month on: the card history shows the passing improve.
      await development.saveAssessment(
        {
          idempotencyKey: ctx.key("dev", "assess2", adam.enrollmentId),
          enrollmentId: adam.enrollmentId,
          values: { pas: 64, dri: 63 },
          note: "Passing has come on well since the start of term.",
        },
        omar,
      );
      n++;
    }
    if (!n) return null;
    return `${n} assessments${skipped.length ? ` (${skipped.length} by the admin)` : ""}`;
  });

  // --- development: testing sessions (results, PBs → card suggestions) -----------------------------
  // Two testing sessions per live squad — start of term and mid-term — over the sport's battery
  // for the squad's age, with values around the reference norms (P25–P75) and a little better the
  // second time, so the Progress tab's development card has results, trends and PBs.
  await block("tests", async () => {
    let n = 0;
    for (const [t, coach, age, gender] of [
      [u10, omar, 9, "male"],
      [u12g, daniel, 11, "female"],
      [swim, lina, 14, "male"],
      [tennis, daniel, 11, "male"],
    ] as const) {
      if (!t) continue;
      const rs = await roster(t);
      if (!rs.length) continue;
      const have = new Set(
        (await development.testSessions({ teamId: t.id }, reem)).sessions.map((s) => s.title),
      );
      const battery = batteryFor(
        PERFORMANCE_CONFIG[t.sportKey as keyof typeof PERFORMANCE_CONFIG] ??
          PERFORMANCE_CONFIG.generic,
        age,
      );
      const swimming = t.sportKey === "swimming";
      for (const [i, offset, title] of [
        [0, -42, swimming ? "Start-of-term time trial" : "Start-of-term testing"],
        [1, -7, swimming ? "Mid-term time trial" : "Mid-term testing"],
      ] as const) {
        if (have.has(title)) continue;
        const results = rs.flatMap((a) =>
          battery.map((testKey, k) => {
            const test = PERFORMANCE_TESTS[testKey];
            const norm = normFor(testKey, gender, age);
            // Somewhere between P25 and P75, then 3–8% better at mid-term.
            const base = norm.p25 + (norm.p75 - norm.p25) * jitter(a.athleteId, 30 + k);
            const gain = i === 1 ? 0.03 + jitter(a.athleteId, 40 + k) * 0.05 : 0;
            const value = test.lowerIsBetter ? base * (1 - gain) : base * (1 + gain);
            return { athleteId: a.athleteId, testKey, value: roundTestValue(test, value) };
          }),
        );
        await development.recordTestResults(
          {
            idempotencyKey: ctx.key("dev", "tests", t.id, String(i)),
            teamId: t.id,
            testedOn: day(offset),
            title,
            results,
          },
          coach,
        );
        n++;
      }
    }
    return n ? `${n} sessions` : null;
  });

  // --- development: a goal with a guardian's cheer ---------------------------------------------------
  await block("goal cheer", async () => {
    if (devRows("goal_cheers") > 0) return null;
    if (!adam) throw new Error("Adam (U10 Boys) not found");
    const goals = await development.athleteGoals({ athleteId: adam.athleteId }, sara);
    let goalId =
      goals.current.find((g) => g.status === "active")?.id ??
      goals.past.find((g) => g.status === "achieved")?.id;
    if (!goalId)
      goalId = (
        await development.createGoal(
          {
            idempotencyKey: ctx.key("dev", "goal", adam.athleteId),
            athleteId: adam.athleteId,
            teamId: u10?.id ?? null,
            type: "milestone",
            title: "Score in a league match",
            description: "Get in the box and shoot when you see the goal.",
            target: {
              attribute: null,
              metricKey: null,
              unit: null,
              direction: "higher",
              commitment: null,
              baseline: null,
              target: null,
            },
            dueDate: day(45),
          },
          // Academy staff: development's enrollment read model holds the branch path, so a
          // team-scoped coach grant doesn't cover the athlete there yet (reported).
          farah,
        )
      ).id;
    await development.cheerGoal(
      {
        idempotencyKey: ctx.key("dev", "cheer", goalId),
        goalId,
        message: "So proud of you, Adam — keep going!",
      },
      sara,
    );
    return "1 cheer";
  });

  // --- development: a goal for every athlete without one ----------------------------------------------
  // The goals seed (development.seedGoalsDemo) covers eight athletes; everyone else gets one
  // sport-specific milestone from their coach's list, so no Progress tab says "No goals yet".
  await block("goals", async () => {
    const IDEAS: Record<string, readonly [string, string][]> = {
      football: [
        ["Score in a league match", "Get in the box and shoot when you see the goal."],
        ["20 keepy-uppies in a row", "Five minutes of ball mastery at home, every day."],
        ["Win the ball back five times in a match", "Press early and stay on your feet."],
        ["Play a full match at left back", "Learn the position: tuck in, then overlap."],
      ],
      swimming: [
        ["Master the tumble turn", "Tight tuck, push off on your side, streamline."],
        ["Swim the 100 m IM legally", "Clean turns and touches on every stroke change."],
        ["Qualify for the regional gala", "Hit the qualifying time in a time trial."],
      ],
      tennis: [
        ["Land 7 of 10 first serves", "Same toss every time; finish the swing."],
        ["Win a set in match play", "Play the percentages: cross-court first."],
        ["Hold a 20-shot rally", "Height over the net, depth over pace."],
      ],
    };
    let n = 0;
    for (const t of [u10, u12g, swim, tennis]) {
      if (!t) continue;
      const ideas = IDEAS[t.sportKey] ?? IDEAS.football!;
      for (const a of await roster(t)) {
        const g = await development.athleteGoals({ athleteId: a.athleteId }, reem);
        if (g.current.length + g.past.length > 0) continue;
        const [title, description] = ideas[Math.floor(jitter(a.athleteId, 60) * ideas.length)]!;
        await development.createGoal(
          {
            idempotencyKey: ctx.key("dev", "goal-all", a.athleteId),
            athleteId: a.athleteId,
            teamId: t.id,
            type: "milestone",
            title,
            description,
            target: {
              attribute: null,
              metricKey: null,
              unit: null,
              direction: "higher",
              commitment: null,
              baseline: null,
              target: null,
            },
            dueDate: day(30 + Math.round(jitter(a.athleteId, 61) * 45)),
          },
          // Academy staff (see the cheer block: a team-scoped coach grant lags development's
          // enrollment read model).
          farah,
        );
        n++;
      }
    }
    return n ? `${n} goals` : null;
  });

  // --- development: the journey athletes' progress (spec 050 Requirement 13.3) ---------------------
  // Zain (swimming, 15) and Maya (tennis, 19) are the athlete journeys' accounts: each gets two
  // active goals with a check-in and one achieved milestone, whatever the goals seed picked. Their
  // attendance (eight weeks of registers, operations area) and PBs (the two testing sessions
  // above) come from elsewhere. Found by title on a rerun, so nothing is added twice.
  await block("journey progress", async () => {
    let n = 0;
    for (const [t, first, last] of [
      [swim, "Zain", "Rahman"],
      [tennis, "Maya", "Khoury"],
    ] as const) {
      const a = t ? named(await roster(t), first, last) : undefined;
      if (!t || !a) throw new Error(`${first} ${last} is not on ${t?.name ?? "their squad"}`);
      const plan = JOURNEY_GOALS[t.sportKey] ?? JOURNEY_GOALS.generic!;
      const have = await development.athleteGoals({ athleteId: a.athleteId }, reem);
      const byTitle = new Map([...have.current, ...have.past].map((g) => [g.title, g]));
      // Room under the active-goal limit: a goal the goals seed gave them is dropped if needed.
      const needed = plan.filter((g) => !byTitle.has(g.title)).length;
      const others = have.current.filter(
        (g) => g.status === "active" && !plan.some((x) => x.title === g.title),
      );
      for (const g of others.slice(0, Math.max(0, have.activeCount + needed - have.limit))) {
        await development.dropGoal(
          {
            idempotencyKey: ctx.key("dev", "journey-drop", g.id),
            goalId: g.id,
            reason: "Replaced by this term's goals.",
          },
          farah,
        );
        n++;
      }
      for (const [i, g] of plan.entries()) {
        let goal: { id: string; status: string } | undefined = byTitle.get(g.title);
        const created = !goal;
        if (!goal) {
          goal = await development.createGoal(
            {
              idempotencyKey: ctx.key("dev", "journey-goal", a.athleteId, String(i)),
              athleteId: a.athleteId,
              teamId: t.id,
              type: g.type,
              title: g.title,
              description: g.description,
              target: {
                attribute: null,
                metricKey: null,
                unit: null,
                direction: "higher",
                commitment: g.type === "commitment" ? "checkins" : null,
                baseline: null,
                target: g.type === "commitment" ? 3 : null,
              },
              dueDate: day(56),
            },
            // Academy staff, as in the goals block (a team-scoped coach grant lags the read model).
            farah,
          );
          n++;
        }
        if (goal.status !== "active") continue;
        if (g.achieve) {
          await development.confirmMilestone(
            { idempotencyKey: ctx.key("dev", "journey-done", goal.id), goalId: goal.id },
            farah,
          );
          n++;
        } else if (created) {
          // A check-in can't predate the goal, so a fresh goal gets today's.
          await development.checkInGoal(
            {
              idempotencyKey: ctx.key("dev", "journey-checkin", goal.id),
              goalId: goal.id,
              date: day(0),
              value: null,
              note: g.checkIn,
            },
            farah,
          );
          n++;
        }
      }
    }
    return n ? `${n} journey goal steps` : null;
  });

  // --- development: special cards + a card photo -----------------------------------------------------
  await block("special cards", async () => {
    if (devRows("special_cards") > 0) return null;
    if (!adam) throw new Error("Adam (U10 Boys) not found");
    await development.awardSpecialCard(
      {
        idempotencyKey: ctx.key("dev", "special", adam.athleteId, "potm"),
        athleteId: adam.athleteId,
        sportKey: "football",
        kind: "player_of_match",
        title: "vs Marina Sharks",
      },
      reem,
    );
    const improved = u10Roster.find((a) => a.athleteId !== adam.athleteId);
    if (improved)
      await development.awardSpecialCard(
        {
          idempotencyKey: ctx.key("dev", "special", improved.athleteId, "improved"),
          athleteId: improved.athleteId,
          sportKey: "football",
          kind: "most_improved",
          title: "Autumn term",
        },
        reem,
      );
    return improved ? "2 cards" : "1 card";
  });

  await block("card photo", async () => {
    if (devRows("card_photos") > 0) return null;
    if (!adam) throw new Error("Adam (U10 Boys) not found");
    // A stored-file reference (never a data: URI or a public URL); photo consent is recorded.
    await development.setCardPhoto(
      {
        idempotencyKey: ctx.key("dev", "photo", adam.athleteId),
        athleteId: adam.athleteId,
        photoUri: "files/demo-card-photo-adam",
        cutoutUri: "files/demo-card-cutout-adam",
      },
      sara,
    );
    return "1 photo";
  });

  // --- development: coach notes on Adam (one for staff, one shared with the family) ---------------
  await block("coach notes", async () => {
    if (devRows("coach_notes") > 0) return null;
    if (!adam || !u10) throw new Error("Adam (U10 Boys) not found");
    const notes = [
      {
        key: "staff",
        visibility: "coach_only",
        body: "Leads the press well but drifts inside when tired; pair him with a holding midfielder in the last 15 minutes.",
      },
      {
        key: "family",
        visibility: "family",
        body: "Great term, Adam — your first touch under pressure has really improved. Keep practising with your weaker foot at home.",
      },
    ];
    for (const n of notes)
      await development.addCoachNote(
        {
          idempotencyKey: ctx.key("dev", "note", adam.athleteId, n.key),
          athleteId: adam.athleteId,
          teamId: u10.id,
          body: n.body,
          visibility: n.visibility,
          period: null,
        },
        omar,
      );
    return "2 notes";
  });

  // --- development: an award (the seeded template) + a share link ------------------------------------
  await block("award", async () => {
    if (devRows("awards") > 0) return null;
    if (!adam) throw new Error("Adam (U10 Boys) not found");
    const templates = (await development.awardTemplates(reem)).templates.filter(
      (t) => t.active && (t.sportKey === null || t.sportKey === "football"),
    );
    const t = templates[0];
    if (!t) throw new Error("no active award template for football");
    await development.issueAward(
      {
        idempotencyKey: ctx.key("dev", "award", t.id, adam.athleteId),
        templateId: t.id,
        athleteId: adam.athleteId,
        teamId: u10?.id ?? null,
        level: t.levels[0] ?? null,
        period: `Autumn term ${year}`,
        reason: "Outstanding effort and attitude at every session this term.",
      },
      reem,
    );
    return `1 award (${t.name})`;
  });

  await block("share", async () => {
    if (devRows("shares") > 0) return null;
    if (!adam) throw new Error("Adam (U10 Boys) not found");
    await development.createShareLink(
      {
        idempotencyKey: ctx.key("dev", "share", "card", adam.athleteId),
        kind: "card",
        locale: "en",
        ttlDays: 30,
        athleteId: adam.athleteId,
        sportKey: "football",
      },
      sara,
    );
    return "1 link";
  });

  // --- development: a swimming pathway, recommendations, a promotion ---------------------------------
  await block("pathways", async () => {
    if (!swim || !riyadh)
      throw new Error("the swim squads (Advanced, Riyadh Performance) were not found");
    let pathwayId = (await development.pathways(reem)).pathways.find(
      (p) => p.name === "Swimming performance pathway",
    )?.id;
    if (!pathwayId)
      pathwayId = (
        await development.savePathway(
          {
            idempotencyKey: ctx.key("dev", "pathway", "swim"),
            name: "Swimming performance pathway",
            sportKey: "swimming",
            stages: [
              {
                key: "advanced",
                label: "Advanced squad",
                teamIds: [swim.id],
                criteria: {
                  minAge: 12,
                  minAttendancePct: 80,
                  minMonthsInStage: 6,
                  tests: [{ testKey: "swim_50_free", minPercentile: 60 }],
                  coachRecommendation: true,
                },
              },
              {
                key: "performance",
                label: "Performance squad",
                teamIds: [riyadh.id],
                criteria: {},
              },
            ],
          },
          reem,
        )
      ).id;
    const swimmers = await roster(swim);
    const zain = named(swimmers, "Zain", "Rahman");
    const others = swimmers.filter((s) => s.firstName !== "Layla" && s.firstName !== "Zain");
    devRows = await dev();
    let recs = 0;
    if (devRows("pathway_recommendations") === 0)
      for (const s of [zain, others[0]].filter((x): x is RosterAthlete => !!x)) {
        await development.recommendForPromotion(
          {
            idempotencyKey: ctx.key("dev", "recommend", pathwayId, s.athleteId),
            pathwayId,
            athleteId: s.athleteId,
            recommended: true,
          },
          lina,
        );
        recs++;
      }
    let promoted = 0;
    if (devRows("promotions") === 0) {
      const board = await development.pathwayBoard({ id: pathwayId }, farah);
      const picks = board.candidates.filter(
        (c) =>
          !c.pendingTransfer &&
          others.some((o) => o.athleteId === c.athleteId) &&
          c.toStage.teams.some((t) => t.id === riyadh.id),
      );
      // A transfer the operations area opened may not show on the board yet: try the next one.
      let last: unknown = new Error("no promotable candidate in the swimming pathway");
      for (const pick of picks) {
        try {
          await development.promoteAthlete(
            {
              idempotencyKey: ctx.key("dev", "promote", pathwayId, pick.athleteId),
              pathwayId,
              athleteId: pick.athleteId,
              toTeamId: riyadh.id,
              effectiveOn: day(21),
              overrideReason: "Family relocating to Riyadh — joins the launch squad",
            },
            farah,
          );
          promoted++;
          break;
        } catch (e) {
          last = e;
        }
      }
      if (!promoted) throw last;
    }
    return `1 pathway, ${recs} recommendations, ${promoted} promotion`;
  });

  // --- development: scouting --------------------------------------------------------------------------
  await block("scouting", async () => {
    devRows = await dev();
    const prospects: string[] = [];
    if (devRows("prospects") === 0)
      for (const p of [
        {
          first: "Rayan",
          last: "Qasim",
          club: "Al Wasl Juniors",
          pos: "FWD",
          contact: "Hiba Qasim",
        },
        {
          first: "Mateo",
          last: "Ferraz",
          club: "Marina Sharks",
          pos: "MID",
          contact: "Lucia Ferraz",
        },
        {
          first: "Idris",
          last: "Kamal",
          club: "Sharjah Eagles",
          pos: "DEF",
          contact: "Amal Kamal",
        },
      ])
        prospects.push(
          (
            await development.saveProspect(
              {
                idempotencyKey: ctx.key("dev", "prospect", p.first, p.last),
                firstName: p.first,
                lastName: p.last,
                birthYear: year - 9,
                sportKey: "football",
                currentClub: p.club,
                position: p.pos,
                contactName: p.contact,
                contactEmail: `${p.contact.split(" ")[0]!.toLowerCase()}.${p.last.toLowerCase()}@example.com`,
              },
              omar,
            )
          ).id,
        );
    else
      prospects.push(
        ...(await development.scoutingOverview(omar)).prospects.map((p) => p.id).slice(0, 3),
      );
    let notes = 0;
    if (devRows("scouting_notes") === 0) {
      const bodies = [
        {
          rating: 4,
          tags: ["pace", "finishing"],
          body: "Quick off the mark, finishes with both feet. Worth a trial before the winter break.",
          context: "U10 league — Al Wasl Juniors vs Marina Sharks",
        },
        {
          rating: 3,
          tags: ["vision"],
          body: "Good first touch and sees the pass early; drifts out of games when tired.",
          context: "Spring cup",
        },
      ];
      for (const [i, id] of prospects.slice(0, 2).entries()) {
        const b = bodies[i]!;
        await development.addScoutingNote(
          {
            idempotencyKey: ctx.key("dev", "note", id),
            subject: { kind: "prospect", prospectId: id },
            visibility: "coaches",
            rating: b.rating,
            tags: b.tags,
            body: b.body,
            context: b.context,
          },
          omar,
        );
        notes++;
      }
      if (adam) {
        await development.addScoutingNote(
          {
            idempotencyKey: ctx.key("dev", "note", adam.athleteId),
            subject: { kind: "athlete", athleteId: adam.athleteId },
            visibility: "panel",
            rating: 4,
            tags: ["leadership", "pace"],
            body: "Natural captain; ready to train up with the U12 group once a session a week.",
            context: null,
          },
          omar,
        );
        notes++;
      }
    }
    let lists = 0;
    if (devRows("watch_lists") === 0) {
      const list = await development.saveWatchList(
        {
          idempotencyKey: ctx.key("dev", "watchlist", "u10-trials"),
          name: "U10 trial targets",
          sportKey: "football",
          visibility: "coaches",
        },
        omar,
      );
      for (const id of prospects)
        await development.setWatchListEntry(
          {
            idempotencyKey: ctx.key("dev", "watch", list.id, id),
            watchListId: list.id,
            subject: { kind: "prospect", prospectId: id },
            on: true,
            note: null,
          },
          omar,
        );
      lists++;
    }
    return `${prospects.length} prospects, ${notes} notes, ${lists} watch list`;
  });

  // --- studio: drills, a board, a plan, a lineup ------------------------------------------------------
  await block("studio", async () => {
    if (!u10) throw new Error("U10 Boys not found");
    const rows = await std();
    const made: string[] = [];
    // Adam (captain) first, then the squad in name order.
    const squad = adam
      ? [adam, ...u10Roster.filter((a) => a.athleteId !== adam.athleteId)]
      : u10Roster;
    let ownDrillId: string | null = null;
    if (rows("drills") === 0) {
      await studio.saveStudioDrill(
        {
          idempotencyKey: ctx.key("studio", "drill", "academy-rondo"),
          sportKey: "football",
          source: "academy",
          title: "Rondo 4v2",
          category: "technical",
          objective: "Keep the ball under pressure with quick one- and two-touch passing",
          durationMin: 12,
          intensity: 3,
          minPlayers: 6,
          maxPlayers: 10,
          equipment: ["cone", "ball"],
          coachingPoints: ["Body open to the field", "Pass to the far foot", "Move after the pass"],
          tags: ["passing", "pressing"],
          ageGroups: ["U10", "U12"],
        },
        reem,
      );
      ownDrillId = (
        await studio.saveStudioDrill(
          {
            idempotencyKey: ctx.key("studio", "drill", "omar-1v1"),
            sportKey: "football",
            title: "1v1 to mini goals",
            category: "physical",
            objective: "Beat a defender at pace and finish early",
            durationMin: 15,
            intensity: 4,
            minPlayers: 4,
            maxPlayers: 12,
            equipment: ["mini_goal", "cone", "ball"],
            coachingPoints: ["Attack the front foot", "Change of pace after the feint"],
            tags: ["1v1", "finishing"],
            ageGroups: ["U10"],
          },
          omar,
        )
      ).id;
      made.push("2 drills");
    } else ownDrillId = (await studio.studioDrills({}, omar)).drills[0]?.id ?? null;

    if (rows("studio_boards") === 0) {
      const placed = applyFormation(emptyBoardContent("field", "football-7"), "7-231");
      const content = {
        ...placed,
        formationId: "7-231",
        tokens: placed.tokens.map((t, i) => ({ ...t, athleteId: squad[i]?.athleteId ?? null })),
        notes: [],
      };
      await studio.saveStudioBoard(
        {
          idempotencyKey: ctx.key("studio", "board", u10.id),
          title: "2-3-1 shape — pressing from the front",
          sportKey: "football",
          teamId: u10.id,
          content,
          sharedWithAthletes: true,
        },
        omar,
      );
      made.push("1 board");
    }

    // The board's Live Board document (spec 047), saved as studio-sync would.
    if (rows("board_documents") === 0) {
      const board = (await studio.studioBoards({ teamId: u10.id }, omar)).boards[0];
      if (!board) throw new Error("no U10 board to open live");
      const full = await studio.studioBoard({ id: board.id }, omar);
      await studio.saveStudioBoardDocument(
        {
          id: board.id,
          update: toBase64(Y.encodeStateAsUpdate(docFromJson(BOARD_SHAPE, full.content))),
        },
        omar,
      );
      made.push("1 live board document");
    }

    if (rows("session_plans") === 0) {
      await studio.saveStudioPlan(
        {
          idempotencyKey: ctx.key("studio", "plan", u10.id),
          title: "Thursday training — press and finish",
          sportKey: "football",
          teamId: u10.id,
          objectives: "Win the ball back high and finish within five seconds",
          blocks: [
            {
              id: "b1",
              phase: "warm_up",
              title: "Dynamic warm-up + rondo",
              drillId: null,
              durationMin: 12,
              intensity: 2,
              notes: null,
            },
            {
              id: "b2",
              phase: "drill",
              title: "1v1 to mini goals",
              drillId: ownDrillId,
              durationMin: 15,
              intensity: 4,
              notes: "Rotate defenders every 3 reps",
            },
            {
              id: "b3",
              phase: "game",
              title: "7v7 — goal counts double after a regain",
              drillId: null,
              durationMin: 25,
              intensity: 4,
              notes: null,
            },
            {
              id: "b4",
              phase: "cool_down",
              title: "Stretch + reflection",
              drillId: null,
              durationMin: 8,
              intensity: 1,
              notes: null,
            },
          ],
        },
        omar,
      );
      made.push("1 plan");
    }

    if (rows("lineups") === 0) {
      const fm = formation("7-231");
      if (!fm) throw new Error("formation 7-231 not found");
      const starters = squad.slice(0, fm.slots.length);
      const captain = adam ?? starters[0];
      await studio.saveStudioLineup(
        {
          idempotencyKey: ctx.key("studio", "lineup", u10.id),
          title: "Saturday 7-a-side",
          teamId: u10.id,
          eventId: null,
          surfaceId: "football-7",
          sharedWithAthletes: true,
          formationId: fm.id,
          slots: fm.slots.map((s, i) => ({
            slotId: s.id,
            role: s.role,
            athleteId: starters[i]?.athleteId ?? null,
          })),
          bench: squad.slice(fm.slots.length, fm.slots.length + 5).map((a) => a.athleteId),
          captainId: captain?.athleteId ?? null,
          setPieces: [
            { kind: "corner_left", takerId: captain?.athleteId ?? null, boardId: null, note: null },
          ],
          notes: "Rotate the bench every 10 minutes.",
        },
        omar,
      );
      made.push("1 lineup");
    }

    // Omar's own variant of the 2-3-1, saved as an academy formation.
    if (rows("studio_formations") === 0) {
      const fm = formation("7-231");
      if (!fm) throw new Error("formation 7-231 not found");
      await studio.createStudioFormation(
        {
          idempotencyKey: ctx.key("studio", "formation", "231-wide"),
          sportKey: u10.sportKey,
          format: fm.format,
          name: "2-3-1 wide wingers",
          area: fm.area,
          phase: "attack",
          // The wide players push 10% further out than the library shape.
          slots: fm.slots.map((s) => ({
            ...s,
            lateral: round(s.lateral < 0.5 ? s.lateral * 0.9 : 1 - (1 - s.lateral) * 0.9, 3),
          })),
        },
        omar,
      );
      made.push("1 formation");
    }

    // Shots tagged on the event map at the squad's last training session.
    const map = sport(u10.sportKey).studio.eventMap;
    if (rows("map_events") === 0 && map) {
      const { items } = await scheduling.events(
        {
          from: new Date(ctx.now.getTime() - 30 * DAY).toISOString(),
          to: ctx.now.toISOString(),
        },
        omar,
      );
      const last = items
        .map((i) => i.event)
        .filter((e) => e.teamId === u10.id && Date.parse(e.endsAt) < ctx.now.getTime())
        .sort((x, y) => Date.parse(y.startsAt) - Date.parse(x.startsAt))[0];
      const kind = map.kinds[0];
      if (!last || !kind) throw new Error("no past U10 session (or event kind) to tag");
      const shooters = squad.slice(0, 4);
      for (const [i, a] of shooters.entries())
        await studio.tagMapEvent(
          {
            idempotencyKey: ctx.key("studio", "map", last.id, String(i)),
            teamId: u10.id,
            sessionId: last.id,
            athleteId: a.athleteId,
            kind: kind.key,
            from: { x: round(0.3 + jitter(a.athleteId, 7) * 0.4, 3), y: round(0.1 + i * 0.08, 3) },
            target: map.targets[i % Math.max(1, map.targets.length)]?.key ?? null,
            result: i % 2 === 0 ? "success" : "fail",
            t: (6 + i * 9) * 60_000,
            period: null,
          },
          omar,
        );
      made.push(`${shooters.length} event-map tags`);
    }
    return made.length ? made.join(", ") : null;
  });

  // --- studio: the academy rondo's diagram, two steps (the drill library's preview plays it) -------
  await block("studio diagram", async () => {
    // After the U10 board: the studio block seeds that board only while studio has no board at
    // all, and a drill diagram is a board too.
    if (!u10 || !(await studio.studioBoards({ teamId: u10.id }, omar)).boards.length) return null;
    const drills = (await studio.studioDrills({}, reem)).drills;
    if (drills.some((d) => d.boardId)) return null;
    const rondo = drills.find((d) => d.source === "academy" && d.sportKey === "football");
    if (!rondo) return null;
    await studio.saveStudioBoard(
      {
        idempotencyKey: ctx.key("studio", "drill-diagram", rondo.id),
        title: rondo.title,
        sportKey: rondo.sportKey,
        teamId: null,
        content: rondoDiagram(),
        sharedWithAthletes: false,
        drillId: rondo.id,
      },
      reem,
    );
    return "1 drill diagram (2 steps)";
  });

  // --- wearables: Footbar SANDBOX (Adam, football, Sara's consent) -------------------------------------
  await block("footbar", async () => {
    if (!adam) throw new Error("Adam (U10 Boys) not found");
    const rows = await wrb();
    let made = "";
    if (rows("connections") === 0 || rows("wearable_sessions") === 0) {
      const guardian = ctx.userId("sara@elite.academy");
      if (!guardian) throw new Error("sara@elite.academy has no user id");
      const r = await wearables.seedDemoFootbarSandbox({
        tenantId: ctx.tenantId,
        athleteId: adam.athleteId,
        guardianUserId: guardian,
        now: ctx.now.toISOString(),
      });
      made = `${r.sessionsImported} sessions`;
    }
    if (rows("epts_requests") === 0) {
      const list = (await wearables.wearableSessions({ athleteId: adam.athleteId }, omar)).sessions;
      const match = list.find((s) => s.activity === "match") ?? list[0];
      if (!match) throw new Error("no imported session to quote");
      await wearables.quoteEpts({ wearableSessionId: match.id }, omar);
      made = made ? `${made}, 1 EPTS quote` : "1 EPTS quote";
    }
    return made || null;
  });

  // --- Match Day (ACA-1919): the played league fixture's event log (competition), the players'
  // match and season numbers and milestones (development), the coach's report and a full-time
  // story draft (assistant). Fictional only: the squad is the demo world's athletes, no child is
  // named in the report or the story, the opponent is never named. Each writer checks its own rows.
  await block("match day", async () => {
    const md = await competition.seedDemoMatchDay(ctx.owner);
    if (!md.fixtureId) return null;
    const made: string[] = [];
    if (!md.alreadySeeded) made.push(`${md.events} match events`);
    const stats = await development.seedDemoMatchStats({
      tenantId: ctx.tenantId,
      fixtureId: md.fixtureId,
    });
    if (!md.alreadySeeded)
      made.push(`${stats.athletes} player rows, ${stats.milestones} milestones`);
    const ai = await assistant.seedDemoMatchDayAssistant(
      { fixtureId: md.fixtureId, match: md.match },
      ctx.owner,
    );
    const parts = Object.entries(ai).filter(([, v]) => v);
    if (parts.length) made.push(parts.map(([k]) => k).join(", "));
    return made.length ? made.join("; ") : null;
  });

  if (failures.length) throw new Error(failures.join("; "));
  return summary.length ? summary.join(" · ") : "already seeded";
};
