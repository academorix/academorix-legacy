import { asRecord, type ApiClient } from "../api/support/api-client";

/*
 * Spec 050 task 4.5 (Requirement 8.6 / 13): what the mobile journeys need from the seeded
 * backend, as API reads per persona account. `journeys.setup.ts` runs every check before the
 * contract specs (and before a Maestro run) and fails with the list of missing data, so an empty
 * screen is traced to the seed, not guessed at. Data comes from
 * services/platform/identity/tenancy/src/database/seeders/dev-seed-world.seeder.ts and the demo-world areas (demo-world-*.ts).
 */

export const JOURNEY_ACCOUNTS = {
  sara: "sara@elite.academy",
  lina: "lina@elite.academy",
  zain: "zain@student.elite.academy",
  maya: "maya@elite.academy",
  deletable: "rami@elite.academy",
} as const;

export type JourneyAccount = keyof typeof JOURNEY_ACCOUNTS;

/** How far ahead a journey run reaches: Lina's register must open within it (minutes). */
export const RUN_WINDOW_MINUTES = Number(process.env.MOBILE_RUN_WINDOW_MIN ?? 180);

/** Attendance opens 30 minutes before a session starts (services/academorix/attendance). */
const REGISTER_OPENS_MINUTES = 30;
const OPEN_INVOICE = new Set(["issued", "partially_paid", "overdue"]);
/** A placeholder title the seed must never produce (Requirement 13.2). */
const GENERIC_TITLE = /(^|\s)(Today's session|Training|Squad session|Session)$/i;

export interface SeedContext {
  client: ApiClient;
  /** `GET /identity/me` of the signed-in account. */
  me: Record<string, unknown>;
  now: Date;
  /** A client signed in as another seeded account (staff-only reads, e.g. attendance rates). */
  as: (email: string) => Promise<ApiClient>;
}

/** The journey athletes' head coaches: attendance rates are a staff read. */
const COACH_OF = { zain: "lina@elite.academy", maya: "daniel@elite.academy" } as const;

export interface SeedExpectation {
  account: JourneyAccount;
  /** The seed data a journey needs, as the failure names it. */
  needs: string;
  /** null when the data is there; otherwise what was found instead. */
  check: (ctx: SeedContext) => Promise<string | null>;
}

const list = (v: unknown): Record<string, unknown>[] =>
  Array.isArray(v) ? v.map((x) => asRecord(x)) : [];

async function read(client: ApiClient, path: string, query?: Record<string, string>) {
  const res = await client.get(path, query ? { query } : undefined);
  if (!res.ok) throw new Error(`GET ${path}: ${res.status} ${res.code ?? ""}`.trim());
  return asRecord(res.json);
}

/** A real person's name: two words or more, never the "Guardian" placeholder. */
export function isRealName(name: unknown): boolean {
  if (typeof name !== "string") return false;
  const words = name.trim().split(/\s+/);
  return words.length >= 2 && !words.includes("Guardian");
}

/**
 * The seed makes "today's sessions" when its step runs: they start 20 minutes after that moment and last an hour
 * (services/platform/identity/tenancy/src/database/seeders/dev-seed-world.seeder.ts, "soon"). The world is dumped and restored hours later, so the
 * wall clock at the check says nothing about the seed: train 12 restored it 76 minutes after the dump, 4 minutes
 * past the 80 minutes this window leaves, and failed at 04:17 with nothing wrong in the data.
 */
const SEED_TODAY_LEAD_MINUTES = 20;
const SEED_TODAY_MINUTES = 60;

/**
 * The time the seed made today's sessions, read from the sessions themselves (the events carry no creation time):
 * the earliest session of the seed's own shape (an hour long) that starts within a day of `now` either way, minus
 * the lead. Null when there is none, which is the one thing this check must still catch: a seed with no today
 * session at all. A world restored more than a day after its dump has none in range and fails, as it should.
 */
export function seedAnchor(
  events: { startsAt: string; endsAt: string }[],
  now: Date,
  spanHours = 24,
): Date | null {
  const span = spanHours * 3_600_000;
  const starts = events
    .filter((e) => Date.parse(e.endsAt) - Date.parse(e.startsAt) === SEED_TODAY_MINUTES * 60_000)
    .map((e) => Date.parse(e.startsAt))
    .filter((t) => Math.abs(t - now.getTime()) <= span)
    .sort((a, b) => a - b);
  return starts.length ? new Date(starts[0]! - SEED_TODAY_LEAD_MINUTES * 60_000) : null;
}

/**
 * Whether a session's register opens inside the run window and the session hasn't ended: the
 * coach journey takes attendance on it.
 */
export function registerOpensInWindow(
  event: { startsAt: string; endsAt: string },
  now: Date,
  windowMinutes = RUN_WINDOW_MINUTES,
): boolean {
  const opens = Date.parse(event.startsAt) - REGISTER_OPENS_MINUTES * 60_000;
  return (
    opens <= now.getTime() + windowMinutes * 60_000 && Date.parse(event.endsAt) > now.getTime()
  );
}

/** Open invoices the account itself pays (the family payment journey pays one of them). */
export function openInvoicesPaidBy(invoices: Record<string, unknown>[], userId: string): number {
  return invoices.filter(
    (i) => i.payerUserId === userId && typeof i.status === "string" && OPEN_INVOICE.has(i.status),
  ).length;
}

function athleteIdOf(me: Record<string, unknown>): string {
  if (typeof me.athleteId !== "string") throw new Error("the account is not linked to an athlete");
  return me.athleteId;
}

/** Progress the athlete journey shows: attendance, PBs, a card, two active goals, one achieved. */
function athleteProgress(account: "zain" | "maya"): SeedExpectation[] {
  return [
    {
      account,
      needs: "8 weeks of attendance (a rate over submitted registers)",
      check: async ({ me, as }) => {
        const coach = await as(COACH_OF[account]);
        const a = await read(coach, `/attendance/athletes/${athleteIdOf(me)}`);
        const counts = asRecord(a.counts);
        const marked = Number(counts.present ?? 0) + Number(counts.late ?? 0);
        return a.rate !== null && marked >= 8 ? null : `rate ${String(a.rate)}, ${marked} attended`;
      },
    },
    {
      account,
      // One PB per test in the squad's battery, from the seed's two testing sessions: the tennis
      // group is tested on the junior battery (sprint, spider drill), so Maya has two; Zain more.
      needs: "at least 2 personal bests",
      check: async ({ client, me }) => {
        const p = await read(client, `/development/athletes/${athleteIdOf(me)}/performance`);
        const n = list(p.personalBests).length;
        return n >= 2 ? null : `${n} personal bests`;
      },
    },
    {
      account,
      needs: "player-card ratings (an assessment)",
      check: async ({ client, me }) => {
        const r = await read(client, `/development/athletes/${athleteIdOf(me)}/assessments`);
        const n = list(r.assessments).length;
        return n >= 1 ? null : "no assessment";
      },
    },
    {
      account,
      needs: "2 active goals with check-ins and 1 achieved goal",
      check: async ({ client, me }) => {
        const g = await read(client, `/development/athletes/${athleteIdOf(me)}/goals`);
        const goals = [...list(g.current), ...list(g.past)];
        const checkedIn = goals.filter(
          (x) => x.status === "active" && Number(x.checkIns ?? 0) > 0,
        ).length;
        const achieved = goals.filter((x) => x.status === "achieved").length;
        return checkedIn >= 2 && achieved >= 1
          ? null
          : `${checkedIn} active goals with check-ins, ${achieved} achieved`;
      },
    },
  ];
}

export const SEED_EXPECTATIONS: readonly SeedExpectation[] = [
  {
    account: "sara",
    needs: "at least 2 open invoices Sara pays",
    check: async ({ client, me }) => {
      const userId = asRecord(me.user).id;
      const r = await read(client, "/commerce/family/invoices");
      const n = openInvoicesPaidBy(list(r.invoices), String(userId));
      return n >= 2 ? null : `${n} open invoices`;
    },
  },
  {
    account: "sara",
    needs: "named pickup people (first + last name, never 'Guardian') for each of Sara's children",
    check: async ({ client }) => {
      const children = list((await read(client, "/people/family")).children);
      if (!children.length) return "no children";
      const bad: string[] = [];
      for (const c of children) {
        const id = String(asRecord(c.athlete).id);
        const people = list((await read(client, `/safety/pickup-overview/${id}`)).people);
        const names = people.map((p) => p.name);
        if (!names.length) bad.push(`${id}: no pickup people`);
        for (const n of names) if (!isRealName(n)) bad.push(`${id}: "${String(n)}"`);
      }
      return bad.length ? bad.join("; ") : null;
    },
  },
  {
    account: "lina",
    needs: `a session today whose register opens within ${RUN_WINDOW_MINUTES} minutes of the seed's time, with a sport-specific title`,
    check: async ({ client, now }) => {
      // Read a day either way and judge from the seed's own time, not the wall clock (seedAnchor).
      const r = await read(client, "/events", {
        from: new Date(now.getTime() - 24 * 3_600_000).toISOString(),
        to: new Date(now.getTime() + 24 * 3_600_000).toISOString(),
      });
      const events = list(r.items).map((i) => asRecord(i.event));
      const times = events.map((e) => ({ startsAt: String(e.startsAt), endsAt: String(e.endsAt) }));
      const anchor = seedAnchor(times, now);
      if (!anchor) return `${events.length} sessions within a day, none of the seed's today shape`;
      const due = events.filter((e) =>
        registerOpensInWindow({ startsAt: String(e.startsAt), endsAt: String(e.endsAt) }, anchor),
      );
      if (!due.length) return `${events.length} sessions within a day, none opening in time`;
      const generic = due.filter((e) => GENERIC_TITLE.test(String(e.title)));
      return generic.length ? `generic titles: ${generic.map((e) => e.title).join(", ")}` : null;
    },
  },
  ...athleteProgress("zain"),
  ...athleteProgress("maya"),
  {
    account: "maya",
    needs: "an adult athlete (18+) with her own login",
    check: async ({ client, me }) => {
      const r = await read(client, `/development/athletes/${athleteIdOf(me)}/goals`);
      return Number(r.age) >= 18 ? null : `age ${String(r.age)}`;
    },
  },
  {
    account: "deletable",
    needs: "the deletable account (a family member with no children)",
    check: async ({ me }) => {
      const personas = Array.isArray(me.personas) ? me.personas : [];
      return personas.includes("family") ? null : `personas ${JSON.stringify(personas)}`;
    },
  },
];

/** The setup step's failure: one line per missing item, naming the account and the data. */
export function describeMissing(
  failures: readonly { account: JourneyAccount; needs: string; found: string }[],
): string {
  return [
    `The seed is missing data the mobile journeys need (${failures.length}):`,
    ...failures.map((f) => `- ${JOURNEY_ACCOUNTS[f.account]}: ${f.needs} — found ${f.found}`),
    "Re-seed: pnpm --filter @academorix/backend seed:dev (or packages/academorix/cli/src/core/scripts/deploy/seed-env.sh staging).",
  ].join("\n");
}
