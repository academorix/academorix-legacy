import { randomBytes } from "node:crypto";

import {
  asRecord,
  type ApiClient,
  type ApiResponse,
  type CallOptions,
  type Method,
} from "../support/api-client";
import type { Cleanup } from "../support/create";
import { expect, test } from "../support/fixtures";
import { record, type Severity } from "../support/findings";
import { PERSONA_KEYS, type PersonaKey } from "../support/personas";

/*
 * enrollment: placements (enrollments, rosters, eligibility, transfers) and the CRM funnel
 * (leads, registrations, waitlist + offers, trials). Per entity: lifecycle through every state
 * transition, role matrix, tenant isolation, idempotency and domain validation edges. Every
 * unexpected result goes to the findings report (record) AND fails the test (expect.soft).
 * Helpers are local to this file by design (shared helpers belong to the harness owner).
 * Tests share seeded teams, so they run in order in one worker.
 */
const SERVICE = "people";

// --- local helpers (same contract as people.spec.ts) --------------------------------------------

type Want = "2xx" | readonly number[];
const PUBLIC_ID = /\/[a-z]{2,6}_[0-9a-z]{20,}/g;
const pattern = (p: string): string => p.replace(/\?.*$/, "").replace(PUBLIC_ID, "/:id");
const rec = asRecord;
const arr = (v: unknown): Record<string, unknown>[] =>
  Array.isArray(v) ? v.map((x) => asRecord(x)) : [];
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const GHOST = (prefix: string): string => `${prefix}_00000000000000000000000000`;

function verdict(
  r: ApiResponse,
  persona: string,
  want: Want,
  what: string,
  sev: Severity = "wrong-status",
  request: { body?: unknown; query?: unknown } = {},
): ApiResponse {
  const good = want === "2xx" ? r.status >= 200 && r.status < 300 : want.includes(r.status);
  if (!good)
    record({
      severity: r.status >= 500 ? "5xx" : sev,
      check: "scenario",
      service: SERVICE,
      endpoint: `${r.method} ${pattern(r.path)}`,
      method: r.method,
      path: pattern(r.path),
      persona,
      summary: `${what}: expected ${want === "2xx" ? "2xx" : want.join("/")}, got ${r.status} ${r.code ?? ""}`,
      request,
      res: r,
    });
  expect
    .soft(
      good,
      `${what}: ${r.method} ${r.path} -> ${r.status} ${r.code ?? ""} ${r.message ?? ""} (expected ${want === "2xx" ? "2xx" : want.join("/")})`,
    )
    .toBe(true);
  return r;
}

async function step(
  c: ApiClient,
  persona: string,
  method: Method,
  path: string,
  want: Want,
  what: string,
  opts: CallOptions & { sev?: Severity } = {},
): Promise<ApiResponse> {
  const r = await c.call(method, path, opts);
  return verdict(r, persona, want, what, opts.sev, { body: opts.body, query: opts.query });
}

/** Like `step`, but stops the test when the call fails (later steps depend on it). */
async function must(
  c: ApiClient,
  persona: string,
  method: Method,
  path: string,
  want: Want,
  what: string,
  opts: CallOptions & { sev?: Severity } = {},
): Promise<ApiResponse> {
  const r = await step(c, persona, method, path, want, what, opts);
  const good = want === "2xx" ? r.ok : want.includes(r.status);
  if (!good)
    throw new Error(`${what}: ${method} ${path} -> ${r.status} ${r.code ?? ""} ${r.message ?? ""}`);
  return r;
}

function flag(r: ApiResponse, persona: string, sev: Severity, summary: string, ok: boolean): void {
  if (!ok)
    record({
      severity: sev,
      check: "scenario",
      service: SERVICE,
      endpoint: `${r.method} ${pattern(r.path)}`,
      method: r.method,
      path: pattern(r.path),
      persona,
      summary,
      request: {},
      res: r,
    });
  expect.soft(ok, `${summary} (${r.method} ${r.path})`).toBe(true);
}

/** Run `call` as every persona in `who`; allowed ones must get 2xx, the rest 403/404. */
async function matrix(
  as: (p: PersonaKey) => Promise<ApiClient>,
  allowed: readonly PersonaKey[],
  what: string,
  call: (c: ApiClient, p: PersonaKey) => Promise<ApiResponse>,
  onOk?: (r: ApiResponse, p: PersonaKey) => void | Promise<void>,
  who: readonly PersonaKey[] = PERSONA_KEYS,
): Promise<void> {
  for (const p of who) {
    const r = await call(await as(p), p);
    const isAllowed = allowed.includes(p);
    verdict(r, p, isAllowed ? "2xx" : [403, 404], `${what} as ${p}`);
    if (isAllowed && r.ok) await onOk?.(r, p);
  }
}

const alpha = (n = 8): string =>
  Array.from(randomBytes(n), (b) => String.fromCharCode(97 + (b % 26))).join("");
