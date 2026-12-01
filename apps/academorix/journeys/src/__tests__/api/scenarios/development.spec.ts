import { asRecord, type ApiClient, type ApiResponse } from "../support/api-client";
import { unique, type Cleanup } from "../support/create";
import { record, type Severity } from "../support/findings";
import { expect, test } from "../support/fixtures";

/*
 * development: goals, player card + assessments, performance tests, pathways, awards, scouting,
 * share links, special cards, card settings, wearable suggestions.
 *
 * Roles come from packages/figentra/iam/src/academorix/roles.ts; rules from services/academorix/coaching/player-development (AGENTS.md).
 * Every unexpected result is written to the findings report (local `flag`) and the test still
 * fails on the correct expectation. Records that have no delete (pathways, prospects, test
 * sessions, special cards, award templates) are named `e2e-…` and archived/inactivated where the
 * API allows it; the rest stay behind and are listed in the scenario report.
 */
const SERVICE = "development";
const DENIED = [401, 403, 404];

// --- local helpers (shared helpers are owned by another agent) ----------------------------------
const arr = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.map(asRecord) : []);
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const day = (offset: number): string =>
  new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
const month = (): string => new Date().toISOString().slice(0, 7);
/** A well-formed public id nobody owns (first base32 char is 0, so it decodes to a uuid). */
const missingId = (prefix: string): string =>
  `${prefix}_0${Array.from({ length: 25 }, () => "0123456789abcdefghjkmnpqrstvwxyz"[Math.floor(Math.random() * 32)]).join("")}`;

function flag(
  res: ApiResponse,
  persona: string,
  summary: string,
  severity: Severity = "wrong-status",
  body?: unknown,
): void {
  record({
    severity: res.status >= 500 ? "5xx" : severity,
    check: "scenario",
    service: SERVICE,
    endpoint: `${res.method} ${res.path}`,
    method: res.method,
    path: res.path,
    persona,
    summary,
    request: { body },
    res,
  });
}

/** Assert `cond`; when it fails, record a finding first. */
function must(
  res: ApiResponse,
  persona: string,
  cond: boolean,
  summary: string,
  severity: Severity = "wrong-status",
  body?: unknown,
): void {
  if (!cond) flag(res, persona, summary, severity, body);
  expect(
    cond,
    `${summary} :: ${res.method} ${res.path} -> ${res.status} ${res.code ?? ""} ${res.message ?? ""}`,
  ).toBe(true);
}
const ok = (
  res: ApiResponse,
  persona: string,
  what: string,
  body?: unknown,
): Record<string, unknown> => {
  must(
    res,
    persona,
    res.status >= 200 && res.status < 300,
    `${what} should succeed`,
    "wrong-status",
    body,
  );
  return asRecord(res.json);
};
const refused = (
  res: ApiResponse,
  persona: string,
  what: string,
  statuses: number[] = DENIED,
): void =>
  must(res, persona, statuses.includes(res.status), `${what}: expected ${statuses.join("/")}`);
/** A 4xx with a stable error code (validation). */
const invalid = (res: ApiResponse, persona: string, what: string, body?: unknown): void =>
  must(
    res,
    persona,
    res.status >= 400 && res.status < 500 && !!res.code,
    `${what}: expected a 4xx with an error code`,
    "wrong-status",
    body,
  );
const precondition = (res: ApiResponse, persona: string, what: string): void =>
  must(
    res,
    persona,
    res.status === 400 || res.status === 412 || res.status === 409,
    `${what}: expected failed_precondition/aborted/invalid_argument`,
  );
const noServerError = (res: ApiResponse, persona: string, what: string): void =>
  must(res, persona, res.status < 500, `${what}: no server error`, "5xx");

interface World {
  athleteId: string;
  athleteName: string;
  teamId: string;
  enrollmentId: string;
  sportKey: string;
  age: number;
}

/** First athlete a client can see that has a live placement. */
async function discover(client: ApiClient): Promise<World | null> {
  const list = arr(asRecord((await client.get("/people/athletes")).json).items);
  for (const it of list) {
    const athlete = asRecord(it.athlete);
    for (const team of arr(it.teams)) {
      const roster = arr(
        asRecord((await client.get(`/people/teams/${str(team.id)}/roster`)).json).entries,
      );
      const hit = roster.find(
        (e) => str(asRecord(e.athlete).id) === str(athlete.id) && !asRecord(e.enrollment).endedOn,
      );
      if (hit)
        return {
          athleteId: str(athlete.id),
          athleteName: `${str(athlete.firstName)} ${str(athlete.lastName)}`,
          teamId: str(team.id),
          enrollmentId: str(asRecord(hit.enrollment).id),
          sportKey: str(team.sportKey),
          age: Number(it.age ?? 0),
        };
    }
  }
  return null;
}

/**
 * The seeded athlete may already hold active goals and the active-goal limit is tenant state:
 * raise it for this test and put it back afterwards.
 */
async function roomForGoals(owner: ApiClient, cleanup: Cleanup): Promise<void> {
  const limit = Number(
    asRecord((await owner.get("/development/settings/goals")).json).goalLimit ?? 3,
  );
  cleanup.add("restore goal limit", () =>
    owner.put("/development/settings/goals", { goalLimit: limit }),
  );
  ok(await owner.put("/development/settings/goals", { goalLimit: 10 }), "owner", "raise the limit");
}

let coachWorldP: Promise<World | null> | undefined;
const coachWorld = (coach: ApiClient) => (coachWorldP ??= discover(coach));

const milestone = (title: string, dueDate = day(30)) => ({
  type: "milestone",
  title,
  dueDate,
  target: {
    attribute: null,
    metricKey: null,
    unit: null,
    direction: "higher",
    commitment: null,
    baseline: null,
    target: null,
  },
});