const hex = (n = 4): string => randomBytes(n).toString("hex");
const YEAR = new Date().getUTCFullYear();
const ymd = (d: Date): string => d.toISOString().slice(0, 10);
const daysFromNow = (n: number): string => ymd(new Date(Date.now() + n * 86_400_000));
const hoursFromNow = (n: number): string => new Date(Date.now() + n * 3_600_000).toISOString();
const phone = (): string => `+97150${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;

// personas by permission (packages/figentra/iam/src/academorix/roles.ts)
const ENROLLERS: readonly PersonaKey[] = ["owner", "admin", "frontDesk"]; // athletes.enroll / create
const CRM: readonly PersonaKey[] = ["owner", "admin", "branchManager", "frontDesk"]; // leads.* / waitlist.manage
const NOT_CRM = PERSONA_KEYS.filter((p) => !CRM.includes(p));
const NOT_ENROLLERS = PERSONA_KEYS.filter((p) => !ENROLLERS.includes(p));

// --- seed discovery -----------------------------------------------------------------------------

interface Team {
  id: string;
  name: string;
  sportKey: string;
  capacity: number;
  enrolled: number;
  free: number;
  jerseys: Set<number>;
}

async function rosterTeams(owner: ApiClient): Promise<Team[]> {
  const r = await owner.get("/people/rosters");
  return arr(rec(r.json).teams).map((t) => {
    const players = arr(t.players);
    const capacity = Number(t.capacity);
    return {
      id: str(t.teamId),
      name: str(t.name),
      sportKey: str(t.sportKey),
      capacity,
      enrolled: players.length,
      free: capacity - players.length,
      jerseys: new Set(players.map((p) => Number(p.jerseyNumber)).filter(Number.isFinite)),
    };
  });
}

const AGES = [9, 10, 11, 8, 12, 13, 7, 14, 15, 6, 16, 17, 5];
const dobCache = new Map<string, string | null>();

/** A date of birth the team accepts, found through the eligibility preview (no domain guessing). */
async function fitDob(owner: ApiClient, teamId: string): Promise<string | null> {
  if (dobCache.has(teamId)) return dobCache.get(teamId) ?? null;
  let found: string | null = null;
  for (const age of AGES) {
    const dob = `${YEAR - age}-06-15`;
    const r = await owner.post("/people/eligibility-preview", { teamId, dateOfBirth: dob });
    if (r.ok && rec(r.json).enrollmentBlockedReason == null) {
      found = dob;
      break;
    }
  }
  dobCache.set(teamId, found);
  return found;
}

/** Teams with at least `minFree` places that accept a child, best-staffed first. */
async function enrollableTeams(
  owner: ApiClient,
  minFree: number,
  n = 3,
): Promise<{ team: Team; dob: string }[]> {
  const teams = (await rosterTeams(owner))
    .filter((t) => t.free >= minFree)
    .sort((a, b) => b.free - a.free);
  const out: { team: Team; dob: string }[] = [];
  for (const team of teams) {
    const dob = await fitDob(owner, team.id);
    if (dob) out.push({ team, dob });
    if (out.length >= n) break;
  }
  return out;
}

/** A full team (no free place, nothing offered), if the seed has one. */
async function fullTeam(owner: ApiClient): Promise<Team | null> {
  const r = await owner.get("/people/waitlist");
  for (const row of arr(rec(r.json).teams)) {
    if (Number(row.free) === 0 && Number(row.openOffers) === 0) {
      const t = rec(row.team);
      return {
        id: str(t.id),
        name: str(t.name),
        sportKey: str(t.sportKey),
        capacity: Number(row.capacity),
        enrolled: Number(row.enrolled),
        free: 0,
        jerseys: new Set(),
      };
    }
  }
  return null;
}

const freeJersey = (t: Team): number => {
  for (let i = 0; i < 200; i++) {
    const n = 40 + Math.floor(Math.random() * 59);
    if (!t.jerseys.has(n)) {
      t.jerseys.add(n);
      return n;
    }
  }
  return 99;
};

// --- record makers ------------------------------------------------------------------------------

interface Child {
  id: string;
  firstName: string;
  lastName: string;
  dob: string;
  guardianUserId: string;
  guardianEmail: string;
}

async function makeChild(
  c: ApiClient,
  cleanup: Cleanup,
  dob: string,
  enrollment: { teamId: string; jerseyNumber?: number | null } | null = null,
  persona = "owner",
): Promise<Child & { res: ApiResponse }> {
  const lastName = `Sentinel${alpha()}`;
  const firstName = `Zed${alpha()}`;
  const guardianEmail = `e2e-${hex()}@e2e.invalid`;
  const body = {
    athlete: { firstName, lastName, dateOfBirth: dob, gender: "male" },
    guardians: [
      {
        firstName: `Gia${alpha(5)}`,
        lastName,
        email: guardianEmail,
        phone: phone(),
        relationship: "mother",
        isPrimary: true,
      },
    ],
    documents: [],
    enrollment,
    membership: null,
  };
  const res = await must(c, persona, "POST", "/people/athletes", "2xx", "create child", { body });
  const j = rec(res.json);
  const id = str(rec(j.athlete).id);
  cleanup.add(`archive ${id}`, () =>
    c.post("/people/archive/athletes", { ids: [id], reason: "e2e cleanup" }),
  );
  return {
    id,
    firstName,
    lastName,
    dob,
    guardianUserId: str(arr(j.guardians)[0]?.userId),
    guardianEmail,
    res,
  };
}

async function enrollNow(
  owner: ApiClient,
  cleanup: Cleanup,
  athleteId: string,
  team: Team,
  over: Record<string, unknown> = {},
): Promise<Record<string, unknown>> {
  const r = await must(owner, "owner", "POST", "/people/enrollments", "2xx", "enroll", {
    body: {
      athleteId,
      teamId: team.id,
      squadRole: "player",
      jerseyNumber: freeJersey(team),
      ...over,
    },
  });
  const e = rec(r.json);
  cleanup.add(`end enrollment ${str(e.id)}`, () =>
    owner.put(`/people/enrollments/${str(e.id)}/end`, { reason: "other" }),
  );
  return e;
}

async function makeLead(
  owner: ApiClient,
  cleanup: Cleanup,
  over: Record<string, unknown> = {},
): Promise<{ id: string; lastName: string; email: string; res: ApiResponse }> {
  const lastName = `Sentinel${alpha()}`;
  const email = `e2e-${hex()}@e2e.invalid`;
  const body = {
    source: "walk_in",
    contact: { firstName: `Lia${alpha(5)}`, lastName, email, phone: phone() },
    child: { firstName: `Kid${alpha(5)}`, dateOfBirth: `${YEAR - 9}-04-04` },
    marketingConsent: false,
    ...over,
  };
  const res = await must(owner, "owner", "POST", "/people/leads", "2xx", "create lead", { body });
  const id = str(rec(res.json).id);
  expect(id, "lead id").toMatch(/^led_/);
  cleanup.add(`lose lead ${id}`, () =>
    owner.put(`/people/leads/${id}/stage`, { to: "lost", lostReason: "other" }),
  );
  return { id, lastName: str(rec(rec(body.contact as object)).lastName), email, res };
}

const regBody = (sportKey: string, dob: string, over: Record<string, unknown> = {}) => ({
  child: {
    firstName: `Zed${alpha()}`,
    lastName: `Sentinel${alpha()}`,
    dateOfBirth: dob,
    gender: "female",
  },
  guardian: {
    firstName: `Gia${alpha(5)}`,
    lastName: `Sentinel${alpha(4)}`,
    email: `e2e-${hex()}@e2e.invalid`,
    phone: phone(),
  },
  sportKey,
  marketingConsent: false,
  ...over,
});

const ids = (r: ApiResponse, listKey: string, idKey = "id"): string[] =>
  arr(rec(r.json)[listKey]).map((x) => str(x[idKey]));

// ===============================================================================================
test.describe("enrollment", () => {
  test.describe.configure({ mode: "default" });

  // --- placements: enrollments --------------------------------------------------------------------
  test("enrollments: enroll, rosters, duplicate / jersey / age rules, end", async ({
    as,
    cleanup,
  }) => {
    const owner = await as("owner");
    const picks = await enrollableTeams(owner, 4, 1);
    test.skip(picks.length === 0, "no seeded team with free places that accepts a child");
    const { team, dob } = picks[0]!;
    const c1 = await makeChild(owner, cleanup, dob);
    const c2 = await makeChild(owner, cleanup, dob);
    const j1 = freeJersey(team);

    const e = await must(owner, "owner", "POST", "/people/enrollments", "2xx", "enroll", {
      body: { athleteId: c1.id, teamId: team.id, squadRole: "player", jerseyNumber: j1 },
    });
    const en = rec(e.json);
    cleanup.add("end enrollment", () =>
      owner.put(`/people/enrollments/${str(en.id)}/end`, { reason: "other" }),
    );
    expect(str(en.id)).toMatch(/^enr_/);
    expect(en.athleteId).toBe(c1.id);
    expect(en.teamId).toBe(team.id);
    expect(en.jerseyNumber).toBe(j1);
    expect(en.endedOn ?? null).toBeNull();
    expect(str(en.startedOn)).toBe(ymd(new Date()));

    // visible: athlete detail, team roster, rosters board
    const detail = rec((await owner.get(`/people/athletes/${c1.id}`)).json);
    expect(arr(detail.enrollments).map((x) => x.id)).toContain(en.id);
    const roster = await must(
      owner,
      "owner",
      "GET",
      `/people/teams/${team.id}/roster`,
      "2xx",
      "team roster",
    );
    expect(arr(rec(roster.json).entries).map((x) => rec(x.athlete).id)).toContain(c1.id);
    const board = arr(rec((await owner.get("/people/rosters")).json).teams).find(
      (t) => t.teamId === team.id,
    );
    expect(arr(board?.players).map((p) => p.athleteId)).toContain(c1.id);
    const inList = await owner.get("/people/athletes", {
      query: { teamId: team.id, q: c1.lastName },
    });
    expect(
      arr(rec(inList.json).items).map((x) => rec(x.athlete).id),
      "list filter teamId",
    ).toContain(c1.id);

    // rules
    verdict(
      await owner.post("/people/enrollments", { athleteId: c1.id, teamId: team.id }),
      "owner",
      [412],
      "enrol twice on the same team",
    );
    verdict(
      await owner.post("/people/enrollments", {
        athleteId: c2.id,
        teamId: team.id,
        jerseyNumber: j1,
      }),
      "owner",
      [412],
      "jersey already taken",
    );
    for (const n of [100, -1])
      verdict(
        await owner.post("/people/enrollments", {
          athleteId: c2.id,
          teamId: team.id,
          jerseyNumber: n,
        }),
        "owner",
        [400, 412],
        `jersey ${n}`,
      );
    verdict(
      await owner.post("/people/enrollments", {
        athleteId: c2.id,
        teamId: team.id,
        squadRole: "king",
      }),
      "owner",
      [400],
      "unknown squad role",
    );
    verdict(
      await owner.post("/people/enrollments", {
        athleteId: c2.id,
        teamId: team.id,
        startedOn: "yesterday",
      }),
      "owner",
      [400],
      "startedOn is not a date",
    );
    verdict(
      await owner.post("/people/enrollments", { athleteId: c2.id, teamId: GHOST("tea") }),
      "owner",
      [404],
      "unknown team",
    );
    verdict(
      await owner.post("/people/enrollments", { athleteId: GHOST("ath"), teamId: team.id }),
      "owner",
      [404],
      "unknown athlete",
    );
    verdict(
      await owner.post("/people/enrollments", { athleteId: team.id, teamId: c2.id }),
      "owner",
      [400, 404],
      "ids of the wrong prefix",
    );
    verdict(
      await owner.post("/people/enrollments", { teamId: team.id }),
      "owner",
      [400],
      "missing athlete",
    );
    verdict(
      await owner.call("POST", "/people/enrollments", { rawBody: "[" }),
      "owner",
      [400],
      "malformed json",
    );

    // age: a child outside the age group is refused, only the owner / admin can override
    let outside: string | null = null;
    for (const age of [3, 4, 20, 30]) {
      const p = await owner.post("/people/eligibility-preview", {
        teamId: team.id,
        dateOfBirth: `${YEAR - age}-06-15`,
      });
      if (p.ok && rec(p.json).canOverrideAge === true) {
        outside = `${YEAR - age}-06-15`;
        break;
      }
    }
    if (outside) {
      const off = await makeChild(owner, cleanup, outside);
      verdict(
        await owner.post("/people/enrollments", { athleteId: off.id, teamId: team.id }),
        "owner",
        [412],
        "outside the age group",
      );
      verdict(
        await (
          await as("frontDesk")
        ).post("/people/enrollments", { athleteId: off.id, teamId: team.id, ageOverride: true }),
        "frontDesk",
        [403],
        "front desk can't override the age group",
      );
      const ov = await must(
        owner,
        "owner",
        "POST",
        "/people/enrollments",
        "2xx",
        "owner overrides the age group",
        {
          body: {
            athleteId: off.id,
            teamId: team.id,
            ageOverride: true,
            jerseyNumber: freeJersey(team),
          },
        },
      );
      cleanup.add("end override enrollment", () =>
        owner.put(`/people/enrollments/${str(rec(ov.json).id)}/end`, { reason: "other" }),
      );
    }

    // an archived athlete can't be enrolled
    await owner.post("/people/archive/athletes", { ids: [c2.id], reason: "e2e" });
    verdict(
      await owner.post("/people/enrollments", { athleteId: c2.id, teamId: team.id }),
      "owner",
      [412],
      "enrol an archived athlete",
    );
    await owner.put(`/people/athletes/${c2.id}/status`, { action: "reactivate" });

    // ending
    const end = (body: unknown, c = owner) => c.put(`/people/enrollments/${str(en.id)}/end`, body);
    verdict(await end({ reason: "transfer" }), "owner", [400], "transfers have their own flow");
    verdict(await end({ reason: "bogus" }), "owner", [400], "unknown end reason");
    verdict(await end({}), "owner", [400], "reason is required");
    verdict(
      await end({ reason: "left", endedOn: "2001-01-01" }),
      "owner",
      [412],
      "ends before it started",
    );
    verdict(
      await end({ reason: "left", endedOn: "nope" }),
      "owner",
      [412, 400],
      "end date is not a date",
    );
    for (const p of NOT_ENROLLERS)
      verdict(await end({ reason: "left" }, await as(p)), p, [403, 404], `end as ${p}`);
    expect(
      rec((await owner.get(`/people/athletes/${c1.id}`)).json).enrollments,
      "denied personas ended nothing",
    ).toEqual(detail.enrollments);
    const ended = await must(
      owner,
      "owner",
      "PUT",
      `/people/enrollments/${str(en.id)}/end`,
      "2xx",
      "end",
      { body: { reason: "left" } },
    );
    expect(rec(ended.json).endedOn).toBe(ymd(new Date()));
    expect(rec(ended.json).endReason).toBe("left");
    verdict(await end({ reason: "left" }), "owner", [412], "end twice");
    const after = await owner.get(`/people/teams/${team.id}/roster`);
    expect(
      arr(rec(after.json).entries).map((x) => rec(x.athlete).id),
      "left the roster",
    ).not.toContain(c1.id);

    // a child can be created straight into a team
    const j3 = freeJersey(team);
    const c3 = await makeChild(owner, cleanup, dob, { teamId: team.id, jerseyNumber: j3 });
    const placed = rec(rec(c3.res.json).enrollment);
    expect(placed.teamId).toBe(team.id);
    expect(placed.jerseyNumber).toBe(j3);
    cleanup.add("end c3", () =>
      owner.put(`/people/enrollments/${str(placed.id)}/end`, { reason: "other" }),
    );

    // a full team refuses (if the seed has one)
    const full = await fullTeam(owner);
    if (full) {
      const fdob = await fitDob(owner, full.id);
      if (fdob) {
        const kid = await makeChild(owner, cleanup, fdob);
        verdict(
          await owner.post("/people/enrollments", { athleteId: kid.id, teamId: full.id }),
          "owner",
          [412],
          "enrol on a full team",
        );
      }
    } else
      test.info().annotations.push({
        type: "gap",
        description: "no full team in the seed: capacity refusal not exercised",
      });
  });

  test("enrollments: role matrix, isolation and idempotency", async ({ as, tenantB, cleanup }) => {
    const owner = await as("owner");
    const picks = await enrollableTeams(owner, 6, 1);
    test.skip(picks.length === 0, "no seeded team with free places that accepts a child");
    const { team, dob } = picks[0]!;

    for (const p of ENROLLERS) {
      const kid = await makeChild(await as(p), cleanup, dob, null, p);
      const r = await step(await as(p), p, "POST", "/people/enrollments", "2xx", `enroll as ${p}`, {
        body: { athleteId: kid.id, teamId: team.id, jerseyNumber: freeJersey(team) },
      });
      if (r.ok)
        cleanup.add("end", () =>
          owner.put(`/people/enrollments/${str(rec(r.json).id)}/end`, { reason: "other" }),
        );
    }
    const target = await makeChild(owner, cleanup, dob);
    for (const p of NOT_ENROLLERS)
      verdict(
        await (await as(p)).post("/people/enrollments", { athleteId: target.id, teamId: team.id }),
        p,
        [403, 404],
        `enroll as ${p}`,
      );
    expect(
      arr(rec((await owner.get(`/people/athletes/${target.id}`)).json).enrollments),
      "nobody else enrolled the child",
    ).toHaveLength(0);
    for (const p of PERSONA_KEYS) {
      const own = ["coach", "guardian", "athlete"].includes(p);
      verdict(
        await (
          await as(p)
        ).post("/people/eligibility-preview", { teamId: team.id, dateOfBirth: dob }),
        p,
        own ? [200, 403, 404] : "2xx",
        `eligibility preview as ${p}`,
      );
    }

    // idempotency: the same key twice is one enrollment
    const key = `e2e-${hex(8)}`;
    const body = { athleteId: target.id, teamId: team.id, jerseyNumber: freeJersey(team) };
    const a = await must(owner, "owner", "POST", "/people/enrollments", "2xx", "enroll #1", {
      body,
      idempotencyKey: key,
    });
    cleanup.add("end", () =>
      owner.put(`/people/enrollments/${str(rec(a.json).id)}/end`, { reason: "other" }),
    );
    const b = await step(owner, "owner", "POST", "/people/enrollments", "2xx", "enroll replay", {
      body,
      idempotencyKey: key,
    });
    expect(rec(b.json).id).toBe(rec(a.json).id);
    expect(
      arr(rec((await owner.get(`/people/athletes/${target.id}`)).json).enrollments).filter(
        (e) => !e.endedOn,
      ),
    ).toHaveLength(1);
    verdict(
      await owner.post("/people/enrollments", body, { idempotencyKey: false }),
      "owner",
      [400],
      "missing Idempotency-Key",
    );

    // tenant B
    const enrollmentId = str(rec(a.json).id);
    verdict(
      await tenantB.post("/people/enrollments", { athleteId: target.id, teamId: team.id }),
      "tenantB",
      [404],
      "B enrols A's athlete on A's team",
      "isolation",
    );
    verdict(
      await tenantB.put(`/people/enrollments/${enrollmentId}/end`, { reason: "left" }),
      "tenantB",
      [404],
      "B ends A's enrollment",
      "isolation",
    );
    verdict(
      await tenantB.get(`/people/teams/${team.id}/roster`),
      "tenantB",
      [404],
      "B reads A's team roster",
      "isolation",
    );
    verdict(
      await tenantB.post("/people/rosters/entries", { teamId: team.id, athleteId: target.id }),
      "tenantB",
      [404],
      "B adds to A's roster",
      "isolation",
    );
    verdict(
      await tenantB.patch(`/people/rosters/entries/${enrollmentId}`, {
        jerseyNumber: 77,
        position: null,
        squadRole: "captain",
      }),
      "tenantB",
      [404],
      "B edits A's roster entry",
      "isolation",
    );
    verdict(
      await tenantB.post("/people/eligibility-preview", { teamId: team.id, dateOfBirth: dob }),
      "tenantB",
      [404],
      "B previews A's team",
      "isolation",
    );
    const bBoard = await tenantB.get("/people/rosters");
    flag(
      bBoard,
      "tenantB",
      "isolation",
      "B's rosters board lists A's team",
      !bBoard.text.includes(team.id),
    );
    expect(
      arr(rec((await owner.get(`/people/athletes/${target.id}`)).json).enrollments).filter(
        (e) => !e.endedOn,
      ),
      "A's enrollment untouched",
    ).toHaveLength(1);
  });

  test("rosters: add, edit shirt number / position / role, end", async ({ as, cleanup }) => {
    const owner = await as("owner");
    const picks = await enrollableTeams(owner, 5, 1);
    test.skip(picks.length === 0, "no seeded team with free places that accepts a child");
    const { team, dob } = picks[0]!;
    const c1 = await makeChild(owner, cleanup, dob);
    const c2 = await makeChild(owner, cleanup, dob);
    const j1 = freeJersey(team);
    const j2 = freeJersey(team);

    const add = await must(
      owner,
      "owner",
      "POST",
      "/people/rosters/entries",
      "2xx",
      "add to the roster",
      { body: { teamId: team.id, athleteId: c1.id, jerseyNumber: j1, squadRole: "player" } },
    );
    const mine = arr(rec(add.json).players).find((p) => p.athleteId === c1.id);
    expect(mine, "the athlete is on the roster").toBeTruthy();
    const enrollmentId = str(mine?.enrollmentId);
    cleanup.add("end", () =>
      owner.put(`/people/enrollments/${enrollmentId}/end`, { reason: "other" }),
    );
    expect(mine?.jerseyNumber).toBe(j1);
    const second = await must(
      owner,
      "owner",
      "POST",
      "/people/rosters/entries",
      "2xx",
      "add a second",
      { body: { teamId: team.id, athleteId: c2.id, jerseyNumber: j2 } },
    );
    const e2 = str(arr(rec(second.json).players).find((p) => p.athleteId === c2.id)?.enrollmentId);
    cleanup.add("end", () => owner.put(`/people/enrollments/${e2}/end`, { reason: "other" }));

    verdict(
      await owner.post("/people/rosters/entries", { teamId: team.id, athleteId: c1.id }),
      "owner",
      [412],
      "add twice",
    );
    verdict(
      await owner.patch(`/people/rosters/entries/${enrollmentId}`, {
        jerseyNumber: j2,
        position: null,
        squadRole: "player",
      }),
      "owner",
      [412],
      "shirt number taken by a team-mate",
    );
    verdict(
      await owner.patch(`/people/rosters/entries/${enrollmentId}`, {
        jerseyNumber: 100,
        position: null,
        squadRole: "player",
      }),
      "owner",
      [400, 412],
      "shirt number 100",
    );
    verdict(
      await owner.patch(`/people/rosters/entries/${enrollmentId}`, {
        jerseyNumber: 5,
        position: "Goalie of doom",
        squadRole: "player",
      }),
      "owner",
      [400],
      "unknown position",
    );
    verdict(
      await owner.patch(`/people/rosters/entries/${enrollmentId}`, {
        jerseyNumber: 5,
        position: null,
        squadRole: "king",
      }),
      "owner",
      [400],
      "unknown squad role",
    );
    verdict(
      await owner.patch(`/people/rosters/entries/${GHOST("enr")}`, {
        jerseyNumber: 5,
        position: null,
        squadRole: "player",
      }),
      "owner",
      [404],
      "unknown entry",
    );
    const j3 = freeJersey(team);
    const upd = await must(
      owner,
      "owner",
      "PATCH",
      `/people/rosters/entries/${enrollmentId}`,
      "2xx",
      "edit the entry",
      { body: { jerseyNumber: j3, position: null, squadRole: "captain" } },
    );
    const row = arr(rec(upd.json).players).find((p) => p.enrollmentId === enrollmentId);
    expect(row?.jerseyNumber).toBe(j3);
    expect(row?.squadRole).toBe("captain");

    // roles: rosters follow athletes.enroll for writes, teams.view for reads
    for (const p of NOT_ENROLLERS) {
      verdict(
        await (await as(p)).post("/people/rosters/entries", { teamId: team.id, athleteId: c1.id }),
        p,
        [403, 404],
        `add to roster as ${p}`,
      );
      verdict(
        await (
          await as(p)
        ).patch(`/people/rosters/entries/${enrollmentId}`, {
          jerseyNumber: 5,
          position: null,
          squadRole: "player",
        }),
        p,
        [403, 404],
        `edit roster entry as ${p}`,
      );
      verdict(
        await (await as(p)).put(`/people/rosters/entries/${enrollmentId}/end`, { reason: "left" }),
        p,
        [403, 404],
        `end roster entry as ${p}`,
      );
    }
    for (const p of PERSONA_KEYS)
      verdict(
        await (await as(p)).get("/people/rosters"),
        p,
        p === "athlete" || p === "guardian" ? [200, 403, 404] : "2xx",
        `rosters board as ${p}`,
      );

    verdict(
      await owner.put(`/people/rosters/entries/${enrollmentId}/end`, {}),
      "owner",
      [400],
      "end needs a reason",
    );
    const gone = await must(
      owner,
      "owner",
      "PUT",
      `/people/rosters/entries/${enrollmentId}/end`,
      "2xx",
      "end",
      { body: { reason: "removed", note: "e2e" } },
    );
    expect(arr(rec(gone.json).players).map((p) => p.enrollmentId)).not.toContain(enrollmentId);
    verdict(
      await owner.put(`/people/rosters/entries/${enrollmentId}/end`, { reason: "removed" }),
      "owner",
      [412],
      "end twice",
    );
    verdict(
      await owner.get("/people/rosters", { query: { seasonId: GHOST("ssn") } }),
      "owner",
      [200, 400, 404],
      "unknown season",
    );
  });

  test("eligibility preview: edges", async ({ as }) => {
    const owner = await as("owner");
    const teams = await rosterTeams(owner);
    test.skip(teams.length === 0, "no teams in the seed");
    const t = teams[0]!;
    const ok = await must(owner, "owner", "POST", "/people/eligibility-preview", "2xx", "preview", {
      body: { teamId: t.id, dateOfBirth: `${YEAR - 10}-06-15` },
    });
    const j = rec(ok.json);
    expect(rec(j.team).id).toBe(t.id);
    expect(typeof rec(j.result).status).toBe("string");
    expect(Array.isArray(rec(j.result).checks)).toBe(true);
    expect(typeof j.ageGroupForDob).toBe("string");
    verdict(
      await owner.post("/people/eligibility-preview", { teamId: t.id }),
      "owner",
      [400],
      "no dob and no athlete",
    );
    verdict(
      await owner.post("/people/eligibility-preview", { teamId: t.id, dateOfBirth: "last year" }),
      "owner",
      [400],
      "dob is not a date",
    );
    verdict(
      await owner.post("/people/eligibility-preview", {
        teamId: GHOST("tea"),
        dateOfBirth: "2015-01-01",
      }),
      "owner",
      [404],
      "unknown team",
    );
    verdict(
      await owner.post("/people/eligibility-preview", { teamId: t.id, athleteId: GHOST("ath") }),
      "owner",
      [404],
      "unknown athlete",
    );
    verdict(
      await owner.post("/people/eligibility-preview", {
        teamId: "nope",
        dateOfBirth: "2015-01-01",
      }),
      "owner",
      [400, 404],
      "malformed team id",
    );
    verdict(
      await owner.post("/people/eligibility-preview", {
        teamId: t.id,
        dateOfBirth: "2015-01-01",
        documents: [{ type: "passport", expiresOn: "2001-01-01" }],
      }),
      "owner",
      "2xx",
      "draft documents are weighed",
    );
    verdict(
      await owner.post("/people/eligibility-preview", {
        teamId: t.id,
        dateOfBirth: "2015-01-01",
        documents: "x",
      }),
      "owner",
      [400],
      "documents must be a list",
    );
  });

  // --- placements: transfers ----------------------------------------------------------------------
  test("transfers: preview, request, every decision, completion, validation, isolation", async ({
    as,
    tenantB,
    cleanup,
  }) => {
    const owner = await as("owner");
    const front = await as("frontDesk");
    const picks = await enrollableTeams(owner, 6, 4);
    test.skip(picks.length < 1, "no seeded team that accepts a child");
    const from = picks[0]!;
    const others = (await rosterTeams(owner)).filter(
      (t) => t.id !== from.team.id && t.sportKey === from.team.sportKey && t.free >= 3,
    );
    test.skip(others.length === 0, "no second team of the same sport with free places");

    const enrolled = async (note: string) => {
      const kid = await makeChild(owner, cleanup, from.dob);
      const e = await enrollNow(owner, cleanup, kid.id, from.team);
      return { kid, enrollmentId: str(e.id), note };
    };
    const today = ymd(new Date());
    // find a target the preview accepts
    const probe = await enrolled("probe");
    let to: Team | null = null;
    for (const cand of others) {
      const pv = await owner.get("/people/transfer-preview", {
        query: { enrollmentId: probe.enrollmentId, toTeamId: cand.id, effectiveOn: today },
      });
      verdict(pv, "owner", "2xx", "transfer preview");
      if (pv.ok && rec(pv.json).blockedReason == null) {
        to = cand;
        const j = rec(pv.json);
        expect(["team", "branch"]).toContain(j.kind);
        expect(rec(rec(j.from).team).id).toBe(from.team.id);
        expect(rec(rec(j.to).team).id).toBe(cand.id);
        expect(j.canRequest).toBe(true);
        break;
      }
    }
    test.skip(!to, "no target team accepts a transfer in the seed");
    const target = to!;
    const reqT = (
      enrollmentId: string,
      over: Record<string, unknown> = {},
      c = owner,
      key?: string,
    ) =>
      c.post(
        "/people/transfers",
        { enrollmentId, toTeamId: target.id, effectiveOn: today, reason: "e2e move", ...over },
        key ? { idempotencyKey: key } : undefined,
      );

    // preview and request validation
    verdict(
      await owner.get("/people/transfer-preview", {
        query: { enrollmentId: probe.enrollmentId, toTeamId: from.team.id, effectiveOn: today },
      }),
      "owner",
      "2xx",
      "preview to the same team answers with a blocker",
    );
    expect(
      rec(
        (
          await owner.get("/people/transfer-preview", {
            query: { enrollmentId: probe.enrollmentId, toTeamId: from.team.id, effectiveOn: today },
          })
        ).json,
      ).blockedReason,
      "same team is blocked",
    ).toBeTruthy();
    verdict(
      await owner.get("/people/transfer-preview", {
        query: { enrollmentId: probe.enrollmentId, toTeamId: target.id },
      }),
      "owner",
      [400],
      "preview needs effectiveOn",
    );
    verdict(
      await owner.get("/people/transfer-preview", {
        query: { enrollmentId: GHOST("enr"), toTeamId: target.id, effectiveOn: today },
      }),
      "owner",
      [404],
      "preview of an unknown enrollment",
    );
    verdict(await reqT(probe.enrollmentId, { reason: "" }), "owner", [412], "reason is required");
    verdict(
      await reqT(probe.enrollmentId, { reason: "r".repeat(201) }),
      "owner",
      [412],
      "reason over 200 characters",
    );
    verdict(
      await reqT(probe.enrollmentId, { effectiveOn: "soon" }),
      "owner",
      [412, 400],
      "effective date is not a date",
    );
    verdict(
      await reqT(probe.enrollmentId, { effectiveOn: "2001-01-01" }),
      "owner",
      [412],
      "effective before the enrollment started",
    );
    verdict(
      await reqT(probe.enrollmentId, { toTeamId: from.team.id }),
      "owner",
      [412],
      "transfer to the same team",
    );
    verdict(
      await reqT(probe.enrollmentId, { toTeamId: GHOST("tea") }),
      "owner",
      [404],
      "unknown target team",
    );
    verdict(await reqT(GHOST("enr")), "owner", [404], "unknown enrollment");
    verdict(
      await owner.post("/people/transfers", {
        enrollmentId: probe.enrollmentId,
        effectiveOn: today,
        reason: "x",
      }),
      "owner",
      [400],
      "missing target team",
    );
    for (const p of ["finance", "coach", "medical", "guardian", "athlete"] as const)
      verdict(
        await reqT(probe.enrollmentId, {}, await as(p)),
        p,
        [403, 404],
        `request a transfer as ${p}`,
      );

    // 1. requested by front desk, cancelled by the requester; an approver can't cancel what's closed
    const t1 = await enrolled("cancel");
    const r1 = await must(
      front,
      "frontDesk",
      "POST",
      "/people/transfers",
      "2xx",
      "request as front desk",
      {
        body: {
          enrollmentId: t1.enrollmentId,
          toTeamId: target.id,
          effectiveOn: today,
          reason: "e2e cancel",
        },
      },
    );
    const id1 = str(rec(r1.json).id);
    expect(id1).toMatch(/^trf_/);
    expect(rec(r1.json).status).toBe("requested");
    expect(["team", "branch"]).toContain(rec(r1.json).kind);
    expect(rec(r1.json).athleteId).toBe(t1.kid.id);
    const open = await owner.get("/people/transfers", { query: { status: "requested" } });
    expect(ids(open, "transfers")).toContain(id1);
    expect(
      ids(await owner.get("/people/transfers", { query: { athleteId: t1.kid.id } }), "transfers"),
    ).toEqual([id1]);
    expect(
      ids(
        await owner.get("/people/transfers", {
          query: { status: "completed", athleteId: t1.kid.id },
        }),
        "transfers",
      ),
    ).toEqual([]);
    verdict(
      await reqT(t1.enrollmentId),
      "owner",
      [412],
      "a second open transfer out of the same enrollment",
    );
    verdict(
      await owner.put(`/people/enrollments/${t1.enrollmentId}/end`, { reason: "left" }),
      "owner",
      [412],
      "end an enrollment with an open transfer",
    );
    verdict(
      await owner.put(`/people/transfers/${id1}/complete`),
      "owner",
      [412],
      "complete before approval",
    );
    verdict(
      await owner.put(`/people/transfers/${id1}/decision`, { decision: "maybe" }),
      "owner",
      [400],
      "unknown decision",
    );
    verdict(
      await front.put(`/people/transfers/${id1}/decision`, { decision: "approve" }),
      "frontDesk",
      [403],
      "the requester can't approve",
    );
    for (const p of ["finance", "coach", "medical", "guardian", "athlete"] as const) {
      verdict(
        await (await as(p)).put(`/people/transfers/${id1}/decision`, { decision: "approve" }),
        p,
        [403, 404],
        `approve as ${p}`,
      );
      verdict(
        await (await as(p)).put(`/people/transfers/${id1}/decision`, { decision: "cancel" }),
        p,
        [403, 404],
        `cancel as ${p}`,
      );
    }
    expect(
      rec(
        (
          await must(
            front,
            "frontDesk",
            "PUT",
            `/people/transfers/${id1}/decision`,
            "2xx",
            "the requester cancels",
            { body: { decision: "cancel" } },
          )
        ).json,
      ).status,
    ).toBe("cancelled");
    verdict(
      await owner.put(`/people/transfers/${id1}/decision`, { decision: "approve" }),
      "owner",
      [412],
      "approve a cancelled transfer",
    );
    verdict(
      await owner.put(`/people/transfers/${id1}/decision`, { decision: "cancel" }),
      "owner",
      [412],
      "cancel twice",
    );

    // 2. rejected (a note is required), then a new request is possible
    const t2 = await enrolled("reject");
    const id2 = str(
      rec(
        (
          await must(owner, "owner", "POST", "/people/transfers", "2xx", "request", {
            body: {
              enrollmentId: t2.enrollmentId,
              toTeamId: target.id,
              effectiveOn: today,
              reason: "e2e reject",
            },
          })
        ).json,
      ).id,
    );
    verdict(
      await owner.put(`/people/transfers/${id2}/decision`, { decision: "reject" }),
      "owner",
      [400],
      "reject needs a note",
    );
    const rejected = await must(
      owner,
      "owner",
      "PUT",
      `/people/transfers/${id2}/decision`,
      "2xx",
      "reject",
      { body: { decision: "reject", note: "Not this season" } },
    );
    expect(rec(rejected.json).status).toBe("rejected");
    expect(rec(rejected.json).decisionNote).toBe("Not this season");
    verdict(
      await owner.put(`/people/transfers/${id2}/decision`, { decision: "approve" }),
      "owner",
      [412],
      "approve a rejected transfer",
    );
    verdict(
      await owner.put(`/people/transfers/${id2}/complete`),
      "owner",
      [412],
      "complete a rejected transfer",
    );
    const again = await must(
      owner,
      "owner",
      "POST",
      "/people/transfers",
      "2xx",
      "request again after a rejection",
      {
        body: {
          enrollmentId: t2.enrollmentId,
          toTeamId: target.id,
          effectiveOn: today,
          reason: "e2e again",
        },
      },
    );
    await owner.put(`/people/transfers/${str(rec(again.json).id)}/decision`, {
      decision: "cancel",
    });

    // 3. approved then completed: the old enrollment closes, a new one opens, history stays
    const t3 = await enrolled("complete");
    const id3 = str(
      rec(
        (
          await must(owner, "owner", "POST", "/people/transfers", "2xx", "request", {
            body: {
              enrollmentId: t3.enrollmentId,
              toTeamId: target.id,
              effectiveOn: today,
              reason: "e2e complete",
            },
          })
        ).json,
      ).id,
    );
    const approved = await must(
      owner,
      "owner",
      "PUT",
      `/people/transfers/${id3}/decision`,
      "2xx",
      "approve",
      { body: { decision: "approve", note: "ok" } },
    );
    expect(rec(approved.json).status).toBe("approved");
    verdict(
      await owner.put(`/people/transfers/${id3}/decision`, { decision: "approve" }),
      "owner",
      [412],
      "approve twice",
    );
    for (const p of NOT_CRM.filter((x) => x !== "frontDesk"))
      verdict(
        await (await as(p)).put(`/people/transfers/${id3}/complete`),
        p,
        [403, 404],
        `complete as ${p}`,
      );
    verdict(
      await front.put(`/people/transfers/${id3}/complete`),
      "frontDesk",
      [403],
      "front desk can't complete",
    );
    const done = await must(
      owner,
      "owner",
      "PUT",
      `/people/transfers/${id3}/complete`,
      "2xx",
      "complete",
    );
    expect(rec(done.json).status).toBe("completed");
    expect(str(rec(done.json).toEnrollmentId)).toMatch(/^enr_/);
    const detail = rec((await owner.get(`/people/athletes/${t3.kid.id}`)).json);
    const old = arr(detail.enrollments).find((e) => e.id === t3.enrollmentId);
    expect(old?.endReason).toBe("transfer");
    expect(old?.endedOn).toBeTruthy();
    const fresh = arr(detail.enrollments).find((e) => e.teamId === target.id && !e.endedOn);
    expect(fresh, "a new enrollment on the target team").toBeTruthy();
    cleanup.add("end new enrollment", () =>
      owner.put(`/people/enrollments/${str(fresh?.id)}/end`, { reason: "other" }),
    );
    verdict(await owner.put(`/people/transfers/${id3}/complete`), "owner", [412], "complete twice");
    verdict(
      await owner.put(`/people/transfers/${id3}/decision`, { decision: "cancel" }),
      "owner",
      [412],
      "cancel a completed transfer",
    );
    expect(
      ids(
        await owner.get("/people/transfers", {
          query: { status: "completed", athleteId: t3.kid.id },
        }),
        "transfers",
      ),
    ).toEqual([id3]);

    // 4. future-dated: approved but not completable until its date
    const t4 = await enrolled("future");
    const id4 = str(
      rec(
        (
          await must(
            owner,
            "owner",
            "POST",
            "/people/transfers",
            "2xx",
            "request a future transfer",
            {
              body: {
                enrollmentId: t4.enrollmentId,
                toTeamId: target.id,
                effectiveOn: daysFromNow(14),
                reason: "e2e future",
              },
            },
          )
        ).json,
      ).id,
    );
    await must(owner, "owner", "PUT", `/people/transfers/${id4}/decision`, "2xx", "approve", {
      body: { decision: "approve" },
    });
    verdict(
      await owner.put(`/people/transfers/${id4}/complete`),
      "owner",
      [412],
      "complete before the effective date",
    );
    expect(
      rec(
        (
          await must(
            owner,
            "owner",
            "PUT",
            `/people/transfers/${id4}/decision`,
            "2xx",
            "an approver cancels an approved transfer",
            { body: { decision: "cancel" } },
          )
        ).json,
      ).status,
    ).toBe("cancelled");

    // idempotency + isolation
    const t5 = await enrolled("idem");
    const key = `e2e-${hex(8)}`;
    const a = await must(owner, "owner", "POST", "/people/transfers", "2xx", "request #1", {
      body: {
        enrollmentId: t5.enrollmentId,
        toTeamId: target.id,
        effectiveOn: today,
        reason: "e2e idem",
      },
      idempotencyKey: key,
    });
    const b = await step(owner, "owner", "POST", "/people/transfers", "2xx", "request replay", {
      body: {
        enrollmentId: t5.enrollmentId,
        toTeamId: target.id,
        effectiveOn: today,
        reason: "e2e idem",
      },
      idempotencyKey: key,
    });
    expect(rec(b.json).id).toBe(rec(a.json).id);
    expect(
      ids(await owner.get("/people/transfers", { query: { athleteId: t5.kid.id } }), "transfers"),
      "one transfer, not two",
    ).toHaveLength(1);
    verdict(
      await owner.post(
        "/people/transfers",
        { enrollmentId: t5.enrollmentId },
        { idempotencyKey: false },
      ),
      "owner",
      [400],
      "missing Idempotency-Key",
    );
    const idT = str(rec(a.json).id);
    await matrixNone(as, idT);
    const bt = await tenantB.get("/people/transfers");
    verdict(bt, "tenantB", "2xx", "B transfers list");
    flag(
      bt,
      "tenantB",
      "isolation",
      "B's transfers list A's transfer",
      !bt.text.includes(idT) && !bt.text.includes(id3),
    );
    verdict(
      await tenantB.get("/people/transfers", { query: { athleteId: t5.kid.id } }),
      "tenantB",
      [200, 404],
      "B filters transfers by A's athlete",
    );
    verdict(
      await tenantB.get("/people/transfer-preview", {
        query: { enrollmentId: t5.enrollmentId, toTeamId: target.id, effectiveOn: today },
      }),
      "tenantB",
      [404],
      "B previews A's transfer",
      "isolation",
    );
    verdict(
      await tenantB.post("/people/transfers", {
        enrollmentId: t5.enrollmentId,
        toTeamId: target.id,
        effectiveOn: today,
        reason: "x",
      }),
      "tenantB",
      [404],
      "B requests A's transfer",
      "isolation",
    );
    for (const path of [`/people/transfers/${idT}/decision`, `/people/transfers/${idT}/complete`])
      verdict(
        await tenantB.put(path, path.endsWith("decision") ? { decision: "approve" } : undefined),
        "tenantB",
        [404],
        `B PUT ${pattern(path)}`,
        "isolation",
      );
    expect(
      rec((await owner.get("/people/transfers", { query: { athleteId: t5.kid.id } })).json)
        .transfers,
      "A's transfer is untouched",
    ).toHaveLength(1);
    await owner.put(`/people/transfers/${idT}/decision`, { decision: "cancel" });
  });

  // --- CRM: leads ---------------------------------------------------------------------------------
  test("leads: create, read, list filters, patch, activities, every stage move", async ({
    as,
    cleanup,
  }) => {
    const owner = await as("owner");
    const teams = await rosterTeams(owner);
    const sportKey = teams[0]?.sportKey;
    const overdue = daysFromNow(-2);
    const l = await makeLead(owner, cleanup, {
      source: "event",
      sourceDetail: "Open day",
      note: "met at the open day",
      followUpOn: overdue,
      ...(sportKey ? { sportKey } : {}),
    });
    const lead = rec(l.res.json);
    expect(lead.stage).toBe("new");
    expect(lead.source).toBe("event");
    expect(rec(lead.contact).email).toBe(l.email);
    expect(rec(lead.consent).marketing).toBe(false);
    expect(lead.ownerUserId, "the creator owns the lead").toBeTruthy();
    expect(lead.followUpOn).toBe(overdue);

    const got = await must(owner, "owner", "GET", `/people/leads/${l.id}`, "2xx", "get lead");
    const acts = arr(rec(got.json).activities);
    expect(
      acts.map((a) => a.kind),
      "system entry and the note",
    ).toEqual(expect.arrayContaining(["system", "note"]));
    expect(rec(rec(got.json).lead).id).toBe(l.id);

    // list + filters + attribution
    const board = await must(owner, "owner", "GET", "/people/leads", "2xx", "board", {
      query: { q: l.lastName },
    });
    expect(ids(board, "leads")).toContain(l.id);
    expect(
      arr(rec(board.json).sources).find((s) => s.source === "event")?.total,
      "attribution counts the lead",
    ).toBeGreaterThanOrEqual(1);
    expect(
      ids(await owner.get("/people/leads", { query: { q: l.lastName, source: "phone" } }), "leads"),
      "source filter excludes",
    ).not.toContain(l.id);
    expect(
      ids(await owner.get("/people/leads", { query: { q: l.lastName, source: "event" } }), "leads"),
    ).toContain(l.id);
    expect(
      ids(await owner.get("/people/leads", { query: { q: l.lastName, followUp: "due" } }), "leads"),
      "overdue follow-ups are due",
    ).toContain(l.id);
    expect(
      ids(await owner.get("/people/leads", { query: { q: l.email } }), "leads"),
      "search by email",
    ).toContain(l.id);
    expect(
      ids(
        await owner.get("/people/leads", {
          query: { ownerUserId: str(lead.ownerUserId), q: l.lastName },
        }),
        "leads",
      ),
    ).toContain(l.id);
    expect(
      ids(
        await owner.get("/people/leads", { query: { ownerUserId: GHOST("usr"), q: l.lastName } }),
        "leads",
      ),
    ).not.toContain(l.id);
    expect(Number(rec(board.json).followUpsDue)).toBeGreaterThanOrEqual(1);

    // patch
    const p = await must(owner, "owner", "PATCH", `/people/leads/${l.id}`, "2xx", "patch", {
      body: {
        patch: {
          sourceDetail: "Open day 2",
          followUpOn: daysFromNow(5),
          contact: { firstName: "Lina", lastName: l.lastName, email: l.email, phone: null },
        },
      },
    });
    expect(rec(p.json).sourceDetail).toBe("Open day 2");
    expect(rec(rec(p.json).contact).firstName).toBe("Lina");
    expect(rec(rec(p.json).contact).phone ?? null).toBeNull();
    // ACA-2584 (CTO ruling, FIG-88): this step used to record the lead's marketing opt-in as
    // staff; staff can't give marketing consent any more, so the opt-in is refused and an opt-out
    // they were asked for is what gets logged on the lead.
    verdict(
      await owner.patch(`/people/leads/${l.id}`, { patch: { marketingConsent: true } }),
      "owner",
      [403],
      "staff can't record a lead's marketing opt-in",
    );
    expect(rec(rec((await owner.get(`/people/leads/${l.id}`)).json).lead).consent).toMatchObject({
      marketing: false,
    });
    expect(
      ids(await owner.get("/people/leads", { query: { q: l.lastName, followUp: "due" } }), "leads"),
      "follow-up moved into the future",
    ).not.toContain(l.id);
    await must(owner, "owner", "PATCH", `/people/leads/${l.id}`, "2xx", "clear the follow-up", {
      body: { patch: { followUpOn: null } },
    });
    const patchBad: [string, unknown][] = [
      [
        "contact without a name",
        { contact: { firstName: "", lastName: "", email: l.email, phone: null } },
      ],
      [
        "contact without email and phone",
        { contact: { firstName: "A", lastName: "B", email: null, phone: null } },
      ],
      [
        "contact with a bad email",
        { contact: { firstName: "A", lastName: "B", email: "nope", phone: null } },
      ],
      ["follow-up not a date", { followUpOn: "tomorrow" }],
      ["owner id malformed", { ownerUserId: "someone" }],
    ];
    for (const [name, patch] of patchBad)
      verdict(
        await owner.patch(`/people/leads/${l.id}`, { patch }),
        "owner",
        [400],
        `patch with ${name}`,
      );
    verdict(
      await owner.patch(`/people/leads/${GHOST("led")}`, { patch: { sourceDetail: "x" } }),
      "owner",
      [404],
      "patch an unknown lead",
    );

    // activities: a real touch moves new -> contacted, a note does not
    const note = await must(
      owner,
      "owner",
      "POST",
      `/people/leads/${l.id}/activities`,
      "2xx",
      "log a note",
      { body: { kind: "note", body: "left a voicemail" } },
    );
    expect(rec(rec(note.json).lead).stage).toBe("new");
    const call = await must(
      owner,
      "owner",
      "POST",
      `/people/leads/${l.id}/activities`,
      "2xx",
      "log a call",
      { body: { kind: "call", body: "spoke to mum", followUpOn: daysFromNow(3) } },
    );
    expect(rec(rec(call.json).lead).stage).toBe("contacted");
    expect(rec(rec(call.json).lead).followUpOn).toBe(daysFromNow(3));
    for (const kind of ["email", "whatsapp", "meeting"])
      await must(owner, "owner", "POST", `/people/leads/${l.id}/activities`, "2xx", `log ${kind}`, {
        body: { kind, body: `e2e ${kind}` },
      });
    const badAct: [string, unknown][] = [
      ["a system kind", { kind: "system", body: "x" }],
      ["a stage kind", { kind: "stage", body: "x" }],
      ["no kind", { body: "x" }],
      ["an empty body", { kind: "note", body: "   " }],
      ["a body over 2000 chars", { kind: "note", body: "x".repeat(2001) }],
      ["a bad follow-up date", { kind: "note", body: "x", followUpOn: "later" }],
    ];
    for (const [name, body] of badAct)
      verdict(
        await owner.post(`/people/leads/${l.id}/activities`, body),
        "owner",
        [400],
        `activity with ${name}`,
      );
    verdict(
      await owner.post(`/people/leads/${GHOST("led")}/activities`, { kind: "note", body: "x" }),
      "owner",
      [404],
      "activity on an unknown lead",
    );
    const final = rec((await owner.get(`/people/leads/${l.id}`)).json);
    expect(
      arr(final.activities).filter((a) =>
        ["note", "call", "email", "whatsapp", "meeting"].includes(str(a.kind)),
      ).length,
      "every touch is on the timeline",
    ).toBeGreaterThanOrEqual(6);

    // stage moves
    const move = (to: string, extra: Record<string, unknown> = {}, key?: string) =>
      owner.put(
        `/people/leads/${l.id}/stage`,
        { to, ...extra },
        key ? { idempotencyKey: key } : undefined,
      );
    verdict(await move("nonsense"), "owner", [400], "unknown stage");
    verdict(await move("lost"), "owner", [412, 400], "lost needs a reason");
    verdict(await move("lost", { lostReason: "weather" }), "owner", [400], "unknown lost reason");
    verdict(await move("trial_booked"), "owner", [412], "trial_booked needs a booked trial");
    verdict(await move("trial_done"), "owner", [412], "trial_done needs an attended trial");
    verdict(await move("contacted"), "owner", "2xx", "moving to the current stage is a no-op");
    expect(
      rec(
        (
          await must(owner, "owner", "PUT", `/people/leads/${l.id}/stage`, "2xx", "to offer", {
            body: { to: "offer", note: "price sent" },
          })
        ).json,
      ).stage,
    ).toBe("offer");
    const lost = await must(
      owner,
      "owner",
      "PUT",
      `/people/leads/${l.id}/stage`,
      "2xx",
      "to lost",
      { body: { to: "lost", lostReason: "price" } },
    );
    expect(rec(lost.json).stage).toBe("lost");
    expect(rec(lost.json).lostReason).toBe("price");
    verdict(await move("offer"), "owner", [412], "a lost lead must be reopened to New first");
    verdict(await move("contacted"), "owner", [412], "lost -> contacted");
    expect(
      rec(
        (
          await must(owner, "owner", "PUT", `/people/leads/${l.id}/stage`, "2xx", "reopen", {
            body: { to: "new" },
          })
        ).json,
      ).stage,
    ).toBe("new");

    // won is terminal
    const w = await makeLead(owner, cleanup);
    await must(owner, "owner", "PUT", `/people/leads/${w.id}/stage`, "2xx", "to won", {
      body: { to: "won" },
    });
    for (const to of ["new", "contacted", "lost"])
      verdict(
        await owner.put(`/people/leads/${w.id}/stage`, { to, lostReason: "other" }),
        "owner",
        [412],
        `won -> ${to}`,
      );
    verdict(
      await owner.patch(`/people/leads/${w.id}`, { patch: { sourceDetail: "still editable" } }),
      "owner",
      [200, 412],
      "edit a won lead",
    );

    // creation validation
    const okBody = () => ({
      source: "walk_in",
      contact: {
        firstName: "Lia",
        lastName: "Q",
        email: `e2e-${hex()}@e2e.invalid`,
        phone: "+971501112233",
      },
      marketingConsent: false,
    });
    const mut: [string, (b: Record<string, any>) => void][] = [
      ["no first name", (b) => (b.contact.firstName = " ")],
      ["no last name", (b) => (b.contact.lastName = "")],
      ["neither email nor phone", (b) => ((b.contact.email = null), (b.contact.phone = null))],
      ["a bad email", (b) => (b.contact.email = "a@b")],
      ["a bad phone", (b) => (b.contact.phone = "ring me")],
      ["an unknown source", (b) => (b.source = "carrier-pigeon")],
      ["a referral with no referrer", (b) => (b.source = "referral")],
      ["a child with no first name", (b) => (b.child = { firstName: " " })],
      ["a bad follow-up date", (b) => (b.followUpOn = "2026-02-31x")],
      ["a malformed referrer id", (b) => (b.referredByUserId = "mum")],
    ];
    for (const [name, f] of mut) {
      const b = okBody();
      f(b);
      verdict(
        await owner.post("/people/leads", b),
        "owner",
        [400],
        `create lead with ${name}`,
        "wrong-status",
        { body: b },
      );
    }
    const noConsent = okBody() as Record<string, unknown>;
    delete noConsent.marketingConsent;
    verdict(
      await owner.post("/people/leads", noConsent),
      "owner",
      [400],
      "marketingConsent is required",
    );
    verdict(
      await owner.post("/people/leads", { ...okBody(), branchScopeId: GHOST("scp") }),
      "owner",
      [400, 404],
      "unknown branch scope",
    );
    verdict(await owner.get(`/people/leads/${GHOST("led")}`), "owner", [404], "unknown lead");
    verdict(await owner.get(`/people/leads/not-a-lead`), "owner", [400, 404], "malformed lead id");
  });

  test("leads: trial booking, messaging, role matrix, isolation, idempotency", async ({
    as,
    tenantB,
    cleanup,
  }) => {
    const owner = await as("owner");
    const l = await makeLead(owner, cleanup, { marketingConsent: false });
    // ACA-2584 (CTO ruling, FIG-88): staff can't create a lead with a marketing opt-in any more
    // (this test used to); the family's own opt-in is covered by people's enrollment.test.ts.
    verdict(
      await owner.post("/people/leads", {
        source: "walk_in",
        contact: {
          firstName: `Lia${alpha(5)}`,
          lastName: `Sentinel${alpha()}`,
          email: `e2e-${hex()}@e2e.invalid`,
        },
        child: { firstName: `Kid${alpha(5)}`, dateOfBirth: `${YEAR - 9}-04-04` },
        marketingConsent: true,
      }),
      "owner",
      [403],
      "staff can't create a lead with a marketing opt-in",
    );
    const m = await makeLead(owner, cleanup, { marketingConsent: false });

    // trial booking
    const sessions = arr(
      rec(
        (await must(owner, "owner", "GET", "/people/trial-sessions", "2xx", "trial sessions")).json,
      ).sessions,
    );
    const open = sessions.find((s) => !s.blocker);
    if (open) {
      const booked = await must(
        owner,
        "owner",
        "POST",
        `/people/leads/${l.id}/trial`,
        "2xx",
        "book a trial",
        { body: { sessionId: str(open.id) } },
      );
      expect(rec(booked.json).stage).toBe("trial_booked");
      expect(str(rec(booked.json).trialBookingId)).toMatch(/^[a-z]+_/);
      const bookingId = str(rec(booked.json).trialBookingId);
      verdict(
        await owner.put(`/people/trial-bookings/${bookingId}`, { attended: true }),
        "owner",
        [412],
        "record attendance before the session",
      );
      verdict(
        await owner.put(`/people/trial-bookings/${bookingId}`, {
          attended: true,
          outcome: "genius",
        }),
        "owner",
        [400],
        "unknown trial outcome",
      );
      verdict(
        await owner.put(`/people/leads/${l.id}/stage`, { to: "trial_done" }),
        "owner",
        [412],
        "trial_done before attendance",
      );
      const rebook = await step(
        owner,
        "owner",
        "POST",
        `/people/leads/${l.id}/trial`,
        "2xx",
        "rebook the trial",
        { body: { sessionId: str(open.id) } },
      );
      expect(rec(rebook.json).trialBookingId, "a rebooking is a new booking").not.toBe(bookingId);
      for (const p of NOT_CRM)
        verdict(
          await (await as(p)).post(`/people/leads/${l.id}/trial`, { sessionId: str(open.id) }),
          p,
          [403, 404],
          `book a trial as ${p}`,
        );
    } else
      test
        .info()
        .annotations.push({ type: "gap", description: "no bookable trial session in the seed" });
    verdict(
      await owner.post(`/people/leads/${l.id}/trial`, { sessionId: GHOST("evt") }),
      "owner",
      [404],
      "book an unknown session",
    );
    verdict(
      await owner.post(`/people/leads/${l.id}/trial`, { sessionId: "garbage" }),
      "owner",
      [400, 404],
      "book a malformed session id",
    );
    verdict(
      await owner.put(`/people/trial-bookings/${GHOST("tbk")}`, { attended: false }),
      "owner",
      [400, 404],
      "record an unknown booking",
    );

    // messaging (leads.message): marketing needs recorded consent, the rest are skipped with a reason
    const msg = (body: Record<string, unknown>, c = owner) =>
      c.post("/people/leads/message", {
        leadIds: [l.id, m.id],
        purpose: "marketing",
        channel: "email",
        body: "Hello from e2e",
        ...body,
      });
    const sent = await must(
      owner,
      "owner",
      "POST",
      "/people/leads/message",
      "2xx",
      "marketing message",
      {
        body: {
          leadIds: [l.id, m.id],
          purpose: "marketing",
          channel: "email",
          body: "Hello from e2e",
        },
      },
    );
    // ACA-2584: neither lead has the family's own opt-in, so neither is messaged.
    expect(rec(sent.json).sent, "no lead without consent is messaged").toEqual([]);
    expect(arr(rec(sent.json).skipped).map((s) => s.leadId)).toContain(l.id);
    expect(str(arr(rec(sent.json).skipped).find((s) => s.leadId === l.id)?.reason)).toMatch(
      /consent|opted/i,
    );
    const svc = await step(
      owner,
      "owner",
      "POST",
      "/people/leads/message",
      "2xx",
      "service message ignores marketing consent",
      { body: { leadIds: [l.id], purpose: "service", channel: "email", body: "Your trial" } },
    );
    expect(rec(svc.json).sent).toEqual([l.id]);
    const wa = await owner.post("/people/leads/message", {
      leadIds: [l.id],
      purpose: "service",
      channel: "whatsapp",
      body: "hi",
    });
    verdict(wa, "owner", "2xx", "whatsapp message");
    if (wa.ok)
      expect(
        arr(rec(wa.json).skipped).length + (rec(wa.json).sent as unknown[]).length,
        "every lead is accounted for",
      ).toBe(1);
    for (const [name, patch] of [
      ["an unknown purpose", { purpose: "spam" }],
      ["an unknown channel", { channel: "fax" }],
      ["an empty body", { body: "  " }],
      ["no leads", { leadIds: [] }],
      // 201 distinct ids: the server de-duplicates, so one ghost repeated is a single lead.
      [
        "201 leads",
        { leadIds: Array.from({ length: 201 }, (_, i) => `led_${String(i).padStart(26, "0")}`) },
      ],
    ] as const)
      verdict(await msg({ ...patch }), "owner", [400], `message with ${name}`);
    verdict(await msg({ leadIds: [GHOST("led")] }), "owner", [200, 404], "message an unknown lead");
    await matrix(as, CRM, "message leads", (c) => msg({ purpose: "service", leadIds: [l.id] }, c));

    // role matrix for the funnel's staff surface
    await matrix(as, CRM, "leads board", (c) => c.get("/people/leads"));
    await matrix(as, CRM, "lead detail", (c) => c.get(`/people/leads/${l.id}`));
    for (const p of NOT_CRM) {
      const c = await as(p);
      verdict(
        await c.post("/people/leads", {
          source: "walk_in",
          contact: { firstName: "A", lastName: "B", email: `e2e-${hex()}@e2e.invalid` },
          marketingConsent: false,
        }),
        p,
        [403, 404],
        `create lead as ${p}`,
      );
      verdict(
        await c.patch(`/people/leads/${l.id}`, { patch: { sourceDetail: "x" } }),
        p,
        [403, 404],
        `patch lead as ${p}`,
      );
      verdict(
        await c.put(`/people/leads/${l.id}/stage`, { to: "contacted" }),
        p,
        [403, 404],
        `move lead as ${p}`,
      );
      verdict(
        await c.post(`/people/leads/${l.id}/activities`, { kind: "note", body: "x" }),
        p,
        [403, 404],
        `log activity as ${p}`,
      );
    }
    for (const p of CRM.filter((x) => x !== "owner")) {
      const r = await (
        await as(p)
      ).post("/people/leads", {
        source: "phone",
        contact: { firstName: "Lia", lastName: `Sentinel${alpha()}`, phone: phone() },
        marketingConsent: false,
      });
      verdict(r, p, "2xx", `create lead as ${p}`);
      if (r.ok)
        cleanup.add("lose", () =>
          owner.put(`/people/leads/${str(rec(r.json).id)}/stage`, {
            to: "lost",
            lostReason: "other",
          }),
        );
    }
    expect(
      rec(rec((await owner.get(`/people/leads/${l.id}`)).json).lead).sourceDetail ?? null,
      "denied personas changed nothing",
    ).toBeNull();

    // idempotency
    const key = `e2e-${hex(8)}`;
    const body = {
      source: "walk_in",
      contact: { firstName: "Lia", lastName: `Sentinel${alpha()}`, phone: phone() },
      marketingConsent: false,
    };
    const a = await must(owner, "owner", "POST", "/people/leads", "2xx", "create #1", {
      body,
      idempotencyKey: key,
    });
    cleanup.add("lose", () =>
      owner.put(`/people/leads/${str(rec(a.json).id)}/stage`, { to: "lost", lostReason: "other" }),
    );
    const b = await step(owner, "owner", "POST", "/people/leads", "2xx", "create replay", {
      body,
      idempotencyKey: key,
    });
    expect(rec(b.json).id).toBe(rec(a.json).id);
    expect(
      ids(
        await owner.get("/people/leads", { query: { q: str(rec(body.contact).lastName) } }),
        "leads",
      ),
      "no duplicate lead",
    ).toHaveLength(1);
    verdict(
      await owner.post("/people/leads", body, { idempotencyKey: false }),
      "owner",
      [400],
      "missing Idempotency-Key",
    );

    // tenant B
    const bb = await tenantB.get("/people/leads", { query: { q: l.lastName } });
    verdict(bb, "tenantB", "2xx", "B board");
    flag(bb, "tenantB", "isolation", "B sees A's lead", !bb.text.includes(l.id));
    verdict(
      await tenantB.get(`/people/leads/${l.id}`),
      "tenantB",
      [404],
      "B reads A's lead",
      "isolation",
    );
    verdict(
      await tenantB.patch(`/people/leads/${l.id}`, { patch: { sourceDetail: "Hacked" } }),
      "tenantB",
      [404],
      "B edits A's lead",
      "isolation",
    );
    verdict(
      await tenantB.put(`/people/leads/${l.id}/stage`, { to: "lost", lostReason: "other" }),
      "tenantB",
      [404],
      "B moves A's lead",
      "isolation",
    );
    verdict(
      await tenantB.post(`/people/leads/${l.id}/activities`, { kind: "note", body: "x" }),
      "tenantB",
      [404],
      "B logs on A's lead",
      "isolation",
    );
    if (open)
      verdict(
        await tenantB.post(`/people/leads/${l.id}/trial`, { sessionId: str(open.id) }),
        "tenantB",
        [404],
        "B books A's lead on A's session",
        "isolation",
      );
    const bm = await tenantB.post("/people/leads/message", {
      leadIds: [l.id],
      purpose: "service",
      channel: "email",
      body: "x",
    });
    verdict(bm, "tenantB", [200, 404], "B messages A's lead");
    if (bm.ok) expect(rec(bm.json).sent, "B messaged none of A's leads").toEqual([]);
    const leaked = await tenantB.post("/people/leads", {
      ...body,
      contact: { ...(body.contact as object), lastName: `Sentinel${alpha()}` },
      tenantId: "ten_x",
      scopeId: "scp_x",
    });
    if (leaked.ok) {
      cleanup.add("lose B lead", () =>
        tenantB.put(`/people/leads/${str(rec(leaked.json).id)}/stage`, {
          to: "lost",
          lostReason: "other",
        }),
      );
      verdict(
        await owner.get(`/people/leads/${str(rec(leaked.json).id)}`),
        "owner",
        [404],
        "a forged tenant in the body doesn't land the lead in A",
        "isolation",
      );
    }
    expect(
      rec(rec((await owner.get(`/people/leads/${l.id}`)).json).lead).sourceDetail ?? null,
      "A's lead is untouched",
    ).toBeNull();
  });

  // --- CRM: registrations -------------------------------------------------------------------------
  test("registrations: submit, review, accept / decline / withdraw, public link", async ({
    as,
    anon,
    cleanup,
  }) => {
    const owner = await as("owner");
    const sara = await as("guardian");
    const picks = await enrollableTeams(owner, 4, 2);
    test.skip(picks.length === 0, "no seeded team with free places that accepts a child");
    const { team, dob } = picks[0]!;
    const withdrawLater = (c: ApiClient, id: string) =>
      cleanup.add(`withdraw ${id}`, () =>
        c.put(`/people/registrations/${id}/decision`, { decision: "withdraw" }),
      );

    // family app: a guardian submits
    const sub = await must(
      sara,
      "guardian",
      "POST",
      "/people/registrations",
      "2xx",
      "guardian submits",
      { body: regBody(team.sportKey, dob, { preferredTeamId: team.id, message: "e2e hello" }) },
    );
    const reg = rec(sub.json);
    const rid = str(reg.id);
    withdrawLater(owner, rid);
    expect(rid).toMatch(/^rgn_/);
    expect(reg.status).toBe("submitted");
    expect(reg.channel).toBe("family_app");
    expect(reg.preferredTeamId).toBe(team.id);
    expect(
      ids(await sara.get("/people/family/enrollment"), "registrations"),
      "the family sees its request",
    ).toContain(rid);

    // review (registrations.review)
    const one = await must(
      owner,
      "owner",
      "GET",
      `/people/registrations/${rid}`,
      "2xx",
      "reviewer reads",
    );
    expect(rec(rec(one.json).registration).id).toBe(rid);
    expect(Array.isArray(rec(one.json).placements)).toBe(true);
    expect(
      ids(await owner.get("/people/registrations", { query: { status: "open" } }), "registrations"),
    ).toContain(rid);
    expect(
      ids(
        await owner.get("/people/registrations", {
          query: { status: "submitted", channel: "family_app", sportKey: team.sportKey },
        }),
        "registrations",
      ),
    ).toContain(rid);
    expect(
      ids(
        await owner.get("/people/registrations", { query: { status: "declined" } }),
        "registrations",
      ),
    ).not.toContain(rid);
    expect(
      ids(
        await owner.get("/people/registrations", {
          query: { channel: "public_link", sportKey: team.sportKey },
        }),
        "registrations",
      ),
    ).not.toContain(rid);
    for (const p of ["finance", "coach", "medical", "athlete", "guardian"] as const) {
      verdict(
        await (await as(p)).get(`/people/registrations/${rid}`),
        p,
        [403, 404],
        `read a registration as ${p}`,
      );
      verdict(
        await (await as(p)).get("/people/registrations"),
        p,
        [403, 404],
        `list registrations as ${p}`,
      );
    }
    for (const p of ["admin", "frontDesk"] as const)
      verdict(
        await (await as(p)).get("/people/registrations"),
        p,
        "2xx",
        `list registrations as ${p}`,
      );

    // decisions
    const decide = (id: string, body: Record<string, unknown>, c = owner) =>
      c.put(`/people/registrations/${id}/decision`, body);
    verdict(await decide(rid, { decision: "dance" }), "owner", [400], "unknown decision");
    verdict(await decide(rid, { decision: "accept" }), "owner", [412], "accept needs a team");
    verdict(
      await decide(rid, { decision: "accept", teamId: GHOST("tea") }),
      "owner",
      [404],
      "accept on an unknown team",
    );
    verdict(
      await decide(rid, { decision: "accept", teamId: "nope" }),
      "owner",
      [400],
      "accept on a malformed team id",
    );
    verdict(await decide(rid, { decision: "decline" }), "owner", [412], "decline needs a reason");
    verdict(
      await decide(rid, { decision: "waitlist", teamId: team.id }),
      "owner",
      [412],
      "waitlist while the team has a free place",
    );
    const other = (await rosterTeams(owner)).find((t) => t.sportKey !== team.sportKey);
    if (other)
      verdict(
        await decide(rid, { decision: "accept", teamId: other.id }),
        "owner",
        [412],
        "accept on a team of another programme",
      );
    for (const p of ["finance", "coach", "medical", "athlete", "guardian"] as const)
      if (p !== "guardian")
        verdict(
          await decide(rid, { decision: "start_review" }, await as(p)),
          p,
          [403, 404],
          `review as ${p}`,
        );
    expect(
      rec(
        (
          await must(
            owner,
            "owner",
            "PUT",
            `/people/registrations/${rid}/decision`,
            "2xx",
            "start review",
            { body: { decision: "start_review" } },
          )
        ).json,
      ).status,
    ).toBe("in_review");
    verdict(await decide(rid, { decision: "start_review" }), "owner", [412], "start review twice");
    const accepted = await must(
      owner,
      "owner",
      "PUT",
      `/people/registrations/${rid}/decision`,
      "2xx",
      "accept",
      { body: { decision: "accept", teamId: team.id } },
    );
    const done = rec(accepted.json);
    expect(done.status).toBe("accepted");
    const result = rec(done.result);
    expect(str(result.athleteId)).toMatch(/^ath_/);
    expect(str(result.enrollmentId)).toMatch(/^enr_/);
    expect(result.teamId).toBe(team.id);
    cleanup.add("archive accepted athlete", () =>
      owner.post("/people/archive/athletes", {
        ids: [str(result.athleteId)],
        reason: "e2e cleanup",
      }),
    );
    cleanup.add("end accepted enrollment", () =>
      owner.put(`/people/enrollments/${str(result.enrollmentId)}/end`, { reason: "other" }),
    );
    const placed = rec((await owner.get(`/people/athletes/${str(result.athleteId)}`)).json);
    expect(
      arr(placed.enrollments).map((e) => e.teamId),
      "the child is on the team",
    ).toContain(team.id);
    verdict(
      await decide(rid, { decision: "accept", teamId: team.id }),
      "owner",
      [412],
      "accept twice",
    );
    verdict(
      await decide(rid, { decision: "decline", reason: "x" }),
      "owner",
      [412],
      "decline an accepted request",
    );
    verdict(
      await decide(rid, { decision: "withdraw" }),
      "owner",
      [412],
      "withdraw an accepted request",
    );

    // decline path
    const s2 = await must(sara, "guardian", "POST", "/people/registrations", "2xx", "submit #2", {
      body: regBody(team.sportKey, dob),
    });
    const r2 = str(rec(s2.json).id);
    withdrawLater(owner, r2);
    const dec = await must(
      owner,
      "owner",
      "PUT",
      `/people/registrations/${r2}/decision`,
      "2xx",
      "decline",
      { body: { decision: "decline", reason: "Not this season" } },
    );
    expect(rec(dec.json).status).toBe("declined");
    expect(rec(dec.json).declineReason).toBe("Not this season");
    verdict(
      await decide(r2, { decision: "accept", teamId: team.id }),
      "owner",
      [412],
      "accept a declined request",
    );
    verdict(
      await decide(r2, { decision: "start_review" }),
      "owner",
      [412],
      "review a declined request",
    );

    // withdraw: the family or a reviewer, nobody else
    const s3 = await must(sara, "guardian", "POST", "/people/registrations", "2xx", "submit #3", {
      body: regBody(team.sportKey, dob),
    });
    const r3 = str(rec(s3.json).id);
    for (const p of ["coach", "athlete", "finance"] as const)
      verdict(
        await decide(r3, { decision: "withdraw" }, await as(p)),
        p,
        [403, 404],
        `withdraw as ${p}`,
      );
    const wd = await must(
      sara,
      "guardian",
      "PUT",
      `/people/registrations/${r3}/decision`,
      "2xx",
      "the family withdraws",
      { body: { decision: "withdraw" } },
    );
    expect(rec(wd.json).status).toBe("withdrawn");
    verdict(await decide(r3, { decision: "withdraw" }, sara), "guardian", [412], "withdraw twice");
    verdict(
      await decide(GHOST("rgn"), { decision: "withdraw" }),
      "owner",
      [404],
      "decide an unknown registration",
    );
    verdict(
      await owner.get(`/people/registrations/${GHOST("rgn")}`),
      "owner",
      [404],
      "read an unknown registration",
    );

    // validation
    const bad: [string, (b: Record<string, any>) => void][] = [
      ["no child first name", (b) => (b.child.firstName = "")],
      ["no child last name", (b) => (b.child.lastName = "")],
      ["a future date of birth", (b) => (b.child.dateOfBirth = daysFromNow(10))],
      ["a malformed date of birth", (b) => (b.child.dateOfBirth = "01/02/2015")],
      ["an unknown gender", (b) => (b.child.gender = "x")],
      ["no programme", (b) => (b.sportKey = "")],
      ["no guardian name", (b) => (b.guardian.firstName = " ")],
      ["a bad guardian email", (b) => (b.guardian.email = "mum")],
      ["a bad guardian phone", (b) => (b.guardian.phone = "abc")],
      ["a message over 1000 chars", (b) => (b.message = "m".repeat(1001))],
      ["a team of another programme", (b) => (b.preferredTeamId = other?.id ?? GHOST("tea"))],
      ["an unknown team", (b) => (b.preferredTeamId = GHOST("tea"))],
      ["an athlete who isn't the caller's child", (b) => (b.athleteId = GHOST("ath"))],
    ];
    for (const [name, f] of bad) {
      const b = regBody(team.sportKey, dob) as Record<string, any>;
      f(b);
      verdict(
        await sara.post("/people/registrations", b),
        "guardian",
        [400, 404],
        `submit with ${name}`,
        "wrong-status",
        { body: b },
      );
    }
    verdict(
      await sara.post("/people/registrations", {}),
      "guardian",
      [400],
      "submit an empty body",
    );
    // who may submit (registrations.submit): owner, admin, guardian
    await matrix(
      as,
      ["owner", "admin", "guardian"],
      "submit a registration",
      (c) => c.post("/people/registrations", regBody(team.sportKey, dob)),
      async (r, p) => {
        withdrawLater(owner, str(rec(r.json).id));
        void p;
      },
    );
    // idempotency
    const key = `e2e-${hex(8)}`;
    const body = regBody(team.sportKey, dob);
    const k1 = await must(sara, "guardian", "POST", "/people/registrations", "2xx", "submit #1", {
      body,
      idempotencyKey: key,
    });
    withdrawLater(owner, str(rec(k1.json).id));
    const k2 = await step(
      sara,
      "guardian",
      "POST",
      "/people/registrations",
      "2xx",
      "submit replay",
      { body, idempotencyKey: key },
    );
    expect(rec(k2.json).id).toBe(rec(k1.json).id);
    verdict(
      await sara.post("/people/registrations", body, { idempotencyKey: false }),
      "guardian",
      [400],
      "missing Idempotency-Key",
    );

    // the academy's public link: no sign-in, terms required, no data back
    const tenantId = str(rec((await owner.get("/identity/me")).json).activeTenantId);
    const opts = await step(
      anon,
      "anonymous",
      "GET",
      `/people/public/${tenantId}/registration-options`,
      "2xx",
      "public options",
    );
    expect(typeof rec(opts.json).academyName).toBe("string");
    expect(Array.isArray(rec(opts.json).programmes)).toBe(true);
    verdict(
      await anon.get(`/people/public/${GHOST("ten")}/registration-options`),
      "anonymous",
      [404],
      "public options of an unknown academy",
    );
    verdict(
      await anon.get(`/people/public/nope/registration-options`),
      "anonymous",
      [400, 404],
      "public options with a malformed id",
    );
    const pubKey = `e2e-${hex(8)}`;
    const pubBody = regBody(
      str(arr(rec(opts.json).programmes)[0]?.sportKey) || team.sportKey,
      dob,
      { acceptTerms: true },
    );
    const pub = await step(
      anon,
      "anonymous",
      "POST",
      `/people/public/${tenantId}/registrations`,
      "2xx",
      "public submit",
      { body: pubBody, idempotencyKey: pubKey },
    );
    expect(Object.keys(rec(pub.json)), "only the id comes back").toEqual(["id"]);
    withdrawLater(owner, str(rec(pub.json).id));
    const pub2 = await step(
      anon,
      "anonymous",
      "POST",
      `/people/public/${tenantId}/registrations`,
      "2xx",
      "public submit replay",
      { body: pubBody, idempotencyKey: pubKey },
    );
    expect(rec(pub2.json).id).toBe(rec(pub.json).id);
    verdict(
      await anon.post(`/people/public/${tenantId}/registrations`, {
        ...pubBody,
        acceptTerms: false,
      }),
      "anonymous",
      [400],
      "public submit without accepting the terms",
    );
    verdict(
      await anon.post(`/people/public/${GHOST("ten")}/registrations`, pubBody),
      "anonymous",
      [404],
      "public submit to an unknown academy",
    );
    verdict(
      await anon.post(`/people/public/${tenantId}/registrations`, {
        ...pubBody,
        child: { ...pubBody.child, dateOfBirth: daysFromNow(5) },
      }),
      "anonymous",
      [400],
      "public submit with a future birth date",
    );
    verdict(
      await anon.get("/people/registrations"),
      "anonymous",
      [401],
      "anonymous lists registrations",
    );
    const seen = await owner.get("/people/registrations", { query: { channel: "public_link" } });
    expect(ids(seen, "registrations"), "the public request reached the reviewer").toContain(
      str(rec(pub.json).id),
    );
  });

  test("registrations: tenant isolation", async ({ as, tenantB, cleanup }) => {
    const owner = await as("owner");
    const picks = await enrollableTeams(owner, 3, 1);
    test.skip(picks.length === 0, "no seeded team with free places that accepts a child");
    const { team, dob } = picks[0]!;
    const sub = await must(owner, "owner", "POST", "/people/registrations", "2xx", "submit", {
      body: regBody(team.sportKey, dob, { preferredTeamId: team.id }),
    });
    const rid = str(rec(sub.json).id);
    cleanup.add("withdraw", () =>
      owner.put(`/people/registrations/${rid}/decision`, { decision: "withdraw" }),
    );
    const list = await tenantB.get("/people/registrations");
    verdict(list, "tenantB", "2xx", "B lists registrations");
    flag(list, "tenantB", "isolation", "B sees A's registration", !list.text.includes(rid));
    verdict(
      await tenantB.get(`/people/registrations/${rid}`),
      "tenantB",
      [404],
      "B reads A's registration",
      "isolation",
    );
    verdict(
      await tenantB.put(`/people/registrations/${rid}/decision`, {
        decision: "decline",
        reason: "Hacked",
      }),
      "tenantB",
      [404],
      "B declines A's registration",
      "isolation",
    );
    verdict(
      await tenantB.put(`/people/registrations/${rid}/decision`, {
        decision: "accept",
        teamId: team.id,
      }),
      "tenantB",
      [404],
      "B accepts A's registration",
      "isolation",
    );
    verdict(
      await tenantB.post(
        "/people/registrations",
        regBody(team.sportKey, dob, { preferredTeamId: team.id }),
      ),
      "tenantB",
      [404],
      "B submits against A's team",
      "isolation",
    );
    expect(
      rec(rec((await owner.get(`/people/registrations/${rid}`)).json).registration).status,
      "A's request is untouched",
    ).toBe("submitted");
    const bOpts = await tenantB.get("/people/registration-options");
    verdict(bOpts, "tenantB", "2xx", "B's registration options");
    flag(
      bOpts,
      "tenantB",
      "isolation",
      "B's registration options list A's teams",
      !bOpts.text.includes(team.id),
    );
  });

  // --- CRM: waitlist + offers ---------------------------------------------------------------------
  test("waitlist and offers: join, offer, extend, withdraw, respond, remove, sweep", async ({
    as,
    cleanup,
  }) => {
    const owner = await as("owner");
    const picks = await enrollableTeams(owner, 4, 1);
    test.skip(picks.length === 0, "no seeded team with free places that accepts a child");
    const { team, dob } = picks[0]!;
    const guardianKid = await makeChild(owner, cleanup, dob);
    const guardianUserId = guardianKid.guardianUserId;
    expect(guardianUserId).toMatch(/^usr_/);
    const join = (body: Record<string, unknown>, c = owner, key?: string) =>
      c.post(
        "/people/waitlist",
        { teamId: team.id, guardianUserId, ...body },
        key ? { idempotencyKey: key } : undefined,
      );
    const removeLater = (id: string) =>
      cleanup.add(`remove waitlist ${id}`, () =>
        owner.put(`/people/waitlist/${id}/remove`, { reason: "e2e cleanup" }),
      );
    const findEntry = async (id: string) =>
      arr(rec((await owner.get("/people/waitlist", { query: { teamId: team.id } })).json).teams)
        .flatMap((t) => arr(t.entries))
        .find((e) => e.id === id);

    // validation
    const edges: [string, Record<string, unknown>, number[]][] = [
      ["nobody named", {}, [400]],
      ["an unknown priority", { athleteId: guardianKid.id, priority: "vip" }, [400]],
      [
        "a child with a bad birth date",
        { child: { firstName: "A", lastName: "B", dateOfBirth: "soon" } },
        [400],
      ],
      [
        "a child with no name",
        { child: { firstName: "", lastName: "B", dateOfBirth: dob } },
        [400],
      ],
      ["an unknown guardian", { athleteId: guardianKid.id, guardianUserId: GHOST("usr") }, [404]],
      ["a malformed guardian id", { athleteId: guardianKid.id, guardianUserId: "mum" }, [400]],
      ["an unknown athlete", { athleteId: GHOST("ath") }, [404]],
      ["an unknown team", { athleteId: guardianKid.id, teamId: GHOST("tea") }, [404]],
      ["a malformed team id", { athleteId: guardianKid.id, teamId: "nope" }, [400]],
    ];
    for (const [name, body, want] of edges)
      verdict(await join(body), "owner", want, `join with ${name}`, "wrong-status", { body });

    // join, duplicate, second child
    const e1 = await must(owner, "owner", "POST", "/people/waitlist", "2xx", "join", {
      body: { teamId: team.id, guardianUserId, athleteId: guardianKid.id, note: "e2e sibling" },
    });
    const w1 = rec(e1.json);
    removeLater(str(w1.id));
    expect(str(w1.id)).toMatch(/^wle_|^wait|_/);
    expect(w1.teamId).toBe(team.id);
    expect(["waiting", "offered"]).toContain(w1.status);
    expect(["sibling", "returning", "standard"]).toContain(w1.priority);
    verdict(
      await join({ athleteId: guardianKid.id }),
      "owner",
      [412],
      "join the same waitlist twice",
    );
    const child2 = { firstName: `Zed${alpha()}`, lastName: guardianKid.lastName, dateOfBirth: dob };
    const e2 = await must(
      owner,
      "owner",
      "POST",
      "/people/waitlist",
      "2xx",
      "join with a new child",
      { body: { teamId: team.id, guardianUserId, child: child2, priority: "standard" } },
    );
    removeLater(str(rec(e2.json).id));
    verdict(
      await join({ child: { ...child2, firstName: child2.firstName.toUpperCase() } }),
      "owner",
      [412],
      "the same child, different case",
    );
    expect((await findEntry(str(w1.id)))?.id, "the entry is on the waitlist board").toBe(w1.id);
    const board = arr(
      rec((await owner.get("/people/waitlist", { query: { teamId: team.id } })).json).teams,
    )[0];
    expect(Number(board?.waiting) + Number(board?.openOffers)).toBeGreaterThanOrEqual(2);
    expect(Number(board?.free)).toBeLessThanOrEqual(Number(board?.capacity));

    // roles (waitlist.manage)
    for (const p of NOT_CRM) {
      verdict(
        await join(
          { child: { firstName: "Nope", lastName: "Nope", dateOfBirth: dob } },
          await as(p),
        ),
        p,
        [403, 404],
        `join as ${p}`,
      );
      verdict(await (await as(p)).get("/people/waitlist"), p, [403, 404], `waitlist board as ${p}`);
      verdict(await (await as(p)).get("/people/offers"), p, [403, 404], `offers list as ${p}`);
      verdict(
        await (await as(p)).post("/people/waitlist/run", {}),
        p,
        [403, 404],
        `run the sweep as ${p}`,
      );
      verdict(
        await (await as(p)).post(`/people/waitlist/${str(w1.id)}/offer`, { reason: "x" }),
        p,
        [403, 404],
        `offer as ${p}`,
      );
      verdict(
        await (await as(p)).put(`/people/waitlist/${str(w1.id)}/remove`, { reason: "x" }),
        p,
        [403, 404],
        `remove as ${p}`,
      );
    }
    expect((await findEntry(str(w1.id)))?.status, "denied personas changed nothing").toBe(
      w1.status,
    );
    for (const p of CRM.filter((x) => x !== "owner"))
      verdict(await (await as(p)).get("/people/waitlist"), p, "2xx", `waitlist board as ${p}`);

    // idempotency
    const key = `e2e-${hex(8)}`;
    const k = { athleteId: (await makeChild(owner, cleanup, dob)).id };
    const j1 = await must(owner, "owner", "POST", "/people/waitlist", "2xx", "join #1", {
      body: { teamId: team.id, guardianUserId, ...k },
      idempotencyKey: key,
    });
    removeLater(str(rec(j1.json).id));
    const j2 = await step(owner, "owner", "POST", "/people/waitlist", "2xx", "join replay", {
      body: { teamId: team.id, guardianUserId, ...k },
      idempotencyKey: key,
    });
    expect(rec(j2.json).id).toBe(rec(j1.json).id);
    verdict(
      await owner.post(
        "/people/waitlist",
        { teamId: team.id, guardianUserId, ...k },
        { idempotencyKey: false },
      ),
      "owner",
      [400],
      "missing Idempotency-Key",
    );

    // offer (out of turn needs a reason), extend, list, withdraw
    let offerId = str(w1.offerId);
    if (w1.status === "waiting") {
      verdict(
        await owner.post(`/people/waitlist/${str(w1.id)}/offer`, {
          expiresAt: hoursFromNow(-1),
          reason: "e2e",
        }),
        "owner",
        [400, 412],
        "offer with a deadline in the past",
      );
      const o = await must(
        owner,
        "owner",
        "POST",
        `/people/waitlist/${str(w1.id)}/offer`,
        "2xx",
        "offer a place",
        { body: { reason: "e2e out of turn" } },
      );
      offerId = str(rec(o.json).id);
      expect(rec(o.json).state).toBe("sent");
      expect(rec(o.json).waitlistEntryId).toBe(w1.id);
      expect(Date.parse(str(rec(o.json).expiresAt))).toBeGreaterThan(Date.now());
      verdict(
        await owner.post(`/people/waitlist/${str(w1.id)}/offer`, { reason: "again" }),
        "owner",
        [412],
        "offer to a child who already holds an offer",
      );
      expect((await findEntry(str(w1.id)))?.status).toBe("offered");
    }
    test.skip(!offerId, "the sweep already offered the place and no offer id is visible");
    const offers = await must(owner, "owner", "GET", "/people/offers", "2xx", "offers list");
    expect(ids(offers, "offers")).toContain(offerId);
    expect(
      ids(
        await owner.get("/people/offers", { query: { state: "sent", teamId: team.id } }),
        "offers",
      ),
    ).toContain(offerId);
    expect(
      ids(
        await owner.get("/people/offers", { query: { state: "accepted", teamId: team.id } }),
        "offers",
      ),
    ).not.toContain(offerId);
    verdict(
      await owner.get("/people/offers", { query: { state: "bogus" } }),
      "owner",
      [200, 400],
      "offers filter with an unknown state",
    );
    const later = hoursFromNow(24 * 6);
    const ext = await must(
      owner,
      "owner",
      "PUT",
      `/people/offers/${offerId}/extend`,
      "2xx",
      "extend",
      { body: { expiresAt: later } },
    );
    expect(Math.abs(Date.parse(str(rec(ext.json).expiresAt)) - Date.parse(later))).toBeLessThan(
      1000,
    );
    verdict(
      await owner.put(`/people/offers/${offerId}/extend`, { expiresAt: hoursFromNow(-5) }),
      "owner",
      [400],
      "extend into the past",
    );
    verdict(
      await owner.put(`/people/offers/${offerId}/extend`, { expiresAt: "whenever" }),
      "owner",
      [400],
      "extend to a non-date",
    );
    verdict(
      await owner.put(`/people/offers/${GHOST("ofr")}/extend`, { expiresAt: later }),
      "owner",
      [404],
      "extend an unknown offer",
    );
    for (const p of NOT_CRM) {
      verdict(
        await (await as(p)).put(`/people/offers/${offerId}/extend`, { expiresAt: later }),
        p,
        [403, 404],
        `extend as ${p}`,
      );
      verdict(
        await (await as(p)).put(`/people/offers/${offerId}/withdraw`, { reason: "x" }),
        p,
        [403, 404],
        `withdraw as ${p}`,
      );
    }
    verdict(
      await owner.put(`/people/offers/${offerId}/withdraw`, {}),
      "owner",
      [400],
      "withdraw needs a reason",
    );
    verdict(
      await owner.put(`/people/offers/${offerId}/respond`, {
        accept: false,
        reason: "r".repeat(501),
      }),
      "owner",
      [400],
      "respond with a huge reason",
    );
    const wd = await must(
      owner,
      "owner",
      "PUT",
      `/people/offers/${offerId}/withdraw`,
      "2xx",
      "withdraw",
      { body: { reason: "e2e withdraw" } },
    );
    expect(rec(wd.json).state).toBe("withdrawn");
    verdict(
      await owner.put(`/people/offers/${offerId}/withdraw`, { reason: "again" }),
      "owner",
      [412],
      "withdraw twice",
    );
    verdict(
      await owner.put(`/people/offers/${offerId}/extend`, { expiresAt: later }),
      "owner",
      [412],
      "extend a withdrawn offer",
    );
    verdict(
      await owner.put(`/people/offers/${offerId}/respond`, { accept: true }),
      "owner",
      [412],
      "respond to a withdrawn offer",
    );

    // respond: decline path, then accept path (places the child)
    const declineKid = await makeChild(owner, cleanup, dob);
    const d = await must(owner, "owner", "POST", "/people/waitlist", "2xx", "join (decline path)", {
      body: {
        teamId: team.id,
        guardianUserId: declineKid.guardianUserId,
        athleteId: declineKid.id,
      },
    });
    removeLater(str(rec(d.json).id));
    const dOffer = await owner.post(`/people/waitlist/${str(rec(d.json).id)}/offer`, {
      reason: "e2e",
    });
    if (dOffer.ok) {
      const id = str(rec(dOffer.json).id);
      verdict(
        await (await as("coach")).put(`/people/offers/${id}/respond`, { accept: false }),
        "coach",
        [403, 404],
        "a coach answers a family's offer",
        "isolation",
      );
      verdict(
        await (await as("guardian")).put(`/people/offers/${id}/respond`, { accept: false }),
        "guardian",
        [404],
        "an unrelated guardian answers the offer",
        "isolation",
      );
      const no = await must(
        owner,
        "owner",
        "PUT",
        `/people/offers/${id}/respond`,
        "2xx",
        "decline on the family's behalf",
        { body: { accept: false, reason: "moved away" } },
      );
      expect(rec(no.json).state).toBe("declined");
      verdict(
        await owner.put(`/people/offers/${id}/respond`, { accept: true }),
        "owner",
        [412],
        "accept after declining",
      );
    } else verdict(dOffer, "owner", [412], "offer when the place is gone");

    const yesKid = await makeChild(owner, cleanup, dob);
    const y = await must(owner, "owner", "POST", "/people/waitlist", "2xx", "join (accept path)", {
      body: { teamId: team.id, guardianUserId: yesKid.guardianUserId, athleteId: yesKid.id },
    });
    removeLater(str(rec(y.json).id));
    const yOffer = await owner.post(`/people/waitlist/${str(rec(y.json).id)}/offer`, {
      reason: "e2e",
    });
    if (yOffer.ok) {
      const id = str(rec(yOffer.json).id);
      const yes = await must(
        owner,
        "owner",
        "PUT",
        `/people/offers/${id}/respond`,
        "2xx",
        "accept on the family's behalf",
        { body: { accept: true } },
      );
      expect(rec(yes.json).state).toBe("accepted");
      expect(str(rec(yes.json).enrollmentId)).toMatch(/^enr_/);
      const enr = arr(
        rec((await owner.get(`/people/athletes/${yesKid.id}`)).json).enrollments,
      ).find((e) => e.teamId === team.id && !e.endedOn);
      expect(enr, "accepting placed the child").toBeTruthy();
      cleanup.add("end placed", () =>
        owner.put(`/people/enrollments/${str(enr?.id)}/end`, { reason: "other" }),
      );
      verdict(
        await owner.put(`/people/offers/${id}/respond`, { accept: false }),
        "owner",
        [412],
        "decline after accepting",
      );
      expect(
        (await findEntry(str(rec(y.json).id)))?.status,
        "the entry is closed once placed",
      ).not.toBe("waiting");
    } else verdict(yOffer, "owner", [412], "offer when the place is gone");

    // remove + the sweep on demand
    const rm = await must(
      owner,
      "owner",
      "PUT",
      `/people/waitlist/${str(rec(e2.json).id)}/remove`,
      "2xx",
      "remove from the waitlist",
      { body: { reason: "e2e remove" } },
    );
    expect(rec(rm.json).status).toBe("removed");
    verdict(
      await owner.put(`/people/waitlist/${str(rec(e2.json).id)}/remove`, { reason: "again" }),
      "owner",
      [412],
      "remove twice",
    );
    verdict(
      await owner.put(`/people/waitlist/${str(rec(e2.json).id)}/remove`, {}),
      "owner",
      [400],
      "remove needs a reason",
    );
    verdict(
      await owner.put(`/people/waitlist/${GHOST("wle")}/remove`, { reason: "x" }),
      "owner",
      [404],
      "remove an unknown entry",
    );
    verdict(
      await owner.post(`/people/waitlist/${GHOST("wle")}/offer`, { reason: "x" }),
      "owner",
      [404],
      "offer an unknown entry",
    );
    verdict(
      await owner.post(`/people/waitlist/${str(rec(e2.json).id)}/offer`, { reason: "x" }),
      "owner",
      [412],
      "offer a removed entry",
    );
    const run = await must(owner, "owner", "POST", "/people/waitlist/run", "2xx", "run the sweep", {
      body: { teamId: team.id },
    });
    expect(Array.isArray(rec(run.json).offered)).toBe(true);
    expect(Array.isArray(rec(run.json).expired)).toBe(true);
    verdict(
      await owner.post("/people/waitlist/run", { teamId: GHOST("tea") }),
      "owner",
      [404],
      "sweep an unknown team",
    );
    verdict(
      await owner.post("/people/waitlist/run", { teamId: "nope" }),
      "owner",
      [400],
      "sweep a malformed team id",
    );
    for (const o of arr(rec(run.json).offered))
      cleanup.add("withdraw swept offer", () =>
        owner.put(`/people/offers/${str(o.id)}/withdraw`, { reason: "e2e cleanup" }),
      );
  });

  test("waitlist and offers: tenant isolation and the family view", async ({
    as,
    tenantB,
    cleanup,
  }) => {
    const owner = await as("owner");
    const picks = await enrollableTeams(owner, 3, 1);
    test.skip(picks.length === 0, "no seeded team with free places that accepts a child");
    const { team, dob } = picks[0]!;
    const kid = await makeChild(owner, cleanup, dob);
    const e = await must(owner, "owner", "POST", "/people/waitlist", "2xx", "join", {
      body: { teamId: team.id, guardianUserId: kid.guardianUserId, athleteId: kid.id },
    });
    const eid = str(rec(e.json).id);
    cleanup.add("remove", () =>
      owner.put(`/people/waitlist/${eid}/remove`, { reason: "e2e cleanup" }),
    );
    const o = await owner.post(`/people/waitlist/${eid}/offer`, { reason: "e2e" });
    const oid = o.ok ? str(rec(o.json).id) : GHOST("ofr");
    if (o.ok)
      cleanup.add("withdraw", () =>
        owner.put(`/people/offers/${oid}/withdraw`, { reason: "e2e cleanup" }),
      );

    const bw = await tenantB.get("/people/waitlist");
    verdict(bw, "tenantB", "2xx", "B waitlist board");
    flag(bw, "tenantB", "isolation", "B's waitlist lists A's entry", !bw.text.includes(eid));
    const bo = await tenantB.get("/people/offers");
    verdict(bo, "tenantB", "2xx", "B offers");
    flag(bo, "tenantB", "isolation", "B's offers list A's offer", !bo.text.includes(oid));
    verdict(
      await tenantB.get("/people/waitlist", { query: { teamId: team.id } }),
      "tenantB",
      [200, 404],
      "B waitlist for A's team",
    );
    verdict(
      await tenantB.post("/people/waitlist", {
        teamId: team.id,
        guardianUserId: kid.guardianUserId,
        athleteId: kid.id,
      }),
      "tenantB",
      [404],
      "B joins A's team",
      "isolation",
    );
    verdict(
      await tenantB.post(`/people/waitlist/${eid}/offer`, { reason: "x" }),
      "tenantB",
      [404],
      "B offers A's entry",
      "isolation",
    );
    verdict(
      await tenantB.put(`/people/waitlist/${eid}/remove`, { reason: "x" }),
      "tenantB",
      [404],
      "B removes A's entry",
      "isolation",
    );
    for (const [m, path, body] of [
      ["PUT", `/people/offers/${oid}/extend`, { expiresAt: hoursFromNow(200) }],
      ["PUT", `/people/offers/${oid}/withdraw`, { reason: "x" }],
      ["PUT", `/people/offers/${oid}/respond`, { accept: true }],
    ] as const)
      verdict(
        await tenantB.call(m, path, { body }),
        "tenantB",
        [404],
        `B ${m} ${pattern(path)}`,
        "isolation",
        { body },
      );
    verdict(
      await tenantB.post("/people/waitlist/run", { teamId: team.id }),
      "tenantB",
      [404],
      "B sweeps A's team",
      "isolation",
    );
    expect(
      (await owner.get("/people/waitlist", { query: { teamId: team.id } })).text,
      "A's entry is still there",
    ).toContain(eid);

    // the family's own view
    const fam = await must(
      await as("guardian"),
      "guardian",
      "GET",
      "/people/family/enrollment",
      "2xx",
      "family enrollment view",
    );
    for (const k of ["registrations", "waitlist", "offers"])
      expect(Array.isArray(rec(fam.json)[k]), `${k} is a list`).toBe(true);
    flag(
      fam,
      "guardian",
      "isolation",
      "the family view shows another family's waitlist entry",
      !fam.text.includes(eid),
    );
    verdict(
      await (await as("coach")).get("/people/family/enrollment"),
      "coach",
      [200, 403, 404],
      "family view as a coach",
    );
  });

  // --- CRM: trials --------------------------------------------------------------------------------
  test("trials: schedule a session, invite, capacity, transitions, roles, isolation", async ({
    as,
    tenantB,
    cleanup,
  }) => {
    const owner = await as("owner");
    const board = await must(owner, "owner", "GET", "/people/trials", "2xx", "trials board");
    const teams = arr(rec(board.json).teams);
    test.skip(teams.length === 0, "no team the caller can run trials for");
    const team = teams[0]!;
    const teamId = str(team.id);
    for (const k of ["slots", "candidates", "teams"])
      expect(Array.isArray(rec(board.json)[k])).toBe(true);
    const startsAt = new Date(Date.now() + 3 * 86_400_000).toISOString();
    const slotBody = { teamId, startsAt, durationMinutes: 60, capacity: 2, venue: "E2E pitch" };

    // validation
    const bad: [string, Record<string, unknown>][] = [
      ["a start in the past", { startsAt: new Date(Date.now() - 3_600_000).toISOString() }],
      ["a start that is not a date", { startsAt: "tomorrow" }],
      ["a duration under 30 minutes", { durationMinutes: 10 }],
      ["a duration over 3 hours", { durationMinutes: 181 }],
      ["a fractional duration", { durationMinutes: 45.5 }],
      ["capacity 0", { capacity: 0 }],
      ["capacity 41", { capacity: 41 }],
    ];
    for (const [name, patch] of bad)
      verdict(
        await owner.post("/people/trials/slots", { ...slotBody, ...patch }),
        "owner",
        [400],
        `slot with ${name}`,
        "wrong-status",
        { body: patch },
      );
    verdict(
      await owner.post("/people/trials/slots", { ...slotBody, teamId: GHOST("tea") }),
      "owner",
      [404],
      "slot for an unknown team",
    );
    verdict(
      await owner.post("/people/trials/slots", { startsAt }),
      "owner",
      [400],
      "slot with missing fields",
    );

    const slot = await must(
      owner,
      "owner",
      "POST",
      "/people/trials/slots",
      "2xx",
      "schedule a session",
      { body: slotBody },
    );
    const s = rec(slot.json);
    const slotId = str(s.id);
    expect(s.teamId).toBe(teamId);
    expect(s.capacity).toBe(2);
    expect(s.past).toBe(false);
    expect(s.venue).toBe("E2E pitch");
    expect(Date.parse(str(s.endsAt)) - Date.parse(str(s.startsAt))).toBe(3_600_000);
    expect(ids(await owner.get("/people/trials"), "slots")).toContain(slotId);

    const guardian = {
      firstName: "Gia",
      lastName: "Trial",
      email: `e2e-${hex()}@e2e.invalid`,
      phone: phone(),
    };
    const child = (n = alpha(5)) => ({
      firstName: `Tri${n}`,
      lastName: `Sentinel${alpha(4)}`,
      dateOfBirth: `${YEAR - 10}-05-05`,
      gender: "male",
    });
    const invite = (body: Record<string, unknown>, c = owner, key?: string) =>
      c.post(
        "/people/trials/candidates",
        { slotId, child: child(), guardian, ...body },
        key ? { idempotencyKey: key } : undefined,
      );
    const c1child = child();
    const c1 = await must(
      owner,
      "owner",
      "POST",
      "/people/trials/candidates",
      "2xx",
      "invite a child",
      { body: { slotId, child: c1child, guardian } },
    );
    const cand = rec(c1.json);
    const cid = str(cand.id);
    expect(cand.slotId).toBe(slotId);
    expect(cand.status).toBe("invited");
    expect(rec(cand.can).attend, "can't attend before the session starts").toBe(false);
    verdict(await invite({ child: c1child }), "owner", [412], "invite the same child twice");
    const key = `e2e-${hex(8)}`;
    const second = child();
    const i1 = await must(owner, "owner", "POST", "/people/trials/candidates", "2xx", "invite #2", {
      body: { slotId, child: second, guardian },
      idempotencyKey: key,
    });
    const i2 = await step(
      owner,
      "owner",
      "POST",
      "/people/trials/candidates",
      "2xx",
      "invite replay",
      { body: { slotId, child: second, guardian }, idempotencyKey: key },
    );
    expect(rec(i2.json).id).toBe(rec(i1.json).id);
    verdict(await invite({}), "owner", [412], "the session is full");
    const refreshed = arr(rec((await owner.get("/people/trials")).json).slots).find(
      (x) => x.id === slotId,
    );
    expect(refreshed?.invited).toBe(2);
    const badInvite: [string, Record<string, unknown>][] = [
      ["no child name", { child: { ...child(), firstName: "" } }],
      ["a bad birth date", { child: { ...child(), dateOfBirth: "05/05/2015" } }],
      ["an unknown gender", { child: { ...child(), gender: "x" } }],
      ["no guardian name", { guardian: { ...guardian, firstName: "", lastName: "" } }],
      ["a bad guardian email", { guardian: { ...guardian, email: "mum" } }],
    ];
    for (const [name, patch] of badInvite)
      verdict(await invite(patch), "owner", [400], `invite with ${name}`, "wrong-status", {
        body: patch,
      });
    verdict(await invite({ slotId: GHOST("tsl") }), "owner", [404], "invite to an unknown session");

    // transitions are ordered: attendance -> decision -> convert
    verdict(
      await owner.put(`/people/trials/candidates/${cid}/attendance`, { attended: true }),
      "owner",
      [412],
      "attendance before the session starts",
    );
    verdict(
      await owner.put(`/people/trials/candidates/${cid}/decision`, { decision: "offer" }),
      "owner",
      [412],
      "decide before attendance",
    );
    verdict(
      await owner.put(`/people/trials/candidates/${cid}/decision`, { decision: "maybe" }),
      "owner",
      [400],
      "unknown decision",
    );
    verdict(
      await owner.put(`/people/trials/candidates/${cid}/convert`),
      "owner",
      [412],
      "convert before an offer",
    );
    verdict(
      await owner.put(`/people/trials/candidates/${GHOST("tcd")}/attendance`, { attended: true }),
      "owner",
      [404],
      "unknown candidate",
    );

    // roles: leads.manage runs trials; a coach reads their team's board without the guardian's contact
    // Each persona schedules on a team from its own board (a branch manager reaches only their branch).
    await matrix(as, CRM, "schedule a session", async (c) => {
      const own = arr(rec((await c.get("/people/trials")).json).teams)[0];
      return c.post("/people/trials/slots", {
        ...slotBody,
        teamId: own ? str(own.id) : teamId,
        startsAt: new Date(Date.now() + 5 * 86_400_000).toISOString(),
      });
    });
    for (const p of ["finance", "medical", "guardian", "athlete"] as const) {
      verdict(await (await as(p)).get("/people/trials"), p, [403, 404], `trials board as ${p}`);
      verdict(await invite({}, await as(p)), p, [403, 404], `invite as ${p}`);
    }
    const coach = await (await as("coach")).get("/people/trials");
    verdict(coach, "coach", [200, 403], "trials board as a coach");
    if (coach.ok) {
      flag(
        coach,
        "coach",
        "isolation",
        "a coach sees a trialist guardian's email",
        !coach.text.includes(guardian.email),
      );
      verdict(
        await (await as("coach")).post("/people/trials/slots", slotBody),
        "coach",
        [403, 404],
        "a coach schedules a session",
      );
    }

    // seeded past candidates walk the whole chain (attendance -> decision -> convert)
    const past = arr(rec((await owner.get("/people/trials")).json).candidates).find(
      (x) => rec(x.can).attend === true,
    );
    if (past) {
      const pid = str(past.id);
      const att = await must(
        owner,
        "owner",
        "PUT",
        `/people/trials/candidates/${pid}/attendance`,
        "2xx",
        "record attendance",
        { body: { attended: true } },
      );
      expect(rec(att.json).status).toBe("attended");
      verdict(
        await owner.put(`/people/trials/candidates/${pid}/decision`, { decision: "decline" }),
        "owner",
        [400],
        "decline needs a note",
      );
      const off = await must(
        owner,
        "owner",
        "PUT",
        `/people/trials/candidates/${pid}/decision`,
        "2xx",
        "offer",
        { body: { decision: "offer", note: "great trial" } },
      );
      expect(rec(off.json).decision).toBe("offer");
      const conv = await must(
        owner,
        "owner",
        "PUT",
        `/people/trials/candidates/${pid}/convert`,
        "2xx",
        "convert",
      );
      const regId = str(rec(conv.json).registrationId);
      expect(regId).toMatch(/^rgn_/);
      cleanup.add("withdraw converted registration", () =>
        owner.put(`/people/registrations/${regId}/decision`, { decision: "withdraw" }),
      );
      expect(
        rec(
          (
            await step(
              owner,
              "owner",
              "PUT",
              `/people/trials/candidates/${pid}/convert`,
              "2xx",
              "convert twice is a replay",
            )
          ).json,
        ).registrationId,
      ).toBe(regId);
      verdict(
        await owner.put(`/people/trials/candidates/${pid}/decision`, {
          decision: "decline",
          note: "x",
        }),
        "owner",
        [412],
        "decide after conversion",
      );
    } else
      test.info().annotations.push({
        type: "gap",
        description:
          "no past trial candidate in the seed: attendance / decision / convert not exercised",
      });

    // tenant B
    const bt = await tenantB.get("/people/trials");
    verdict(bt, "tenantB", [200, 403], "B trials board");
    flag(
      bt,
      "tenantB",
      "isolation",
      "B's trials board lists A's session",
      !bt.text.includes(slotId),
    );
    verdict(
      await tenantB.post("/people/trials/slots", slotBody),
      "tenantB",
      [404, 403],
      "B schedules on A's team",
      "isolation",
    );
    verdict(
      await tenantB.post("/people/trials/candidates", { slotId, child: child(), guardian }),
      "tenantB",
      [404, 403],
      "B invites to A's session",
      "isolation",
    );
    verdict(
      await tenantB.put(`/people/trials/candidates/${cid}/attendance`, { attended: true }),
      "tenantB",
      [404, 403],
      "B records attendance on A's candidate",
      "isolation",
    );
    verdict(
      await tenantB.put(`/people/trials/candidates/${cid}/decision`, { decision: "offer" }),
      "tenantB",
      [404, 403],
      "B decides A's candidate",
      "isolation",
    );
    verdict(
      await tenantB.put(`/people/trials/candidates/${cid}/convert`),
      "tenantB",
      [404, 403],
      "B converts A's candidate",
      "isolation",
    );
  });
});

/** Only the owner / admin / front desk / branch manager can read transfers; B and families can't touch them. */
async function matrixNone(
  as: (p: PersonaKey) => Promise<ApiClient>,
  transferId: string,
): Promise<void> {
  for (const p of ["coach", "guardian", "athlete", "medical", "finance"] as const) {
    const r = await (await as(p)).get("/people/transfers");
    verdict(r, p, [200, 403, 404], `transfers list as ${p}`);
    if (r.ok)
      flag(r, p, "isolation", `${p} sees another athlete's transfer`, !r.text.includes(transferId));
  }
}