// ------------------------------------------------------------------------------------------------
test.describe("development goals", () => {
  // The tests below change the tenant-wide active-goal limit; running them side by side would race.
  test.describe.configure({ mode: "serial" });
  test("lifecycle: create, idempotent retry, read, list, check-in, extend, confirm, drop, limit", async ({
    as,
    cleanup,
  }) => {
    const coach = await as("coach");
    const owner = await as("owner");
    const w = await coachWorld(coach);
    test.skip(!w, "the coach has no athlete with a placement in the seed");
    const athleteId = w!.athleteId;

    // The active-goal limit is tenant state: raise it for this run and put it back after.
    const settings = ok(
      await owner.get("/development/settings/goals"),
      "owner",
      "read goal settings",
    );
    const originalLimit = Number(settings.goalLimit ?? 3);
    cleanup.add("restore goal limit", () =>
      owner.put("/development/settings/goals", { goalLimit: originalLimit }),
    );
    ok(
      await owner.put("/development/settings/goals", { goalLimit: 10 }),
      "owner",
      "raise the limit",
    );

    const title = unique("goal");
    const key = `e2e-goal-${Date.now()}-a`;
    const body = { athleteId, ...milestone(title) };
    const created = await coach.post("/development/goals", body, { idempotencyKey: key });
    const g = ok(created, "coach", "coach creates a goal", body);
    const goalId = str(g.id);
    cleanup.add("drop goal", () =>
      owner.put(`/development/goals/${goalId}/drop`, { reason: "e2e cleanup" }),
    );
    must(
      created,
      "coach",
      goalId.startsWith("gol_"),
      "goal id carries the gol_ prefix",
      "schema-gap",
    );
    must(created, "coach", g.status === "active", "a coach's goal starts active");
    must(
      created,
      "coach",
      g.title === title && g.type === "milestone",
      "response echoes title and type",
    );

    // Idempotency: the same key answers the same goal and adds no second row.
    const again = ok(
      await coach.post("/development/goals", body, { idempotencyKey: key }),
      "coach",
      "retry with the same key",
    );
    must(created, "coach", str(again.id) === goalId, "same Idempotency-Key returns the same goal");
    const list = ok(
      await coach.get(`/development/athletes/${athleteId}/goals`),
      "coach",
      "list the athlete's goals",
    );
    const mine = arr(list.current).filter((x) => x.title === title);
    must(created, "coach", mine.length === 1, "no duplicate goal after a retry");
    must(created, "coach", Number(list.activeCount) >= 1, "activeCount counts the new goal");

    const detail = ok(await coach.get(`/development/goals/${goalId}`), "coach", "read the goal");
    must(
      created,
      "coach",
      detail.id === goalId && Array.isArray(detail.timeline),
      "detail has id and a timeline",
    );

    // Check-ins: ok today, rejected in the future and before the goal started.
    const ci = ok(
      await coach.post(`/development/goals/${goalId}/check-ins`, {
        date: day(0),
        note: "e2e check-in",
      }),
      "coach",
      "check in",
    );
    must(created, "coach", Number(ci.checkIns) === 1, "check-in count is 1");
    invalid(
      await coach.post(`/development/goals/${goalId}/check-ins`, { date: day(3), note: "future" }),
      "coach",
      "future check-in",
    );
    invalid(
      await coach.post(`/development/goals/${goalId}/check-ins`, { date: day(-400), note: "past" }),
      "coach",
      "check-in before start",
    );
    invalid(
      await coach.post(`/development/goals/${goalId}/check-ins`, { date: day(0) }),
      "coach",
      "check-in with no value or note",
    );
    invalid(
      await coach.post(`/development/goals/${goalId}/check-ins`, { date: day(0), value: -1 }),
      "coach",
      "negative value",
    );
    invalid(
      await coach.post(`/development/goals/${goalId}/check-ins`, { date: "yesterday", note: "x" }),
      "coach",
      "bad date format",
    );

    // Only guardians cheer.
    refused(
      await coach.post(`/development/goals/${goalId}/cheers`, { message: "go" }),
      "coach",
      "a coach cannot cheer",
      [403],
    );

    // Extend: later date ok, earlier or equal rejected.
    invalid(
      await coach.put(`/development/goals/${goalId}/extend`, { dueDate: day(10) }),
      "coach",
      "extend to an earlier date",
    );
    invalid(
      await coach.put(`/development/goals/${goalId}/extend`, { dueDate: day(-1) }),
      "coach",
      "extend into the past",
    );
    const ext = ok(
      await coach.put(`/development/goals/${goalId}/extend`, { dueDate: day(60), reason: "e2e" }),
      "coach",
      "extend",
    );
    must(created, "coach", ext.dueDate === day(60), "due date moved");

    // Confirm the milestone: active -> achieved, then terminal.
    const done = ok(
      await coach.put(`/development/goals/${goalId}/confirm`),
      "coach",
      "confirm milestone",
    );
    must(created, "coach", done.status === "achieved", "confirmed milestone is achieved");
    precondition(await coach.put(`/development/goals/${goalId}/confirm`), "coach", "confirm twice");
    precondition(
      await coach.post(`/development/goals/${goalId}/check-ins`, { date: day(0), note: "late" }),
      "coach",
      "check-in on an achieved goal",
    );
    precondition(
      await coach.put(`/development/goals/${goalId}/drop`, { reason: "too late" }),
      "coach",
      "drop an achieved goal",
    );
    const after = ok(
      await coach.get(`/development/athletes/${athleteId}/goals`),
      "coach",
      "list after achieving",
    );
    must(
      created,
      "coach",
      arr(after.past).some((x) => x.id === goalId),
      "the achieved goal moves to `past`",
    );

    // Second goal: drop needs a reason, then is terminal.
    const g2 = ok(
      await coach.post("/development/goals", { athleteId, ...milestone(unique("goal")) }),
      "coach",
      "create a second goal",
    );
    const id2 = str(g2.id);
    invalid(
      await coach.put(`/development/goals/${id2}/drop`, { reason: "  " }),
      "coach",
      "drop without a reason",
    );
    const dropped = ok(
      await coach.put(`/development/goals/${id2}/drop`, { reason: "e2e" }),
      "coach",
      "drop",
    );
    must(created, "coach", dropped.status === "dropped", "dropped goal has status dropped");
    precondition(
      await coach.put(`/development/goals/${id2}/drop`, { reason: "again" }),
      "coach",
      "drop twice",
    );
    precondition(
      await coach.put(`/development/goals/${id2}/extend`, { dueDate: day(90) }),
      "coach",
      "extend a dropped goal",
    );
    // decision only applies to proposals
    precondition(
      await owner.put(`/development/goals/${id2}/decision`, { decision: "approve" }),
      "owner",
      "approve a non-proposal",
    );

    // The limit counts active goals: with the limit at the current count, the next one is refused.
    const g3 = ok(
      await coach.post("/development/goals", { athleteId, ...milestone(unique("goal")) }),
      "coach",
      "third goal",
    );
    cleanup.add("drop g3", () =>
      owner.put(`/development/goals/${str(g3.id)}/drop`, { reason: "e2e cleanup" }),
    );
    const active = Number(
      asRecord((await coach.get(`/development/athletes/${athleteId}/goals`)).json).activeCount,
    );
    if (active >= 1 && active <= 10) {
      ok(
        await owner.put("/development/settings/goals", { goalLimit: active }),
        "owner",
        "limit = active count",
      );
      precondition(
        await coach.post("/development/goals", { athleteId, ...milestone(unique("goal")) }),
        "coach",
        "create above the limit",
      );
    }
  });

  test("validation: bad input is a 4xx with a code, never a 5xx", async ({ as }) => {
    const coach = await as("coach");
    const w = await coachWorld(coach);
    test.skip(!w, "no athlete with a placement for the coach");
    const athleteId = w!.athleteId;
    const t = (patch: Record<string, unknown>) => ({
      athleteId,
      ...milestone(unique("v")),
      ...patch,
    });
    const cases: [string, Record<string, unknown>][] = [
      ["empty title", { title: "  " }],
      ["title over 80 chars", { title: "x".repeat(81) }],
      ["due date in the past", { dueDate: day(-3) }],
      ["due date today", { dueDate: day(0) }],
      ["due date over a year away", { dueDate: day(500) }],
      ["due date not a date", { dueDate: "soon" }],
      ["unknown goal type", { type: "bogus" }],
      ["skill goal without an attribute", { type: "skill" }],
      ["performance goal without a metric", { type: "performance" }],
      ["commitment without a kind", { type: "commitment" }],
      [
        "attendance commitment of 0",
        {
          type: "commitment",
          target: { ...milestone("x").target, commitment: "attendance", target: 0 },
        },
      ],
      [
        "check-ins commitment of 15 a week",
        {
          type: "commitment",
          target: { ...milestone("x").target, commitment: "checkins", target: 15 },
        },
      ],
      ["team the athlete is not in", { teamId: missingId("tea") }],
    ];
    for (const [name, patch] of cases) {
      const body = t(patch);
      invalid(await coach.post("/development/goals", body), "coach", name, body);
    }
    invalid(
      await coach.post("/development/goals", { ...t({}), athleteId: "not-an-id" }),
      "coach",
      "malformed athlete id",
    );
    refused(
      await coach.post("/development/goals", { ...t({}), athleteId: missingId("ath") }),
      "coach",
      "unknown athlete",
      [404],
    );
    // The Idempotency-Key header is mandatory on writes.
    invalid(
      await coach.post("/development/goals", t({}), { idempotencyKey: false }),
      "coach",
      "write without Idempotency-Key",
    );
    invalid(
      await coach.post("/development/goals", t({}), { idempotencyKey: "short" }),
      "coach",
      "malformed Idempotency-Key",
    );
    invalid(
      await coach.call("POST", "/development/goals", { rawBody: "{not json" }),
      "coach",
      "malformed JSON",
    );
    for (const bad of ["not-an-id", missingId("gol")]) {
      const r = await coach.get(`/development/goals/${bad}`);
      refused(r, "coach", `read goal ${bad}`, bad === "not-an-id" ? [400] : [404]);
    }
    invalid(
      await coach.put("/development/goals/not-an-id/drop", { reason: "x" }),
      "coach",
      "drop a malformed id",
    );
  });

  test("settings: owner changes the limit, others cannot, bad limits are refused", async ({
    as,
    cleanup,
  }) => {
    const owner = await as("owner");
    const before = ok(await owner.get("/development/settings/goals"), "owner", "read settings");
    const original = Number(before.goalLimit);
    cleanup.add("restore goal limit", () =>
      owner.put("/development/settings/goals", { goalLimit: original }),
    );
    must(
      await owner.get("/development/settings/goals"),
      "owner",
      before.canManage === true,
      "owner canManage",
    );

    const next = original === 5 ? 6 : 5;
    const put = ok(
      await owner.put("/development/settings/goals", { goalLimit: next }),
      "owner",
      "set the limit",
    );
    must(
      await owner.get("/development/settings/goals"),
      "owner",
      Number(put.goalLimit) === next,
      "response carries the new limit",
    );
    must(
      await owner.get("/development/settings/goals"),
      "owner",
      Number(asRecord((await owner.get("/development/settings/goals")).json).goalLimit) === next,
      "a later GET shows the new limit",
    );
    for (const bad of [0, 11, 2.5, -1])
      invalid(
        await owner.put("/development/settings/goals", { goalLimit: bad }),
        "owner",
        `limit ${bad}`,
      );
    invalid(
      await owner.put("/development/settings/goals", { goalLimit: "5" }),
      "owner",
      "limit as a string",
    );
    for (const p of [
      "coach",
      "frontDesk",
      "finance",
      "guardian",
      "athlete",
      "medical",
      "branchManager",
    ] as const) {
      const c = await as(p);
      refused(
        await c.put("/development/settings/goals", { goalLimit: 9 }),
        p,
        "change the limit",
        [403, 404],
      );
    }
    must(
      await owner.get("/development/settings/goals"),
      "owner",
      Number(asRecord((await owner.get("/development/settings/goals")).json).goalLimit) === next,
      "denied callers changed nothing",
      "isolation",
    );
  });

  test("role matrix: who can set, propose and decide goals", async ({ as, cleanup }) => {
    const owner = await as("owner");
    const coach = await as("coach");
    const w = await coachWorld(coach);
    test.skip(!w, "no athlete for the coach");
    const body = { athleteId: w!.athleteId, ...milestone(unique("matrix")) };
    await roomForGoals(owner, cleanup);

    // No goal permission at all: finance, front desk, medical, branch manager (goals.view only).
    for (const p of ["finance", "frontDesk", "medical", "branchManager"] as const) {
      const c = await as(p);
      refused(await c.post("/development/goals", body), p, "cannot create a goal", [403, 404]);
      refused(
        await c.put(`/development/goals/${missingId("gol")}/decision`, { decision: "approve" }),
        p,
        "cannot decide",
        [403, 404],
      );
    }
    // Owner and admin can create anywhere.
    for (const p of ["owner", "admin"] as const) {
      const c = await as(p);
      const g = ok(
        await c.post("/development/goals", { ...body, title: unique("matrix") }),
        p,
        "create as " + p,
      );
      // Drop at once: the academy caps active goals per athlete, and the next persona uses the same one.
      await owner.put(`/development/goals/${str(g.id)}/drop`, { reason: "e2e cleanup" });
    }
    // A guardian can only propose for a child under 12; an athlete for themselves.
    const guardian = await as("guardian");
    const gw = await discover(guardian);
    if (gw) {
      const r = await guardian.post("/development/goals", {
        athleteId: gw.athleteId,
        ...milestone(unique("matrix")),
      });
      if (gw.age < 12) {
        const p = ok(r, "guardian", "guardian proposes for a child under 12");
        must(r, "guardian", p.status === "proposed", "a guardian's goal is only proposed");
        cleanup.add("drop proposal", () =>
          owner.put(`/development/goals/${str(p.id)}/drop`, { reason: "e2e cleanup" }),
        );
        refused(
          await guardian.put(`/development/goals/${str(p.id)}/decision`, { decision: "approve" }),
          "guardian",
          "guardian cannot approve",
          [403, 404],
        );
        invalid(
          await owner.put(`/development/goals/${str(p.id)}/decision`, { decision: "decline" }),
          "owner",
          "decline without a reason",
        );
        invalid(
          await owner.put(`/development/goals/${str(p.id)}/decision`, { decision: "maybe" }),
          "owner",
          "unknown decision",
        );
        const dec = ok(
          await owner.put(`/development/goals/${str(p.id)}/decision`, {
            decision: "decline",
            reason: "e2e",
          }),
          "owner",
          "decline a proposal",
        );
        must(r, "owner", dec.status === "declined", "declined proposal has status declined");
        precondition(
          await owner.put(`/development/goals/${str(p.id)}/decision`, { decision: "approve" }),
          "owner",
          "decide twice",
        );
        const c = await guardian.post(`/development/goals/${str(dec.id)}/cheers`, {
          message: "x".repeat(141),
        });
        invalid(c, "guardian", "cheer over 140 chars");
      } else {
        refused(r, "guardian", "guardian proposing for a child 12 or older", [403]);
      }
    }
    const athlete = await as("athlete");
    const aw = await discover(athlete);
    if (aw) {
      const other = w!.athleteId !== aw.athleteId;
      if (other)
        refused(
          await athlete.post("/development/goals", {
            athleteId: w!.athleteId,
            ...milestone(unique("matrix")),
          }),
          "athlete",
          "athlete sets a goal for someone else",
          [403, 404],
        );
      const r = await athlete.post("/development/goals", {
        athleteId: aw.athleteId,
        ...milestone(unique("matrix")),
      });
      const p = ok(r, "athlete", "athlete proposes their own goal");
      must(r, "athlete", p.status === "proposed", "an athlete's own goal is proposed, not active");
      cleanup.add("drop", () =>
        owner.put(`/development/goals/${str(p.id)}/drop`, { reason: "e2e cleanup" }),
      );
      refused(
        await athlete.put(`/development/goals/${str(p.id)}/decision`, { decision: "approve" }),
        "athlete",
        "athlete approves own goal",
        [403, 404],
      );
      refused(
        await athlete.put(`/development/goals/${str(p.id)}/confirm`),
        "athlete",
        "athlete confirms a milestone",
        [403, 404, 412],
      );
    }
  });

  test("tenant B cannot read or change tenant A's goals", async ({ as, tenantB, cleanup }) => {
    const owner = await as("owner");
    const coach = await as("coach");
    const w = await coachWorld(coach);
    test.skip(!w, "no athlete for the coach");
    await roomForGoals(owner, cleanup);
    const g = ok(
      await owner.post("/development/goals", {
        athleteId: w!.athleteId,
        ...milestone(unique("iso")),
      }),
      "owner",
      "A creates a goal",
    );
    const id = str(g.id);
    cleanup.add("drop", () =>
      owner.put(`/development/goals/${id}/drop`, { reason: "e2e cleanup" }),
    );
    const before = asRecord((await owner.get(`/development/goals/${id}`)).json);

    refused(await tenantB.get(`/development/goals/${id}`), "tenantB", "read", [404]);
    refused(
      await tenantB.get(`/development/athletes/${w!.athleteId}/goals`),
      "tenantB",
      "list by athlete",
      [404],
    );
    refused(
      await tenantB.put(`/development/goals/${id}/drop`, { reason: "hijack" }),
      "tenantB",
      "drop",
      [404],
    );
    refused(
      await tenantB.put(`/development/goals/${id}/extend`, { dueDate: day(90) }),
      "tenantB",
      "extend",
      [404],
    );
    refused(await tenantB.put(`/development/goals/${id}/confirm`), "tenantB", "confirm", [404]);
    refused(
      await tenantB.post(`/development/goals/${id}/check-ins`, { date: day(0), note: "x" }),
      "tenantB",
      "check in",
      [404],
    );
    refused(
      await tenantB.post(`/development/goals/${id}/cheers`, { message: "x" }),
      "tenantB",
      "cheer",
      [403, 404],
    );
    refused(
      await tenantB.post("/development/goals", { athleteId: w!.athleteId, ...milestone("x") }),
      "tenantB",
      "create for A's athlete",
      [404],
    );
    const overview = await tenantB.get("/development/goals-overview");
    noServerError(overview, "tenantB", "goals overview");
    must(
      overview,
      "tenantB",
      !overview.text.includes(id),
      "A's goal is not in B's overview",
      "isolation",
    );
    // Client-sent tenant/scope hints are ignored: B asking "as A" still sees nothing.
    const sneaky = await tenantB.get(`/development/goals/${id}`, {
      query: { tenantId: str(asRecord((await owner.get("/identity/me")).json).activeTenantId) },
      headers: { "X-Scope-Path": "root", "X-Tenant-Id": "ten_x" },
    });
    refused(sneaky, "tenantB", "read with a client-sent tenant id", [404]);
    const after = asRecord((await owner.get(`/development/goals/${id}`)).json);
    expect(after.status, "A's goal is unchanged").toBe(before.status);
    expect(after.dueDate, "A's goal is unchanged").toBe(before.dueDate);
  });

  test("goal share: only an achieved goal, public read, revoke is idempotent", async ({
    as,
    anon,
    cleanup,
  }) => {
    const coach = await as("coach");
    const owner = await as("owner");
    const w = await coachWorld(coach);
    test.skip(!w, "no athlete for the coach");
    const settings = asRecord((await owner.get("/development/settings/goals")).json);
    cleanup.add("restore goal limit", () =>
      owner.put("/development/settings/goals", { goalLimit: Number(settings.goalLimit ?? 3) }),
    );
    await owner.put("/development/settings/goals", { goalLimit: 10 });
    const g = ok(
      await coach.post("/development/goals", {
        athleteId: w!.athleteId,
        ...milestone(unique("share")),
      }),
      "coach",
      "create",
    );
    const id = str(g.id);
    cleanup.add("drop", () =>
      owner.put(`/development/goals/${id}/drop`, { reason: "e2e cleanup" }),
    );
    precondition(
      await coach.post("/development/shares", { kind: "goal", goalId: id, locale: "en" }),
      "coach",
      "share a goal that is not achieved",
    );
    ok(await coach.put(`/development/goals/${id}/confirm`), "coach", "achieve");
    const r = await coach.post("/development/shares", {
      kind: "goal",
      goalId: id,
      locale: "en",
      ttlDays: 7,
    });
    // Photo consent can legitimately block it; anything else must be a share.
    if (r.status === 412) return; // consent not granted for this athlete: the rule held
    const s = ok(r, "coach", "share an achieved goal");
    const token = str(s.token);
    must(
      r,
      "coach",
      token.length >= 16 && str(s.url).includes(token),
      "share has a token and a url",
    );
    const snap = asRecord(s.snapshot);
    if (w!.age < 18)
      must(
        r,
        "coach",
        !str(snap.displayName).includes(w!.athleteName.split(" ").slice(1).join(" ")) ||
          str(snap.displayName).split(" ").pop()!.length <= 2,
        "a minor's public name is first name + last initial",
        "isolation",
      );
    const pub = await anon.get(`/public/shares/${token}`);
    expect(pub.status, "the public link resolves without credentials").toBe(200);
    expect(asRecord(asRecord(pub.json).snapshot).kind, "public snapshot is the goal share").toBe(
      "goal",
    );
    const revoked = ok(await coach.put(`/development/shares/${token}/revoke`), "coach", "revoke");
    must(r, "coach", revoked.revoked === true, "revoke answers { revoked: true }");
    ok(
      await coach.put(`/development/shares/${token}/revoke`),
      "coach",
      "second revoke is a no-op 200",
    );
    const gone = await anon.get(`/public/shares/${token}`);
    expect(asRecord(gone.json).snapshot ?? null, "a revoked link answers null").toBeNull();
    refused(await coach.put("/development/shares/short/revoke"), "coach", "malformed token", [404]);
    invalid(
      await coach.post("/development/shares", { kind: "goal", goalId: id, locale: "fr" }),
      "coach",
      "locale fr",
    );
    invalid(
      await coach.post("/development/shares", {
        kind: "goal",
        goalId: id,
        locale: "en",
        ttlDays: 91,
      }),
      "coach",
      "ttl 91",
    );
    invalid(
      await coach.post("/development/shares", { kind: "goal", locale: "en" }),
      "coach",
      "goal share without goalId",
    );
    invalid(
      await coach.post("/development/shares", { kind: "banana", locale: "en" }),
      "coach",
      "unknown kind",
    );
    precondition(
      await coach.post("/development/shares", { kind: "match", matchId: "x", locale: "en" }),
      "coach",
      "match share",
    );
  });
});

// ------------------------------------------------------------------------------------------------
test.describe("development player card", () => {
  test("assessment: save, version lock, idempotency, history, role matrix", async ({
    as,
    cleanup,
  }) => {
    const coach = await as("coach");
    const w = await coachWorld(coach);
    test.skip(!w, "no athlete for the coach");
    const opts = ok(
      await coach.get(`/development/athletes/${w!.athleteId}/goal-options`),
      "coach",
      "goal options",
    );
    const attr = arr(opts.attributes).find((a) => typeof a.max === "number" || a.max === null);
    test.skip(!attr, "the sport has no numeric attribute");
    const key = str(attr!.key);
    const max = typeof attr!.max === "number" ? attr!.max : 99;

    const card0 = ok(
      await coach.get(`/development/cards/${w!.enrollmentId}`),
      "coach",
      "read the card",
    );
    must(
      await coach.get(`/development/cards/${w!.enrollmentId}`),
      "coach",
      card0.canAssess === true,
      "the team's coach canAssess",
    );
    const v0 = Number(card0.version ?? 0);
    const cur =
      typeof asRecord(card0.values)[key] === "number"
        ? (asRecord(card0.values)[key] as number)
        : null;
    const next = cur === null ? Math.min(50, max) : cur < max ? cur + 1 : cur - 1;

    const k = `e2e-assess-${Date.now()}`;
    const saved = await coach.post(
      `/development/cards/${w!.enrollmentId}/assessments`,
      { values: { [key]: next }, note: "e2e", version: v0 },
      { idempotencyKey: k },
    );
    const out = ok(saved, "coach", "save an assessment");
    if (cur !== null)
      cleanup.add("restore attribute", async () => {
        const c = asRecord((await coach.get(`/development/cards/${w!.enrollmentId}`)).json);
        return coach.post(`/development/cards/${w!.enrollmentId}/assessments`, {
          values: { [key]: cur },
          version: Number(c.version),
        });
      });
    const card1 = asRecord(out.card);
    must(saved, "coach", Number(card1.version) === v0 + 1, "saving bumps the card version by one");
    must(saved, "coach", asRecord(card1.values)[key] === next, "the saved value is on the card");
    must(
      saved,
      "coach",
      arr([out.assessment]).every(
        (a) => Array.isArray(a.changed) && (a.changed as unknown[]).includes(key),
      ),
      "the assessment lists the changed attribute",
    );

    const retry = ok(
      await coach.post(
        `/development/cards/${w!.enrollmentId}/assessments`,
        { values: { [key]: next }, version: v0 },
        { idempotencyKey: k },
      ),
      "coach",
      "retry with the same key",
    );
    must(
      saved,
      "coach",
      str(asRecord(retry.assessment).id) === str(asRecord(out.assessment).id),
      "same key returns the same assessment",
    );
    const hist = arr(
      asRecord((await coach.get(`/development/athletes/${w!.athleteId}/assessments`)).json)
        .assessments,
    );
    must(
      saved,
      "coach",
      hist.filter((a) => a.id === asRecord(out.assessment).id).length === 1,
      "exactly one history row for the retried save",
    );

    // Optimistic lock: the stale version is `aborted` (409).
    refused(
      await coach.post(`/development/cards/${w!.enrollmentId}/assessments`, {
        values: { [key]: next },
        version: v0,
      }),
      "coach",
      "stale card version",
      [409],
    );
    invalid(
      await coach.post(`/development/cards/${w!.enrollmentId}/assessments`, { values: {} }),
      "coach",
      "no attributes",
    );
    invalid(
      await coach.post(`/development/cards/${w!.enrollmentId}/assessments`, {
        values: { nonsense_attr: 5 },
      }),
      "coach",
      "unknown attribute",
    );
    invalid(
      await coach.post(`/development/cards/${w!.enrollmentId}/assessments`, {
        values: { [key]: "high" },
      }),
      "coach",
      "non-numeric rating",
    );
    invalid(
      await coach.post(`/development/cards/${w!.enrollmentId}/assessments`, {
        values: { [key]: max + 1000 },
      }),
      "coach",
      "rating over the maximum",
    );
    refused(
      await coach.post(`/development/cards/${missingId("enr")}/assessments`, {
        values: { [key]: next },
      }),
      "coach",
      "unknown enrollment",
      [404],
    );
    invalid(
      await coach.post("/development/cards/bad-id/assessments", { values: { [key]: next } }),
      "coach",
      "malformed enrollment id",
    );

    // Role matrix on the same card.
    for (const p of [
      "frontDesk",
      "finance",
      "medical",
      "guardian",
      "athlete",
      "branchManager",
    ] as const) {
      const c = await as(p);
      const r = await c.post(`/development/cards/${w!.enrollmentId}/assessments`, {
        values: { [key]: next },
      });
      if (p === "branchManager") {
        // not named in roles.ts for playercard.assess; branch managers get development.* so accept 200 or denial, never 5xx
        noServerError(r, p, "branch manager assessment");
      } else refused(r, p, `${p} cannot assess`, [403, 404]);
    }
    // Families never see the coach note.
    const asAth = await as("athlete");
    const mine = await discover(asAth);
    if (mine && mine.athleteId === w!.athleteId) {
      const list = arr(
        asRecord((await asAth.get(`/development/athletes/${mine.athleteId}/assessments`)).json)
          .assessments,
      );
      must(
        saved,
        "athlete",
        list.every((a) => a.note === null),
        "coach notes are staff-only on the wire",
        "isolation",
      );
    }
  });

  test("card extras: special cards, photo validation, settings", async ({ as, cleanup }) => {
    const coach = await as("coach");
    const owner = await as("owner");
    const w = await coachWorld(coach);
    test.skip(!w, "no athlete for the coach");
    const extras0 = ok(
      await coach.get(`/development/athletes/${w!.athleteId}/card-extras`),
      "coach",
      "read card extras",
    );
    must(
      await coach.get(`/development/athletes/${w!.athleteId}/card-extras`),
      "coach",
      asRecord(extras0.can).awardSpecial === true,
      "the coach can award a special card",
    );

    const sp = await coach.post(`/development/athletes/${w!.athleteId}/card-specials`, {
      sportKey: w!.sportKey,
      kind: "most_improved",
      title: unique("term").slice(0, 30),
    });
    const s = ok(sp, "coach", "award a special card");
    must(
      sp,
      "coach",
      s.kind === "most_improved" && s.athleteId === w!.athleteId,
      "special card echoes kind and athlete",
    );
    const extras1 = ok(
      await coach.get(`/development/athletes/${w!.athleteId}/card-extras`),
      "coach",
      "re-read card extras",
    );
    must(
      sp,
      "coach",
      arr(extras1.specials).some((x) => x.id === s.id),
      "the new special card shows in card-extras",
    );

    invalid(
      await coach.post(`/development/athletes/${w!.athleteId}/card-specials`, {
        sportKey: w!.sportKey,
        kind: "player_of_match",
        title: null,
      }),
      "coach",
      "player_of_match needs a title",
    );
    invalid(
      await coach.post(`/development/athletes/${w!.athleteId}/card-specials`, {
        sportKey: w!.sportKey,
        kind: "golden_boot",
        title: null,
      }),
      "coach",
      "unknown kind",
    );
    invalid(
      await coach.post(`/development/athletes/${w!.athleteId}/card-specials`, {
        sportKey: w!.sportKey,
        kind: "most_improved",
        title: "x".repeat(41),
      }),
      "coach",
      "title over 40",
    );
    for (const p of ["guardian", "athlete", "finance", "frontDesk", "medical"] as const) {
      const c = await as(p);
      refused(
        await c.post(`/development/athletes/${w!.athleteId}/card-specials`, {
          sportKey: w!.sportKey,
          kind: "most_improved",
          title: null,
        }),
        p,
        `${p} cannot award a special card`,
        [403, 404],
      );
    }
    invalid(
      await coach.put(`/development/athletes/${w!.athleteId}/card-photo`, {
        photoUri: "https://evil.example/x.png",
        cutoutUri: null,
      }),
      "coach",
      "photo must be a stored file reference",
    );
    invalid(
      await coach.put(`/development/athletes/${w!.athleteId}/card-photo`, {
        photoUri: null,
        cutoutUri: "file_1",
      }),
      "coach",
      "cut-out without a photo",
    );

    // Settings: owner/admin only; range 5..18 or null.
    const s0 = ok(await owner.get("/development/player-card/settings"), "owner", "read settings");
    const original = asRecord(s0.settings).hideNumbersUnderAge ?? null;
    cleanup.add("restore card settings", () =>
      owner.put("/development/player-card/settings", {
        settings: { hideNumbersUnderAge: original },
      }),
    );
    const put = ok(
      await owner.put("/development/player-card/settings", {
        settings: { hideNumbersUnderAge: 10 },
      }),
      "owner",
      "set to 10",
    );
    must(
      await owner.get("/development/player-card/settings"),
      "owner",
      asRecord(put.settings).hideNumbersUnderAge === 10,
      "setting is echoed",
    );
    must(
      await owner.get("/development/player-card/settings"),
      "owner",
      asRecord(asRecord((await owner.get("/development/player-card/settings")).json).settings)
        .hideNumbersUnderAge === 10,
      "setting persisted",
    );
    for (const bad of [4, 19, 7.5, "ten"])
      invalid(
        await owner.put("/development/player-card/settings", {
          settings: { hideNumbersUnderAge: bad },
        }),
        "owner",
        `hide under ${bad}`,
      );
    ok(
      await owner.put("/development/player-card/settings", {
        settings: { hideNumbersUnderAge: null },
      }),
      "owner",
      "null shows numbers to all",
    );
    for (const p of [
      "coach",
      "frontDesk",
      "finance",
      "guardian",
      "athlete",
      "branchManager",
    ] as const) {
      const c = await as(p);
      refused(
        await c.put("/development/player-card/settings", { settings: { hideNumbersUnderAge: 12 } }),
        p,
        `${p} cannot change card settings`,
        [403, 404],
      );
    }
  });

  test("card reads: families see only their own children; tenant B sees nothing", async ({
    as,
    tenantB,
  }) => {
    const coach = await as("coach");
    const w = await coachWorld(coach);
    test.skip(!w, "no athlete for the coach");
    const g = await as("guardian");
    const gw = await discover(g);
    if (gw && gw.athleteId !== w!.athleteId) {
      refused(
        await g.get(`/development/cards/${w!.enrollmentId}`),
        "guardian",
        "another family's card",
        [404],
      );
      refused(
        await g.get(`/development/athletes/${w!.athleteId}/assessments`),
        "guardian",
        "another family's assessments",
        [404],
      );
      refused(
        await g.get(`/development/athletes/${w!.athleteId}/goals`),
        "guardian",
        "another family's goals",
        [404],
      );
      refused(
        await g.get(`/development/athletes/${w!.athleteId}/performance`),
        "guardian",
        "another family's performance",
        [404],
      );
    }
    if (gw)
      ok(await g.get(`/development/cards/${gw.enrollmentId}`), "guardian", "own child's card");
    for (const p of [
      `/development/cards/${w!.enrollmentId}`,
      `/development/athletes/${w!.athleteId}/assessments`,
      `/development/athletes/${w!.athleteId}/card-history`,
      `/development/athletes/${w!.athleteId}/card-extras`,
      `/development/athletes/${w!.athleteId}/performance`,
      `/development/athletes/${w!.athleteId}/goal-options`,
    ]) {
      refused(await tenantB.get(p), "tenantB", `tenant B reads ${p}`, [404]);
    }
    refused(
      await tenantB.post(`/development/cards/${w!.enrollmentId}/assessments`, { values: { x: 1 } }),
      "tenantB",
      "tenant B assesses A's card",
      [404],
    );
  });
});

// ------------------------------------------------------------------------------------------------
test.describe("development performance tests", () => {
  test("record results, session list/get, athlete performance, norms, suggestions", async ({
    as,
  }) => {
    const coach = await as("coach");
    const w = await coachWorld(coach);
    test.skip(!w, "no athlete for the coach");
    const battery = ok(
      await coach.get(`/development/teams/${w!.teamId}/battery`),
      "coach",
      "team battery",
    );
    const tests = arr(battery.tests);
    test.skip(tests.length === 0, "the team's sport has no test battery");
    const t0 = tests[0]!;
    const lo = Number(t0.min);
    const hi = Number(t0.max);
    const value = Number(((lo + hi) / 2).toFixed(Number(t0.decimals ?? 1)));
    const testKey = str(t0.key);
    const title = unique("battery");

    const body = {
      teamId: w!.teamId,
      testedOn: day(-1),
      title,
      results: [{ athleteId: w!.athleteId, testKey, value }],
    };
    const k = `e2e-tests-${Date.now()}`;
    const r = await coach.post("/development/test-results", body, { idempotencyKey: k });
    const out = ok(r, "coach", "record results", body);
    const session = asRecord(out.session);
    const sid = str(session.id);
    must(
      r,
      "coach",
      sid.startsWith("tss_") && session.title === title,
      "a session with the title was created",
    );
    must(r, "coach", Number(session.resultCount) === 1, "one result stored");
    ok(
      await coach.post("/development/test-results", body, { idempotencyKey: k }),
      "coach",
      "retry same key",
    );
    const sessions = arr(
      asRecord(
        (await coach.get("/development/test-sessions", { query: { teamId: w!.teamId } })).json,
      ).sessions,
    );
    must(
      r,
      "coach",
      sessions.filter((s) => s.id === sid).length === 1,
      "retried write creates one session",
    );

    const detail = ok(
      await coach.get(`/development/test-sessions/${sid}`),
      "coach",
      "session detail",
    );
    must(
      r,
      "coach",
      arr(detail.results).some(
        (x) => x.athleteId === w!.athleteId && x.testKey === testKey && x.value === value,
      ),
      "the result is in the session",
    );
    // Append to the same session.
    ok(
      await coach.post("/development/test-results", {
        ...body,
        sessionId: sid,
        results: [{ athleteId: w!.athleteId, testKey, value }],
      }),
      "coach",
      "add to an existing session",
    );
    const perf = ok(
      await coach.get(`/development/athletes/${w!.athleteId}/performance`),
      "coach",
      "athlete performance",
    );
    must(
      r,
      "coach",
      arr(perf.tests).some((x) => asRecord(x.test).key === testKey),
      "performance lists the tested key",
    );
    const board = ok(
      await coach.get(`/development/teams/${w!.teamId}/test-board`),
      "coach",
      "test board",
    );
    must(
      r,
      "coach",
      arr(board.rows).some((x) => x.athleteId === w!.athleteId),
      "the test board has the athlete",
    );
    const norms = ok(await coach.get(`/development/norms/${testKey}`), "coach", "norms");
    must(r, "coach", Array.isArray(norms.rows), "norms have rows");
    refused(
      await coach.get("/development/norms/not_a_test"),
      "coach",
      "unknown test key",
      [400, 404],
    );

    // Validation.
    const bad = (patch: Record<string, unknown>) => ({ ...body, ...patch });
    invalid(
      await coach.post("/development/test-results", bad({ results: [] })),
      "coach",
      "no results",
    );
    invalid(
      await coach.post("/development/test-results", bad({ testedOn: day(2) })),
      "coach",
      "future test date",
    );
    invalid(
      await coach.post("/development/test-results", bad({ testedOn: "yesterday" })),
      "coach",
      "bad test date",
    );
    invalid(
      await coach.post(
        "/development/test-results",
        bad({ results: [{ athleteId: w!.athleteId, testKey: "no_such_test", value: 1 }] }),
      ),
      "coach",
      "unknown test key",
    );
    invalid(
      await coach.post(
        "/development/test-results",
        bad({ results: [{ athleteId: w!.athleteId, testKey, value: hi * 100 + 1000 }] }),
      ),
      "coach",
      "value far above the maximum",
    );
    invalid(
      await coach.post(
        "/development/test-results",
        bad({ results: [{ athleteId: w!.athleteId, testKey, value: -1 }] }),
      ),
      "coach",
      "negative value",
    );
    invalid(
      await coach.post(
        "/development/test-results",
        bad({ results: [{ athleteId: missingId("ath"), testKey, value }] }),
      ),
      "coach",
      "athlete not in the team",
    );
    invalid(
      await coach.post(
        "/development/test-results",
        bad({
          results: Array.from({ length: 501 }, () => ({ athleteId: w!.athleteId, testKey, value })),
        }),
      ),
      "coach",
      "more than 500 results",
    );
    refused(
      await coach.post("/development/test-results", bad({ teamId: missingId("tea") })),
      "coach",
      "unknown team",
      [404],
    );
    refused(
      await coach.post("/development/test-results", bad({ sessionId: missingId("tss") })),
      "coach",
      "unknown session",
      [404],
    );
    invalid(
      await coach.call("POST", "/development/test-results", { rawBody: "[" }),
      "coach",
      "malformed JSON",
    );

    // Role matrix + isolation.
    for (const p of ["guardian", "athlete", "finance", "medical", "frontDesk"] as const) {
      const c = await as(p);
      refused(
        await c.post("/development/test-results", body),
        p,
        `${p} cannot record results`,
        [403, 404],
      );
      // The battery is the sport's test catalogue (no athlete data): `teams.view` reads it, and
      // the front desk holds `teams.view`.
      if (p !== "frontDesk")
        refused(
          await c.get(`/development/teams/${w!.teamId}/battery`),
          p,
          `${p} cannot read a team battery`,
          [403, 404],
        );
    }
    const guardian = await as("guardian");
    refused(
      await guardian.get(`/development/test-sessions/${sid}`),
      "guardian",
      "guardian reads a team session",
      [403, 404],
    );
  });

  test("tenant B cannot read or write tenant A's test data", async ({ as, tenantB }) => {
    const coach = await as("coach");
    const w = await coachWorld(coach);
    test.skip(!w, "no athlete for the coach");
    const body = {
      teamId: w!.teamId,
      testedOn: day(-1),
      results: [{ athleteId: w!.athleteId, testKey: "sprint_20m", value: 3.5 }],
    };
    refused(
      await tenantB.post("/development/test-results", body),
      "tenantB",
      "record into A's team",
      [404],
    );
    refused(
      await tenantB.get(`/development/teams/${w!.teamId}/test-board`),
      "tenantB",
      "A's board",
      [404],
    );
    refused(
      await tenantB.get(`/development/teams/${w!.teamId}/battery`),
      "tenantB",
      "A's battery",
      [404],
    );
    const list = await tenantB.get("/development/test-sessions");
    noServerError(list, "tenantB", "list sessions");
    must(
      list,
      "tenantB",
      arr(asRecord(list.json).sessions).length === 0,
      "B lists none of A's sessions",
      "isolation",
    );
    const mine = arr(
      asRecord((await (await as("coach")).get("/development/test-sessions")).json).sessions,
    )[0];
    if (mine)
      refused(
        await tenantB.get(`/development/test-sessions/${str(mine.id)}`),
        "tenantB",
        "A's session",
        [404],
      );
  });

  test("PB suggestions: list, decide needs a note to reject, terminal, matrix", async ({
    as,
    tenantB,
  }) => {
    const coach = await as("coach");
    const owner = await as("owner");
    const pending = arr(
      asRecord((await coach.get("/development/suggestions", { query: { status: "pending" } })).json)
        .suggestions,
    ).filter((s) => s.canDecide === true);
    refused(
      await coach.put(`/development/suggestions/${missingId("sug")}/decision`, {
        decision: "reject",
        note: "x",
      }),
      "coach",
      "unknown suggestion",
      [404],
    );
    invalid(
      await coach.put(`/development/suggestions/${missingId("sug")}/decision`, {
        decision: "maybe",
      }),
      "coach",
      "unknown decision value",
    );
    for (const p of ["guardian", "athlete"] as const) {
      const c = await as(p);
      const r = await c.get("/development/suggestions");
      noServerError(r, p, "families read suggestions");
      must(
        r,
        p,
        arr(asRecord(r.json).suggestions).length === 0,
        "families never see suggestion drafts",
        "isolation",
      );
      const w = await c.get("/development/wearable-suggestions");
      must(
        w,
        p,
        w.status === 200 && arr(asRecord(w.json).suggestions).length === 0,
        "families see no wearable drafts",
        "isolation",
      );
    }
    const bw = await tenantB.get("/development/suggestions");
    must(
      bw,
      "tenantB",
      arr(asRecord(bw.json).suggestions).length === 0,
      "B sees none of A's suggestions",
      "isolation",
    );
    if (pending[0]) {
      const id = str(pending[0].id);
      refused(
        await (
          await as("guardian")
        ).put(`/development/suggestions/${id}/decision`, { decision: "reject", note: "x" }),
        "guardian",
        "guardian decides",
        [403, 404],
      );
      refused(
        await tenantB.put(`/development/suggestions/${id}/decision`, {
          decision: "reject",
          note: "x",
        }),
        "tenantB",
        "B decides on A's suggestion",
        [404],
      );
      invalid(
        await coach.put(`/development/suggestions/${id}/decision`, { decision: "reject" }),
        "coach",
        "reject without a note",
      );
      const rej = ok(
        await coach.put(`/development/suggestions/${id}/decision`, {
          decision: "reject",
          note: "e2e",
        }),
        "coach",
        "reject",
      );
      must(
        await owner.get("/development/suggestions"),
        "coach",
        rej.status === "rejected",
        "rejected suggestion has status rejected",
      );
      precondition(
        await coach.put(`/development/suggestions/${id}/decision`, {
          decision: "reject",
          note: "again",
        }),
        "coach",
        "decide twice",
      );
    }
    // Filters never 5xx.
    for (const q of [
      { status: "pending" },
      { status: "approved" },
      { status: "nonsense" },
      { athleteId: missingId("ath") },
    ]) {
      noServerError(
        await coach.get("/development/suggestions", { query: q }),
        "coach",
        `suggestions ${JSON.stringify(q)}`,
      );
      noServerError(
        await coach.get("/development/wearable-suggestions", { query: q }),
        "coach",
        `wearable suggestions ${JSON.stringify(q)}`,
      );
    }
  });
});

// ------------------------------------------------------------------------------------------------
test.describe("development pathways", () => {
  test("create, update, board, recommendation, validation, role matrix", async ({
    as,
    cleanup,
  }) => {
    const owner = await as("owner");
    const coach = await as("coach");
    // Two teams of one sport, from the owner's athlete list.
    const teams = new Map<string, { id: string; sportKey: string }[]>();
    for (const it of arr(asRecord((await owner.get("/people/athletes")).json).items))
      for (const t of arr(it.teams)) {
        const l = teams.get(str(t.sportKey)) ?? [];
        if (!l.some((x) => x.id === str(t.id)))
          l.push({ id: str(t.id), sportKey: str(t.sportKey) });
        teams.set(str(t.sportKey), l);
      }
    const pair = [...teams.values()].find((l) => l.length >= 2);
    test.skip(!pair, "the seed has no sport with two teams");
    const [a, b] = pair!;
    const sportKey = a!.sportKey;
    const stages = [
      { key: "base", label: "Base", teamIds: [a!.id], criteria: {} },
      {
        key: "next",
        label: "Next",
        teamIds: [b!.id],
        criteria: {
          minAge: 8,
          minAttendancePct: 70,
          tests: [{ testKey: "sprint_20m", minPercentile: 50 }],
        },
      },
    ];
    const name = unique("pathway");
    const r = await owner.post("/development/pathways", { name, sportKey, stages });
    const p = ok(r, "owner", "create a pathway");
    const pid = str(p.id);
    must(
      r,
      "owner",
      pid.startsWith("pwy_") && p.name === name && arr(p.stages).length === 2,
      "pathway echoes name and two stages",
    );
    must(r, "owner", arr(arr(p.stages)[0]?.teams).length === 1, "stage teams are resolved");
    cleanup.add("rename pathway", () =>
      owner.post("/development/pathways", { id: pid, name: `${name}-retired`, sportKey, stages }),
    );
    must(
      r,
      "owner",
      arr(asRecord((await owner.get("/development/pathways")).json).pathways).some(
        (x) => x.id === pid,
      ),
      "the list has the new pathway",
    );

    const upd = ok(
      await owner.post("/development/pathways", { id: pid, name: `${name}-v2`, sportKey, stages }),
      "owner",
      "update by id",
    );
    must(
      r,
      "owner",
      upd.id === pid && upd.name === `${name}-v2`,
      "update keeps the id and changes the name",
    );
    const board = ok(await owner.get(`/development/pathways/${pid}/board`), "owner", "board");
    must(
      r,
      "owner",
      Array.isArray(board.candidates) && typeof board.canPromote === "boolean",
      "board has candidates and canPromote",
    );

    // Validation (domain: validatePathway).
    const bad = (patch: Record<string, unknown>) => ({
      name: unique("pw"),
      sportKey,
      stages,
      ...patch,
    });
    invalid(await owner.post("/development/pathways", bad({ name: " " })), "owner", "empty name");
    invalid(
      await owner.post("/development/pathways", bad({ stages: [stages[0]] })),
      "owner",
      "one stage",
    );
    invalid(
      await owner.post(
        "/development/pathways",
        bad({ stages: [stages[0], { ...stages[1], teamIds: [a!.id] }] }),
      ),
      "owner",
      "team in two stages",
    );
    invalid(
      await owner.post(
        "/development/pathways",
        bad({ stages: [stages[0], { ...stages[1], key: "base" }] }),
      ),
      "owner",
      "duplicate stage key",
    );
    invalid(
      await owner.post(
        "/development/pathways",
        bad({ stages: [stages[0], { ...stages[1], criteria: { minAttendancePct: 101 } }] }),
      ),
      "owner",
      "attendance over 100",
    );
    invalid(
      await owner.post(
        "/development/pathways",
        bad({
          stages: [
            stages[0],
            { ...stages[1], criteria: { tests: [{ testKey: "sprint_20m", minPercentile: 100 }] } },
          ],
        }),
      ),
      "owner",
      "percentile 100",
    );
    invalid(
      await owner.post(
        "/development/pathways",
        bad({ stages: [stages[0], { ...stages[1], teamIds: [missingId("tea")] }] }),
      ),
      "owner",
      "stage names a missing team",
    );
    invalid(
      await owner.post("/development/pathways", bad({ sportKey: "no-such-sport" })),
      "owner",
      "teams play another sport",
    );
    refused(
      await owner.post("/development/pathways", {
        id: missingId("pwy"),
        name: "x",
        sportKey,
        stages,
      }),
      "owner",
      "update an unknown pathway",
      [404],
    );
    refused(
      await owner.get(`/development/pathways/${missingId("pwy")}/board`),
      "owner",
      "unknown board",
      [404],
    );
    refused(
      await owner.get("/development/pathways/not-an-id/board"),
      "owner",
      "malformed id",
      [400, 404],
    );

    // Promotion and recommendation guards.
    invalid(
      await owner.post(`/development/pathways/${pid}/promotions`, {
        athleteId: missingId("ath"),
        toTeamId: b!.id,
        effectiveOn: day(7),
      }),
      "owner",
      "promote an unknown athlete",
    );
    for (const p2 of ["coach", "guardian", "athlete", "finance", "frontDesk", "medical"] as const) {
      const c = await as(p2);
      refused(
        await c.post(`/development/pathways/${pid}/promotions`, {
          athleteId: missingId("ath"),
          toTeamId: b!.id,
          effectiveOn: day(7),
        }),
        p2,
        `${p2} cannot promote`,
        [403, 404],
      );
      refused(
        await c.post("/development/pathways", bad({})),
        p2,
        `${p2} cannot save pathways`,
        [403, 404],
      );
    }
    for (const p2 of ["guardian", "athlete", "finance", "medical"] as const)
      refused(
        await (await as(p2)).get("/development/pathways"),
        p2,
        `${p2} cannot read pathways`,
        [403, 404],
      );
    refused(
      await coach.put(`/development/pathways/${pid}/recommendations`, {
        athleteId: missingId("ath"),
        recommended: true,
      }),
      "coach",
      "recommend an unknown athlete",
      [404],
    );
  });

  test("tenant B cannot read, update or promote in tenant A's pathways", async ({
    as,
    tenantB,
  }) => {
    const owner = await as("owner");
    const mine = arr(asRecord((await owner.get("/development/pathways")).json).pathways)[0];
    test.skip(!mine, "tenant A has no pathway");
    const id = str(mine!.id);
    const listB = await tenantB.get("/development/pathways");
    must(listB, "tenantB", !listB.text.includes(id), "A's pathway is not in B's list", "isolation");
    refused(await tenantB.get(`/development/pathways/${id}/board`), "tenantB", "A's board", [404]);
    refused(
      await tenantB.post("/development/pathways", {
        id,
        name: "hijack",
        sportKey: str(mine!.sportKey),
        stages: mine!.stages,
      }),
      "tenantB",
      "update A's pathway",
      [404, 400],
    );
    refused(
      await tenantB.post(`/development/pathways/${id}/promotions`, {
        athleteId: missingId("ath"),
        toTeamId: missingId("tea"),
        effectiveOn: day(7),
      }),
      "tenantB",
      "promote in A's pathway",
      [404, 400],
    );
    refused(
      await tenantB.put(`/development/pathways/${id}/recommendations`, {
        athleteId: missingId("ath"),
        recommended: true,
      }),
      "tenantB",
      "recommend in A's pathway",
      [404],
    );
    const after = arr(asRecord((await owner.get("/development/pathways")).json).pathways).find(
      (x) => x.id === id,
    );
    // Not `toBe(mine.name)`: the parallel create/update test renames A's pathways ("-v2").
    expect(after?.name, "A's pathway is untouched by B").not.toBe("hijack");
  });
});

// ------------------------------------------------------------------------------------------------
test.describe("development awards", () => {
  const certificate = {
    title: "Well done",
    body: "{name} earned {award} in {period}.",
    accent: "gold",
  };

  test("template and award lifecycle: periods, progressions, archive, revoke", async ({
    as,
    cleanup,
  }) => {
    const owner = await as("owner");
    const coach = await as("coach");
    const w = await coachWorld(coach);
    test.skip(!w, "no athlete for the coach");

    const tName = unique("award");
    const tBody = {
      kind: "player_of_month",
      name: tName,
      description: "e2e",
      sportKey: null,
      levels: [],
      oncePerPeriod: true,
      certificate,
    };
    const tr = await owner.post("/development/award-templates", tBody);
    const t = ok(tr, "owner", "create a template", tBody);
    const tid = str(t.id);
    must(
      tr,
      "owner",
      tid.startsWith("awt_") && t.active === true && t.name === tName,
      "template created active with its name",
    );
    cleanup.add("inactivate template", () =>
      owner.post("/development/award-templates", { ...tBody, id: tid, active: false }),
    );
    must(
      tr,
      "owner",
      arr(asRecord((await owner.get("/development/award-templates")).json).templates).some(
        (x) => x.id === tid,
      ),
      "templates list includes it",
    );

    // Update by id keeps the id.
    const up = ok(
      await owner.post("/development/award-templates", {
        ...tBody,
        id: tid,
        description: "e2e v2",
      }),
      "owner",
      "update the template",
    );
    must(tr, "owner", up.id === tid && up.description === "e2e v2", "update keeps the id");
    refused(
      await owner.post("/development/award-templates", { ...tBody, id: missingId("awt") }),
      "owner",
      "update an unknown template",
      [404],
    );

    // Issue: period required, once per period.
    const issue = (
      period: string | null,
      c: ApiClient = coach,
      extra: Record<string, unknown> = {},
    ) =>
      c.post("/development/awards", {
        templateId: tid,
        athleteId: w!.athleteId,
        period,
        reason: "e2e",
        ...extra,
      });
    precondition(await issue(null), "coach", "issue without the required period");
    const p1 = month();
    const a1r = await issue(p1);
    const a1 = ok(a1r, "coach", "coach issues an award");
    const aid = str(a1.id);
    must(
      a1r,
      "coach",
      aid.startsWith("awd_") && a1.templateId === tid && a1.period === p1,
      "award echoes template and period",
    );
    cleanup.add("revoke award", () =>
      owner.put(`/development/awards/${aid}/revoke`, { reason: "e2e cleanup" }),
    );
    precondition(await issue(p1), "coach", "second award for the same period");
    const a2 = ok(await issue("2000-01"), "coach", "a different period is allowed");
    cleanup.add("revoke award 2", () =>
      owner.put(`/development/awards/${str(a2.id)}/revoke`, { reason: "e2e cleanup" }),
    );
    invalid(
      await issue("2000-02", coach, { teamId: missingId("tea") }),
      "coach",
      "team the athlete is not in",
    );

    const list = arr(
      asRecord(
        (
          await coach.get("/development/awards", {
            query: { athleteId: w!.athleteId, templateId: tid },
          })
        ).json,
      ).awards,
    );
    must(
      a1r,
      "coach",
      list.some((x) => x.id === aid) && list.every((x) => x.templateId === tid),
      "list filters by athlete and template",
    );
    const cert = asRecord(a1.certificate);
    must(
      a1r,
      "coach",
      !str(cert.body).includes("{"),
      "certificate placeholders are all filled",
      "schema-gap",
    );

    // Share text: allowed or a consent precondition, never an error.
    const sh = await coach.get(`/development/awards/${aid}/share`);
    must(
      sh,
      "coach",
      sh.status === 200 || sh.status === 412,
      "award share is 200 or a consent precondition",
    );

    // Revoke: reason required, terminal; a revoked award frees its period.
    invalid(
      await owner.put(`/development/awards/${aid}/revoke`, { reason: " " }),
      "owner",
      "revoke without a reason",
    );
    const rv = ok(
      await owner.put(`/development/awards/${aid}/revoke`, { reason: "e2e" }),
      "owner",
      "revoke",
    );
    must(
      a1r,
      "owner",
      typeof rv.revokedAt === "string" && rv.revokedReason === "e2e",
      "revoked award carries time and reason",
    );
    precondition(
      await owner.put(`/development/awards/${aid}/revoke`, { reason: "again" }),
      "owner",
      "revoke twice",
    );
    precondition(
      await coach.get(`/development/awards/${aid}/share`),
      "coach",
      "share a revoked award",
    );
    const a3 = ok(await issue(p1), "coach", "the period is free again after a revoke");
    cleanup.add("revoke award 3", () =>
      owner.put(`/development/awards/${str(a3.id)}/revoke`, { reason: "e2e cleanup" }),
    );

    // Archived template cannot be issued.
    ok(
      await owner.post("/development/award-templates", { ...tBody, id: tid, active: false }),
      "owner",
      "archive the template",
    );
    precondition(await issue("2001-01"), "coach", "issue from an archived template");
  });

  test("belt progression, template validation and role matrix", async ({ as, cleanup }) => {
    const owner = await as("owner");
    const coach = await as("coach");
    const w = await coachWorld(coach);
    test.skip(!w, "no athlete for the coach");
    const base = {
      kind: "belt_grading",
      name: unique("belt"),
      description: "e2e",
      sportKey: null,
      levels: ["white", "yellow", "green"],
      oncePerPeriod: false,
      certificate,
    };
    const t = ok(
      await owner.post("/development/award-templates", base),
      "owner",
      "create a belt template",
    );
    const tid = str(t.id);
    cleanup.add("inactivate", () =>
      owner.post("/development/award-templates", { ...base, id: tid, active: false }),
    );
    const issue = (level: string | null) =>
      coach.post("/development/awards", { templateId: tid, athleteId: w!.athleteId, level });
    precondition(await issue(null), "coach", "a levelled award needs a level");
    precondition(await issue("purple"), "coach", "a level that is not on the template");
    const green = ok(await issue("green"), "coach", "award green");
    cleanup.add("revoke", () =>
      owner.put(`/development/awards/${str(green.id)}/revoke`, { reason: "e2e cleanup" }),
    );
    precondition(await issue("yellow"), "coach", "a lower belt after green");
    precondition(await issue("green"), "coach", "the same belt twice");

    const bad = (patch: Record<string, unknown>) => ({ ...base, name: unique("bad"), ...patch });
    invalid(
      await owner.post("/development/award-templates", bad({ levels: ["white"] })),
      "owner",
      "belt with one level",
    );
    invalid(
      await owner.post("/development/award-templates", bad({ levels: ["white", "White"] })),
      "owner",
      "duplicate levels",
    );
    invalid(
      await owner.post("/development/award-templates", bad({ name: " " })),
      "owner",
      "empty name",
    );
    invalid(
      await owner.post(
        "/development/award-templates",
        bad({ certificate: { ...certificate, title: "" } }),
      ),
      "owner",
      "empty certificate title",
    );
    invalid(
      await owner.post(
        "/development/award-templates",
        bad({ certificate: { ...certificate, body: "Hi {nickname}" } }),
      ),
      "owner",
      "unknown placeholder",
    );
    invalid(
      await owner.post("/development/award-templates", bad({ kind: "mystery" })),
      "owner",
      "unknown kind",
    );
    invalid(
      await owner.post(
        "/development/award-templates",
        bad({ certificate: { ...certificate, accent: "volt" } }),
      ),
      "owner",
      "volt accent is not allowed on certificates",
    );
    invalid(
      await owner.post("/development/award-templates", bad({ levels: "white" })),
      "owner",
      "levels not an array",
    );

    for (const p of ["coach", "guardian", "athlete", "finance", "medical", "frontDesk"] as const)
      refused(
        await (await as(p)).post("/development/award-templates", bad({})),
        p,
        `${p} cannot edit templates`,
        [403, 404],
      );
    for (const p of ["guardian", "athlete", "finance", "medical"] as const) {
      const c = await as(p);
      refused(
        await c.get("/development/award-templates"),
        p,
        `${p} cannot list templates`,
        [403, 404],
      );
      refused(
        await c.post("/development/awards", {
          templateId: tid,
          athleteId: w!.athleteId,
          level: "white",
        }),
        p,
        `${p} cannot issue`,
        [403, 404],
      );
    }
    refused(
      await coach.post("/development/awards", {
        templateId: missingId("awt"),
        athleteId: w!.athleteId,
      }),
      "coach",
      "unknown template",
      [404],
    );
    refused(
      await coach.post("/development/awards", {
        templateId: tid,
        athleteId: missingId("ath"),
        level: "white",
      }),
      "coach",
      "unknown athlete",
      [404],
    );
    invalid(
      await coach.post("/development/awards", { templateId: "nope", athleteId: w!.athleteId }),
      "coach",
      "malformed template id",
    );
    refused(
      await coach.put(`/development/awards/${missingId("awd")}/revoke`, { reason: "x" }),
      "coach",
      "revoke unknown",
      [404],
    );
  });

  test("tenant B cannot list, issue or revoke tenant A's awards; a client-sent tenant id is ignored", async ({
    as,
    tenantB,
    cleanup,
  }) => {
    const owner = await as("owner");
    const coach = await as("coach");
    const w = await coachWorld(coach);
    test.skip(!w, "no athlete for the coach");
    const aTpl = arr(asRecord((await owner.get("/development/award-templates")).json).templates)[0];
    refused(
      await tenantB.post("/development/awards", {
        templateId: str(aTpl?.id) || missingId("awt"),
        athleteId: w!.athleteId,
      }),
      "tenantB",
      "issue A's template to A's athlete",
      [404],
    );
    const aAward = arr(asRecord((await owner.get("/development/awards")).json).awards)[0];
    const listB = await tenantB.get("/development/awards");
    must(
      listB,
      "tenantB",
      arr(asRecord(listB.json).awards).length === 0,
      "B lists none of A's awards",
      "isolation",
    );
    if (aAward) {
      refused(
        await tenantB.put(`/development/awards/${str(aAward.id)}/revoke`, { reason: "hijack" }),
        "tenantB",
        "revoke A's award",
        [404],
      );
      refused(
        await tenantB.get(`/development/awards/${str(aAward.id)}/share`),
        "tenantB",
        "share A's award",
        [404],
      );
    }
    // A template created by B with A's tenant id in body, query and headers lands in B only.
    const aId = str(asRecord((await owner.get("/identity/me")).json).activeTenantId);
    const name = unique("tenantb");
    const body = {
      kind: "custom",
      name,
      description: "e2e",
      sportKey: null,
      levels: [],
      oncePerPeriod: false,
      certificate,
      tenantId: aId,
      scopePath: "root",
    };
    const made = ok(
      await tenantB.post("/development/award-templates", body, {
        query: { tenantId: aId },
        headers: { "X-Tenant-Id": aId },
      }),
      "tenantB",
      "B creates a template",
    );
    cleanup.add("inactivate", () =>
      tenantB.post("/development/award-templates", { ...body, id: str(made.id), active: false }),
    );
    const inA = arr(asRecord((await owner.get("/development/award-templates")).json).templates);
    must(
      await owner.get("/development/award-templates"),
      "tenantB",
      !inA.some((x) => x.name === name),
      "the client-sent tenant id did not put the template in A",
      "isolation",
    );
    const inB = arr(asRecord((await tenantB.get("/development/award-templates")).json).templates);
    expect(
      inB.some((x) => x.name === name),
      "the template is in B",
    ).toBe(true);
  });
});

// ------------------------------------------------------------------------------------------------
test.describe("development scouting", () => {
  test("prospect, notes, watch list and invite lifecycle with note privacy", async ({ as }) => {
    const coach = await as("coach");
    const owner = await as("owner");
    const w = await coachWorld(coach);
    const sportKey = w?.sportKey ?? "football";
    const year = new Date().getUTCFullYear();

    const overview = ok(await coach.get("/development/scouting"), "coach", "scouting overview");
    must(
      await coach.get("/development/scouting"),
      "coach",
      asRecord(overview.can).write === true,
      "a coach can write scouting notes",
    );

    // Prospect.
    const first = unique("pros");
    const body = {
      firstName: first,
      lastName: "Scout",
      birthYear: year - 10,
      sportKey,
      currentClub: "e2e FC",
      position: "MF",
      contactName: "e2e Parent",
      contactEmail: `${first}@example.test`,
    };
    const pr = await coach.post("/development/scouting/prospects", body);
    const p = ok(pr, "coach", "add a prospect", body);
    const pid = str(p.id);
    must(
      pr,
      "coach",
      pid.startsWith("psp_") && p.firstName === first && p.age === 10,
      "prospect has id, name and age from birth year",
    );
    const upd = ok(
      await coach.post("/development/scouting/prospects", { ...body, id: pid, position: "FW" }),
      "coach",
      "update the prospect",
    );
    must(pr, "coach", upd.id === pid && upd.position === "FW", "update by id keeps the id");
    must(
      pr,
      "coach",
      arr(asRecord((await coach.get("/development/scouting")).json).prospects).some(
        (x) => x.id === pid,
      ),
      "overview lists the prospect",
    );
    const badP = (patch: Record<string, unknown>) => ({
      ...body,
      firstName: unique("bad"),
      ...patch,
    });
    invalid(
      await coach.post("/development/scouting/prospects", badP({ firstName: " " })),
      "coach",
      "empty first name",
    );
    invalid(
      await coach.post("/development/scouting/prospects", badP({ lastName: "" })),
      "coach",
      "empty last name",
    );
    invalid(
      await coach.post("/development/scouting/prospects", badP({ birthYear: year + 1 })),
      "coach",
      "birth year in the future",
    );
    invalid(
      await coach.post("/development/scouting/prospects", badP({ birthYear: year - 50 })),
      "coach",
      "birth year 50 years ago",
    );
    invalid(
      await coach.post("/development/scouting/prospects", badP({ contactEmail: "not-an-email" })),
      "coach",
      "bad contact email",
    );
    refused(
      await coach.post("/development/scouting/prospects", badP({ id: missingId("psp") })),
      "coach",
      "update an unknown prospect",
      [404],
    );

    // Notes: private to the author, shared with coaches, panel-only needs the panel.
    const secret = `sentinel-scout-${Date.now().toString(16)}-never-printed`;
    const note = (visibility: string, over: Record<string, unknown> = {}) =>
      coach.post("/development/scouting/notes", {
        subject: { kind: "prospect", prospectId: pid },
        visibility,
        rating: 4,
        tags: ["pace"],
        body: `${secret} e2e`,
        context: "e2e",
        ...over,
      });
    const priv = ok(await note("private"), "coach", "private note");
    const shared = ok(
      await note("coaches", { body: "visible to other scouts e2e" }),
      "coach",
      "shared note",
    );
    must(
      await coach.get("/development/scouting"),
      "coach",
      priv.isMine === true && priv.rating === 4,
      "note is mine, rating stored",
    );
    const mineList = arr(
      asRecord(
        (await coach.get("/development/scouting/notes", { query: { kind: "prospect", id: pid } }))
          .json,
      ).notes,
    );
    must(
      await coach.get("/development/scouting"),
      "coach",
      mineList.some((n) => n.id === priv.id) && mineList.some((n) => n.id === shared.id),
      "the author reads both notes",
    );
    const ownerList = arr(
      asRecord(
        (await owner.get("/development/scouting/notes", { query: { kind: "prospect", id: pid } }))
          .json,
      ).notes,
    );
    must(
      await owner.get("/development/scouting"),
      "owner",
      !ownerList.some((n) => n.id === priv.id),
      "another user never reads a private note",
      "isolation",
    );
    must(
      await owner.get("/development/scouting"),
      "owner",
      ownerList.some((n) => n.id === shared.id),
      "a coaches-visible note reaches other scouts",
    );
    // A head coach holds `scouting.panel` (roles.ts); only a coach off the panel is refused.
    const coachPanel =
      asRecord(asRecord((await coach.get("/development/scouting")).json).can).panel === true;
    if (!coachPanel)
      invalid(await note("panel"), "coach", "a plain coach writing a panel-only note");
    invalid(await note("everyone"), "coach", "unknown visibility");
    invalid(await note("private", { rating: 0 }), "coach", "rating 0");
    invalid(await note("private", { rating: 6 }), "coach", "rating 6");
    invalid(await note("private", { rating: 2.5 }), "coach", "fractional rating");
    invalid(await note("private", { body: "ab" }), "coach", "body under 3 chars");
    invalid(await note("private", { body: "x".repeat(4001) }), "coach", "body over 4000 chars");
    refused(
      await note("private", { subject: { kind: "prospect", prospectId: missingId("psp") } }),
      "coach",
      "note on an unknown prospect",
      [404],
    );
    invalid(
      await note("private", { subject: { kind: "prospect" } }),
      "coach",
      "subject without an id",
    );
    invalid(
      await note("private", { subject: { kind: "team", teamId: "x" } }),
      "coach",
      "unknown subject kind",
    );
    if (w)
      ok(
        await note("private", {
          subject: { kind: "athlete", athleteId: w.athleteId },
          body: "athlete note e2e",
        }),
        "coach",
        "note on a club athlete",
      );

    // The note body never reaches the audit log.
    const audit = await owner.get("/audit/log", { query: { limit: 100 } });
    noServerError(audit, "owner", "read the audit log");
    must(
      audit,
      "owner",
      !audit.text.includes(secret),
      "a scouting note body is never written to the audit log",
      "isolation",
    );

    // Watch list.
    const wlr = await coach.post("/development/scouting/watch-lists", {
      name: unique("wl"),
      sportKey,
      visibility: "private",
    });
    const wl = ok(wlr, "coach", "create a private watch list");
    const wid = str(wl.id);
    must(wlr, "coach", wid.startsWith("wtl_") && wl.isMine === true, "watch list is mine");
    const on = ok(
      await coach.put(`/development/scouting/watch-lists/${wid}/entries`, {
        subject: { kind: "prospect", prospectId: pid },
        on: true,
        note: "e2e",
      }),
      "coach",
      "add an entry",
    );
    must(wlr, "coach", arr(on.entries).length === 1, "entry added");
    ok(
      await coach.put(`/development/scouting/watch-lists/${wid}/entries`, {
        subject: { kind: "prospect", prospectId: pid },
        on: true,
      }),
      "coach",
      "adding twice is a no-op",
    );
    const off = ok(
      await coach.put(`/development/scouting/watch-lists/${wid}/entries`, {
        subject: { kind: "prospect", prospectId: pid },
        on: false,
      }),
      "coach",
      "remove the entry",
    );
    must(wlr, "coach", arr(off.entries).length === 0, "entry removed");
    const ownerView = asRecord((await owner.get("/development/scouting")).json);
    must(
      await owner.get("/development/scouting"),
      "owner",
      !arr(ownerView.watchLists).some((l) => l.id === wid),
      "another user does not see a private watch list",
      "isolation",
    );
    refused(
      await owner.put(`/development/scouting/watch-lists/${wid}/entries`, {
        subject: { kind: "prospect", prospectId: pid },
        on: true,
      }),
      "owner",
      "edit someone else's private list",
      [403, 404],
    );
    refused(
      await owner.post("/development/scouting/watch-lists", {
        id: wid,
        name: "hijack",
        sportKey,
        visibility: "coaches",
      }),
      "owner",
      "rename someone else's list",
      [403, 404],
    );
    invalid(
      await coach.post("/development/scouting/watch-lists", {
        name: " ",
        sportKey,
        visibility: "private",
      }),
      "coach",
      "unnamed list",
    );
    invalid(
      await coach.post("/development/scouting/watch-lists", {
        name: unique("wl"),
        sportKey,
        visibility: "public",
      }),
      "coach",
      "visibility public",
    );
    refused(
      await coach.put(`/development/scouting/watch-lists/${missingId("wtl")}/entries`, {
        subject: { kind: "prospect", prospectId: pid },
        on: true,
      }),
      "coach",
      "unknown list",
      [404],
    );

    // Invite: needs a contact email and a future trial date.
    const noMail = ok(
      await coach.post(
        "/development/scouting/prospects",
        badP({ contactEmail: null, contactName: null }),
      ),
      "coach",
      "prospect without contact",
    );
    precondition(
      await coach.post(`/development/scouting/prospects/${str(noMail.id)}/invite`, {
        trialOn: day(7),
      }),
      "coach",
      "invite without a contact email",
    );
    precondition(
      await coach.post(`/development/scouting/prospects/${pid}/invite`, { trialOn: day(-7) }),
      "coach",
      "invite to a trial in the past",
    );
    refused(
      await coach.post(`/development/scouting/prospects/${missingId("psp")}/invite`, {
        trialOn: day(7),
      }),
      "coach",
      "invite an unknown prospect",
      [404],
    );
    const inv = await coach.post(`/development/scouting/prospects/${pid}/invite`, {
      trialOn: day(7),
    });
    if (inv.status >= 200 && inv.status < 300) {
      must(
        inv,
        "coach",
        asRecord(asRecord(inv.json).invite).trialOn === day(7),
        "invite stores the trial date",
      );
      const again = await coach.post(`/development/scouting/prospects/${pid}/invite`, {
        trialOn: day(7),
      });
      noServerError(again, "coach", "invite twice");
    } else noServerError(inv, "coach", "invite (CRM unavailable is a precondition, not a 5xx)");
  });

  test("scouting is restricted: families and non-scouting staff are refused", async ({
    as,
    tenantB,
  }) => {
    const coach = await as("coach");
    const w = await coachWorld(coach);
    const noAccess = ["guardian", "athlete", "finance", "frontDesk", "medical"] as const;
    for (const p of noAccess) {
      const c = await as(p);
      refused(await c.get("/development/scouting"), p, `${p} reads scouting`, [403, 404]);
      refused(
        await c.get("/development/scouting/notes", {
          query: { kind: "athlete", id: w?.athleteId ?? missingId("ath") },
        }),
        p,
        `${p} reads notes`,
        [403, 404],
      );
      refused(
        await c.post("/development/scouting/prospects", {
          firstName: "x",
          lastName: "y",
          birthYear: null,
          sportKey: "football",
          currentClub: null,
          position: null,
          contactName: null,
          contactEmail: null,
        }),
        p,
        `${p} adds a prospect`,
        [403, 404],
      );
      refused(
        await c.post("/development/scouting/watch-lists", {
          name: "x",
          sportKey: null,
          visibility: "private",
        }),
        p,
        `${p} creates a list`,
        [403, 404],
      );
    }
    const b = await tenantB.get("/development/scouting");
    noServerError(b, "tenantB", "B's scouting overview");
    const bp = arr(asRecord(b.json).prospects);
    const aProspects = arr(asRecord((await coach.get("/development/scouting")).json).prospects);
    must(
      b,
      "tenantB",
      !bp.some((x) => aProspects.some((y) => y.id === x.id)),
      "B does not see A's prospects",
      "isolation",
    );
    if (aProspects[0]) {
      const id = str(aProspects[0].id);
      refused(
        await tenantB.get("/development/scouting/notes", { query: { kind: "prospect", id } }),
        "tenantB",
        "A's prospect notes",
        [404],
      );
      refused(
        await tenantB.post("/development/scouting/notes", {
          subject: { kind: "prospect", prospectId: id },
          visibility: "private",
          rating: 3,
          tags: [],
          body: "hijack note",
        }),
        "tenantB",
        "note on A's prospect",
        [404],
      );
      refused(
        await tenantB.post(`/development/scouting/prospects/${id}/invite`, { trialOn: day(7) }),
        "tenantB",
        "invite A's prospect",
        [404],
      );
    }
  });
});
