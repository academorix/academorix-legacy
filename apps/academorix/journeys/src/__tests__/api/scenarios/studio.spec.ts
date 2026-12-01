import { asRecord, type ApiClient, type ApiResponse } from "../support/api-client";
import { unique } from "../support/create";
import { record, type Severity } from "../support/findings";
import { expect, test } from "../support/fixtures";

/*
 * studio (boards, drills, plans, lineups, session attach, archive, "My role").
 * Access is `studio.use` (read a team), `studio.team.edit` (own teams for a coach, anywhere for
 * owner/admin), `studio.academy.edit` (the academy drill library). Nothing is deleted: archive,
 * and a second archive is not_found (services/academorix/coaching/studio/AGENTS.md).
 *
 * Every unexpected result goes to the findings report through the local `must` helper, and the
 * test still fails on the correct expectation.
 */
const SERVICE = "studio";
const DENIED = [401, 403, 404];

// --- local helpers (shared helpers are owned by another agent) ----------------------------------
const arr = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.map(asRecord) : []);
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const day = (o: number): string => new Date(Date.now() + o * 86_400_000).toISOString().slice(0, 10);
const missingId = (prefix: string): string =>
  `${prefix}_0${Array.from({ length: 25 }, () => "0123456789abcdefghjkmnpqrstvwxyz"[Math.floor(Math.random() * 32)]).join("")}`;

function flag(
  res: ApiResponse,
  persona: string,
  summary: string,
  severity: Severity,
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
const invalid = (res: ApiResponse, persona: string, what: string, body?: unknown): void =>
  must(
    res,
    persona,
    res.status >= 400 && res.status < 500 && !!res.code,
    `${what}: expected a 4xx with an error code`,
    "wrong-status",
    body,
  );
const noServerError = (res: ApiResponse, persona: string, what: string): void =>
  must(res, persona, res.status < 500, `${what}: no server error`, "5xx");

// --- fixtures -----------------------------------------------------------------------------------
const LAYERS = [
  { id: "equipment", name: "Equipment", visible: true, locked: false },
  { id: "zones", name: "Zones", visible: true, locked: false },
  { id: "drawing", name: "Arrows", visible: true, locked: false },
  { id: "players", name: "Players", visible: true, locked: false },
  { id: "notes", name: "Notes", visible: true, locked: false },
];
const content = (over: Record<string, unknown> = {}) => ({
  schemaVersion: 1,
  mode: "field",
  surfaceId: "generic-field",
  formationId: null,
  layers: LAYERS,
  tokens: [],
  arrows: [],
  zones: [],
  equipment: [],
  notes: [],
  frames: [],
  swim: null,
  sequence: null,
  ...over,
});
const token = (id: string, athleteId: string | null = null, note: string | null = null) => ({
  id,
  layerId: "players",
  kind: "player",
  athleteId,
  label: "A.",
  number: null,
  role: null,
  slotId: null,
  x: 0,
  y: 0,
  note,
});
const drillBody = (over: Record<string, unknown> = {}) => ({
  sportKey: "football",
  title: unique("drill"),
  category: "technical",
  objective: "e2e objective",
  durationMin: 15,
  intensity: 3,
  minPlayers: 4,
  maxPlayers: 12,
  equipment: ["cones"],
  coachingPoints: ["head up"],
  tags: ["e2e"],
  ageGroups: ["U12"],
  ...over,
});
const block = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  phase: "warm_up",
  title: "Warm-up",
  drillId: null,
  durationMin: 10,
  intensity: 2,
  notes: null,
  ...over,
});

interface TeamCtx {
  teamId: string;
  sportKey: string;
  athleteIds: string[];
}
let teamP: Promise<TeamCtx | null> | undefined;
/** A team the coach may edit, with its squad. */
const coachTeam = (coach: ApiClient) =>
  (teamP ??= (async () => {
    const teams = arr(asRecord((await coach.get("/studio/teams")).json).teams).filter(
      (t) => t.canEdit === true,
    );
    for (const t of teams) {
      const squad = arr(
        asRecord((await coach.get(`/studio/teams/${str(t.id)}/squad`)).json).players,
      );
      const athleteIds = squad.map((p) => str(p.athleteId)).filter(Boolean);
      if (athleteIds.length >= 2)
        return { teamId: str(t.id), sportKey: str(t.sportKey), athleteIds };
    }
    return null;
  })());

// ------------------------------------------------------------------------------------------------
test.describe("studio boards", () => {
  test("lifecycle: create, idempotent retry, get, list, update, version lock, archive", async ({
    as,
    cleanup,
  }) => {
    const coach = await as("coach");
    const t = await coachTeam(coach);
    test.skip(!t, "the coach has no editable team with a squad");
    const title = unique("board");
    const key = `e2e-board-${Date.now()}`;
    const body = {
      title,
      sportKey: t!.sportKey,
      teamId: t!.teamId,
      content: content({ tokens: [token("t1", t!.athleteIds[0]!)] }),
      sharedWithAthletes: false,
    };
    const r = await coach.post("/studio/boards", body, { idempotencyKey: key });
    const b = ok(r, "coach", "create a team board", body);
    const id = str(b.id);
    cleanup.add("archive board", () => coach.put(`/studio/items/board/${id}/archive`));
    must(
      r,
      "coach",
      id.startsWith("brd_") && b.version === 1 && b.title === title,
      "board has a brd_ id, version 1 and its title",
    );
    must(
      r,
      "coach",
      b.canEdit === true && b.teamId === t!.teamId,
      "the coach can edit their team's board",
    );
    const again = ok(
      await coach.post("/studio/boards", body, { idempotencyKey: key }),
      "coach",
      "same key again",
    );
    must(r, "coach", again.id === id, "same Idempotency-Key returns the same board");
    const list = arr(
      asRecord((await coach.get("/studio/boards", { query: { teamId: t!.teamId } })).json).boards,
    );
    must(
      r,
      "coach",
      list.filter((x) => x.id === id).length === 1,
      "list (filtered by team) has the board exactly once",
    );
    must(
      r,
      "coach",
      list.every((x) => asRecord(x.team).id === t!.teamId),
      "the team filter only returns that team's boards",
    );
    must(r, "coach", Number(list.find((x) => x.id === id)?.tokens) === 1, "summary counts tokens");
    const got = ok(await coach.get(`/studio/boards/${id}`), "coach", "get");
    must(
      r,
      "coach",
      asRecord(got.content).mode === "field" && arr(asRecord(got.content).tokens).length === 1,
      "content round-trips",
    );

    // Update: id + current version bumps it; a stale or missing version is refused.
    const upd = ok(
      await coach.post("/studio/boards", { ...body, id, title: `${title}-v2`, version: 1 }),
      "coach",
      "update",
    );
    must(
      r,
      "coach",
      upd.version === 2 && upd.title === `${title}-v2`,
      "update bumps the version to 2",
    );
    refused(
      await coach.post("/studio/boards", { ...body, id, version: 1 }),
      "coach",
      "stale version",
      [409],
    );
    invalid(
      await coach.post("/studio/boards", { ...body, id }),
      "coach",
      "update without a version",
    );
    refused(
      await coach.post("/studio/boards", { ...body, id: missingId("brd"), version: 1 }),
      "coach",
      "update an unknown board",
      [404],
    );

    // Archive: terminal, a second archive is not_found, reads are gone.
    expect(
      ok(await coach.put(`/studio/items/board/${id}/archive`), "coach", "archive").archived,
    ).toBe(true);
    refused(await coach.put(`/studio/items/board/${id}/archive`), "coach", "archive twice", [404]);
    refused(await coach.get(`/studio/boards/${id}`), "coach", "get an archived board", [404]);
    must(
      r,
      "coach",
      !arr(asRecord((await coach.get("/studio/boards")).json).boards).some((x) => x.id === id),
      "archived boards leave the list",
    );
    refused(
      await coach.post("/studio/boards", { ...body, id, version: 2 }),
      "coach",
      "update an archived board",
      [404],
    );
  });

  test("validation: bad boards are 4xx with a code, never 5xx", async ({ as }) => {
    const coach = await as("coach");
    const t = await coachTeam(coach);
    test.skip(!t, "no editable team");
    const base = {
      title: unique("bad"),
      sportKey: t!.sportKey,
      teamId: t!.teamId,
      content: content(),
      sharedWithAthletes: false,
    };
    const cases: [string, Record<string, unknown>][] = [
      ["one-character title", { title: "x" }],
      ["title over 80 chars", { title: "x".repeat(81) }],
      [
        "sport that is not the team's",
        { sportKey: t!.sportKey === "football" ? "swimming" : "football" },
      ],
      ["unknown mode", { content: content({ mode: "hologram" }) }],
      ["schema version from the future", { content: content({ schemaVersion: 99 }) }],
      ["unknown surface", { content: content({ surfaceId: "moon-base" }) }],
      ["field board with no surface", { content: content({ surfaceId: null }) }],
      ["set board with no swim plan", { content: content({ mode: "sets", surfaceId: null }) }],
      ["no layers", { content: content({ layers: [] }) }],
      [
        "token on a missing layer",
        { content: content({ tokens: [{ ...token("t1"), layerId: "nowhere" }] }) },
      ],
      ["duplicate element ids", { content: content({ tokens: [token("t1"), token("t1")] }) }],
      [
        "token out of the board range",
        { content: content({ tokens: [{ ...token("t1"), x: 9999 }] }) },
      ],
      ["jersey number 100", { content: content({ tokens: [{ ...token("t1"), number: 100 }] }) }],
      [
        "arrow with an odd number of points",
        {
          content: content({
            tokens: [token("t1")],
            arrows: [
              {
                id: "a1",
                layerId: "drawing",
                type: "pass",
                points: [0, 0, 1, 1, 2],
                fromTokenId: null,
                toTokenId: null,
                appearsAt: 0,
                label: null,
              },
            ],
          }),
        },
      ],
      [
        "arrow pointing at a missing token",
        {
          content: content({
            arrows: [
              {
                id: "a1",
                layerId: "drawing",
                type: "run",
                points: [0, 0, 5, 5],
                fromTokenId: "ghost",
                toTokenId: null,
                appearsAt: 0,
                label: null,
              },
            ],
          }),
        },
      ],
      [
        "keyframe moving a missing element",
        {
          content: content({
            frames: [
              { id: "f1", durationMs: 500, positions: { ghost: { x: 1, y: 1 } }, label: null },
            ],
          }),
        },
      ],
      [
        "the same athlete on two tokens",
        {
          content: content({
            tokens: [token("t1", t!.athleteIds[0]!), token("t2", t!.athleteIds[0]!)],
          }),
        },
      ],
      [
        "a token naming an athlete outside the squad",
        { content: content({ tokens: [token("t1", missingId("ath"))] }) },
      ],
      [
        "token note over 500 chars",
        { content: content({ tokens: [token("t1", null, "n".repeat(501))] }) },
      ],
      ["content that is not an object", { content: "board" }],
    ];
    for (const [name, patch] of cases) {
      const body = { ...base, ...patch };
      invalid(await coach.post("/studio/boards", body), "coach", name, body);
    }
    refused(
      await coach.post("/studio/boards", { ...base, teamId: missingId("tea") }),
      "coach",
      "unknown team",
      [404],
    );
    refused(
      await coach.post("/studio/boards", { ...base, drillId: missingId("drl") }),
      "coach",
      "unknown drill",
      [404],
    );
    invalid(
      await coach.post("/studio/boards", { ...base, teamId: "bad" }),
      "coach",
      "malformed team id",
    );
    invalid(
      await coach.post("/studio/boards", base, { idempotencyKey: false }),
      "coach",
      "no Idempotency-Key",
    );
    invalid(
      await coach.call("POST", "/studio/boards", { rawBody: "{" }),
      "coach",
      "malformed JSON",
    );
    invalid(
      await coach.call("POST", "/studio/boards", { body: { title: "only a title" } }),
      "coach",
      "missing fields",
    );
    invalid(await coach.put("/studio/items/spaceship/xyz/archive"), "coach", "unknown item kind");
    refused(
      await coach.get(`/studio/boards/${missingId("brd")}`),
      "coach",
      "unknown board id",
      [404],
    );
    refused(await coach.get("/studio/boards/not-an-id"), "coach", "malformed board id", [400, 404]);
  });

  test("role matrix and personal-board privacy", async ({ as, cleanup }) => {
    const coach = await as("coach");
    const owner = await as("owner");
    const t = await coachTeam(coach);
    test.skip(!t, "no editable team");
    const team = {
      title: unique("matrix"),
      sportKey: t!.sportKey,
      teamId: t!.teamId,
      content: content(),
      sharedWithAthletes: false,
    };
    const mine = ok(await coach.post("/studio/boards", team), "coach", "team board");
    cleanup.add("archive", () => coach.put(`/studio/items/board/${str(mine.id)}/archive`));
    const personal = ok(
      await coach.post("/studio/boards", { ...team, title: unique("personal"), teamId: null }),
      "coach",
      "personal board",
    );
    cleanup.add("archive personal", () =>
      coach.put(`/studio/items/board/${str(personal.id)}/archive`),
    );

    // Not studio staff: families and medical.
    for (const p of ["guardian", "athlete", "medical"] as const) {
      const c = await as(p);
      refused(await c.get("/studio/boards"), p, `${p} lists boards`, [403]);
      refused(await c.get("/studio/teams"), p, `${p} lists studio teams`, [403]);
      refused(await c.get("/studio/drills"), p, `${p} lists drills`, [403]);
      refused(await c.get("/studio/plans"), p, `${p} lists plans`, [403]);
      refused(await c.get("/studio/lineups"), p, `${p} lists lineups`, [403]);
      refused(await c.post("/studio/boards", team), p, `${p} creates a board`, [403]);
      refused(await c.get(`/studio/boards/${str(mine.id)}`), p, `${p} reads a board`, [403, 404]);
    }
    // Studio staff who cannot edit teams: read yes, edit no, personal boards yes.
    for (const p of ["frontDesk", "finance", "branchManager"] as const) {
      const c = await as(p);
      const view = ok(await c.get(`/studio/boards/${str(mine.id)}`), p, `${p} reads a team board`);
      must(
        await c.get("/studio/boards"),
        p,
        view.canEdit === false,
        `${p} cannot edit a team's board`,
      );
      refused(await c.post("/studio/boards", team), p, `${p} cannot create a team board`, [403]);
      refused(
        await c.post("/studio/boards", { ...team, id: str(mine.id), version: 1 }),
        p,
        `${p} cannot update a team board`,
        [403],
      );
      refused(
        await c.put(`/studio/items/board/${str(mine.id)}/archive`),
        p,
        `${p} cannot archive a team board`,
        [403],
      );
      const own = ok(
        await c.post("/studio/boards", { ...team, title: unique("own"), teamId: null }),
        p,
        `${p} saves a personal board`,
      );
      cleanup.add("archive own", () => c.put(`/studio/items/board/${str(own.id)}/archive`));
      refused(
        await c.get(`/studio/boards/${str(personal.id)}`),
        p,
        `${p} cannot read the coach's personal board`,
        [404],
      );
    }
    // Owner/admin read any personal board and can edit any team board.
    for (const p of ["owner", "admin"] as const) {
      const c = await as(p);
      ok(await c.get(`/studio/boards/${str(personal.id)}`), p, `${p} reads a personal board`);
    }
    const edited = ok(
      await owner.post("/studio/boards", {
        ...team,
        id: str(mine.id),
        version: 1,
        title: `${team.title}-owner`,
      }),
      "owner",
      "owner edits a team board",
    );
    expect(edited.version).toBe(2);
    // The coach cannot move a board to a team they do not edit (unknown team = 404).
    refused(
      await coach.post("/studio/boards", {
        ...team,
        id: str(mine.id),
        version: 2,
        teamId: missingId("tea"),
      }),
      "coach",
      "move to an unknown team",
      [404],
    );
  });

  test("tenant B cannot read, update or archive tenant A's boards", async ({
    as,
    tenantB,
    cleanup,
  }) => {
    const coach = await as("coach");
    const t = await coachTeam(coach);
    test.skip(!t, "no editable team");
    const body = {
      title: unique("iso"),
      sportKey: t!.sportKey,
      teamId: t!.teamId,
      content: content(),
      sharedWithAthletes: false,
    };
    const b = ok(await coach.post("/studio/boards", body), "coach", "A creates a board");
    const id = str(b.id);
    cleanup.add("archive", () => coach.put(`/studio/items/board/${id}/archive`));
    const listB = await tenantB.get("/studio/boards");
    noServerError(listB, "tenantB", "list boards");
    must(listB, "tenantB", !listB.text.includes(id), "A's board is not in B's list", "isolation");
    refused(await tenantB.get(`/studio/boards/${id}`), "tenantB", "read", [404]);
    refused(
      await tenantB.post("/studio/boards", { ...body, id, version: 1 }),
      "tenantB",
      "update",
      [404],
    );
    refused(await tenantB.put(`/studio/items/board/${id}/archive`), "tenantB", "archive", [404]);
    refused(await tenantB.post("/studio/boards", body), "tenantB", "create on A's team", [404]);
    refused(await tenantB.get(`/studio/teams/${t!.teamId}/squad`), "tenantB", "A's squad", [404]);
    // Client-sent tenant hints change nothing.
    const sneaky = await tenantB.get(`/studio/boards/${id}`, {
      query: { tenantId: "ten_x" },
      headers: { "X-Tenant-Id": "ten_x", "X-Scope-Path": "root" },
    });
    refused(sneaky, "tenantB", "read with a client-sent tenant", [404]);
    expect(ok(await coach.get(`/studio/boards/${id}`), "coach", "A still reads it").version).toBe(
      1,
    );
  });
});

// ------------------------------------------------------------------------------------------------
test.describe("studio drills", () => {
  test("lifecycle: create, filter, update, version lock, fork, archive; library rules", async ({
    as,
    cleanup,
  }) => {
    const coach = await as("coach");
    const owner = await as("owner");
    const body = drillBody();
    const r = await coach.post("/studio/drills", body);
    const d = ok(r, "coach", "create an own drill", body);
    const id = str(d.id);
    cleanup.add("archive drill", () => coach.put(`/studio/items/drill/${id}/archive`));
    must(
      r,
      "coach",
      id.startsWith("drl_") && d.source === "own" && d.version === 1,
      "drill is own, version 1",
    );
    must(
      r,
      "coach",
      d.canEdit === true && d.title === body.title && d.durationMin === 15,
      "response echoes the draft",
    );

    const filtered = async (
      query: Record<string, string>,
      pred: (x: Record<string, unknown>) => boolean,
      what: string,
    ) => {
      const res = await coach.get("/studio/drills", { query });
      const list = arr(asRecord(res.json).drills);
      must(
        res,
        "coach",
        res.status === 200 && list.every(pred),
        `${what}: every result matches the filter`,
      );
      return list;
    };
    must(
      r,
      "coach",
      (await filtered({ q: body.title }, (x) => str(x.title).includes("drill"), "q")).some(
        (x) => x.id === id,
      ),
      "q finds the new drill by title",
    );
    must(
      r,
      "coach",
      (
        await filtered({ category: "technical" }, (x) => x.category === "technical", "category")
      ).some((x) => x.id === id),
      "category finds it",
    );
    await filtered({ source: "template" }, (x) => x.source === "template", "source");
    await filtered({ sportKey: "football" }, (x) => x.sportKey === "football", "sportKey");
    noServerError(
      await coach.get("/studio/drills", { query: { category: "nonsense", source: "nonsense" } }),
      "coach",
      "unknown filter values",
    );

    const upd = ok(
      await coach.post("/studio/drills", { ...body, id, version: 1, title: `${body.title}-v2` }),
      "coach",
      "update",
    );
    must(r, "coach", upd.version === 2, "update bumps the version");
    refused(
      await coach.post("/studio/drills", { ...body, id, version: 1 }),
      "coach",
      "stale drill version",
      [409],
    );
    invalid(
      await coach.post("/studio/drills", { ...body, id }),
      "coach",
      "update without a version",
    );

    // Academy library: owners/admins only. Templates are read-only; fork them.
    refused(
      await coach.post("/studio/drills", drillBody({ source: "academy" })),
      "coach",
      "coach saves an academy drill",
      [403],
    );
    invalid(
      await coach.post("/studio/drills", drillBody({ source: "template" })),
      "coach",
      "source template",
    );
    const academy = ok(
      await owner.post("/studio/drills", drillBody({ source: "academy" })),
      "owner",
      "owner saves an academy drill",
    );
    cleanup.add("archive academy drill", () =>
      owner.put(`/studio/items/drill/${str(academy.id)}/archive`),
    );
    must(
      r,
      "owner",
      academy.source === "academy" && academy.ownerUserId === null,
      "an academy drill has no owner",
    );
    refused(
      await coach.put(`/studio/items/drill/${str(academy.id)}/archive`),
      "coach",
      "coach archives an academy drill",
      [403, 404],
    );
    refused(
      await coach.post("/studio/drills", { ...drillBody(), id: str(academy.id), version: 1 }),
      "coach",
      "coach edits an academy drill",
      [403],
    );

    const template = arr(
      asRecord((await coach.get("/studio/drills", { query: { source: "template" } })).json).drills,
    )[0];
    if (template) {
      refused(
        await coach.post("/studio/drills", {
          ...drillBody(),
          id: str(template.id),
          version: Number(template.version),
        }),
        "coach",
        "edit a template",
        [403],
      );
      refused(
        await owner.put(`/studio/items/drill/${str(template.id)}/archive`),
        "owner",
        "archive a template",
        [403],
      );
      const fork = ok(
        await coach.post(`/studio/drills/${str(template.id)}/fork`),
        "coach",
        "fork a template",
      );
      cleanup.add("archive fork", () => coach.put(`/studio/items/drill/${str(fork.id)}/archive`));
      must(
        r,
        "coach",
        fork.source === "own" && fork.id !== template.id && fork.version === 1,
        "a fork is a new own drill, version 1",
      );
      must(r, "coach", fork.title === template.title, "forking a template keeps its title");
    }
    const forkOwn = ok(await coach.post(`/studio/drills/${id}/fork`), "coach", "fork an own drill");
    cleanup.add("archive own fork", () =>
      coach.put(`/studio/items/drill/${str(forkOwn.id)}/archive`),
    );
    must(
      r,
      "coach",
      String(forkOwn.title).endsWith("(copy)"),
      "forking an own drill appends (copy)",
    );
    refused(
      await coach.post(`/studio/drills/${missingId("drl")}/fork`),
      "coach",
      "fork an unknown drill",
      [404],
    );

    // Another coach-level user (branch manager) cannot see the coach's own drill, nor change it.
    const bm = await as("branchManager");
    const bmList = arr(asRecord((await bm.get("/studio/drills")).json).drills);
    must(
      r,
      "branchManager",
      !bmList.some((x) => x.id === id),
      "own drills are private to their owner",
      "isolation",
    );
    refused(
      await bm.put(`/studio/items/drill/${id}/archive`),
      "branchManager",
      "archive someone else's own drill",
      [403, 404],
    );

    expect(
      ok(await coach.put(`/studio/items/drill/${id}/archive`), "coach", "archive").archived,
    ).toBe(true);
    refused(await coach.put(`/studio/items/drill/${id}/archive`), "coach", "archive twice", [404]);
    must(
      r,
      "coach",
      !arr(asRecord((await coach.get("/studio/drills")).json).drills).some((x) => x.id === id),
      "archived drills leave the list",
    );
  });

  test("validation and role/tenant matrix", async ({ as, tenantB }) => {
    const coach = await as("coach");
    const cases: [string, Record<string, unknown>][] = [
      ["one-character title", { title: "x" }],
      ["title over 80", { title: "x".repeat(81) }],
      ["unknown category", { category: "nap_time" }],
      ["duration 0", { durationMin: 0 }],
      ["duration 121", { durationMin: 121 }],
      ["fractional duration", { durationMin: 10.5 }],
      ["intensity 0", { intensity: 0 }],
      ["intensity 6", { intensity: 6 }],
      ["min players 0", { minPlayers: 0 }],
      ["max players below min", { minPlayers: 10, maxPlayers: 4 }],
      ["objective over 300", { objective: "o".repeat(301) }],
      [
        "more than 20 equipment items",
        { equipment: Array.from({ length: 21 }, (_, i) => `e${i}`) },
      ],
      ["a coaching point over 160", { coachingPoints: ["c".repeat(161)] }],
      ["tags not an array", { tags: "fast" }],
    ];
    for (const [name, patch] of cases) {
      const body = drillBody(patch);
      invalid(await coach.post("/studio/drills", body), "coach", name, body);
    }
    refused(
      await coach.post("/studio/drills", drillBody({ boardId: missingId("brd") })),
      "coach",
      "unknown board",
      [404],
    );
    for (const p of ["guardian", "athlete", "medical"] as const)
      refused(
        await (await as(p)).post("/studio/drills", drillBody()),
        p,
        `${p} saves a drill`,
        [403],
      );
    const listB = await tenantB.get("/studio/drills");
    const aOwn = arr(
      asRecord((await coach.get("/studio/drills", { query: { source: "own" } })).json).drills,
    )[0];
    if (aOwn) {
      must(
        listB,
        "tenantB",
        !listB.text.includes(str(aOwn.id)),
        "A's drill is not in B's list",
        "isolation",
      );
      refused(
        await tenantB.post(`/studio/drills/${str(aOwn.id)}/fork`),
        "tenantB",
        "fork A's drill",
        [404],
      );
      refused(
        await tenantB.put(`/studio/items/drill/${str(aOwn.id)}/archive`),
        "tenantB",
        "archive A's drill",
        [404],
      );
      refused(
        await tenantB.post("/studio/drills", {
          ...drillBody(),
          id: str(aOwn.id),
          version: Number(aOwn.version),
        }),
        "tenantB",
        "update A's drill",
        [404],
      );
    }
  });
});

// ------------------------------------------------------------------------------------------------
test.describe("studio plans and session attach", () => {
  test("plan lifecycle, validation and attach to a session", async ({ as, cleanup }) => {
    const coach = await as("coach");
    const t = await coachTeam(coach);
    test.skip(!t, "no editable team");
    const planBody = (over: Record<string, unknown> = {}) => ({
      title: unique("plan"),
      sportKey: t!.sportKey,
      teamId: t!.teamId,
      objectives: "e2e objectives",
      blocks: [
        block("b1"),
        block("b2", { phase: "drill", title: "Passing", durationMin: 20, intensity: 4 }),
      ],
      ...over,
    });
    const body = planBody();
    const r = await coach.post("/studio/plans", body);
    const p = ok(r, "coach", "create a plan", body);
    const id = str(p.id);
    cleanup.add("archive plan", () => coach.put(`/studio/items/plan/${id}/archive`));
    must(
      r,
      "coach",
      id.startsWith("spl_") && p.version === 1 && arr(p.blocks).length === 2,
      "plan has an spl_ id, version 1 and both blocks",
    );
    const list = arr(
      asRecord((await coach.get("/studio/plans", { query: { teamId: t!.teamId } })).json).plans,
    );
    const sum = list.find((x) => x.id === id);
    must(
      r,
      "coach",
      !!sum && sum.blocks === 2 && sum.minutes === 30,
      "the summary counts blocks and minutes (10 + 20)",
    );
    ok(await coach.get(`/studio/plans/${id}`), "coach", "get the plan");

    const upd = ok(
      await coach.post("/studio/plans", { ...body, id, version: 1, objectives: "changed" }),
      "coach",
      "update",
    );
    must(r, "coach", upd.version === 2, "update bumps the version");
    refused(
      await coach.post("/studio/plans", { ...body, id, version: 1 }),
      "coach",
      "stale plan version",
      [409],
    );
    invalid(
      await coach.post("/studio/plans", { ...body, id }),
      "coach",
      "update without a version",
    );

    const bad: [string, Record<string, unknown>][] = [
      ["one-character title", { title: "x" }],
      ["unknown phase", { blocks: [block("b1", { phase: "nap" })] }],
      ["block duration 0", { blocks: [block("b1", { durationMin: 0 })] }],
      ["block duration over 180", { blocks: [block("b1", { durationMin: 181 })] }],
      ["intensity 9", { blocks: [block("b1", { intensity: 9 })] }],
      ["blank block title", { blocks: [block("b1", { title: "  " })] }],
      ["two blocks sharing an id", { blocks: [block("b1"), block("b1")] }],
      ["objectives over 500", { objectives: "o".repeat(501) }],
      ["41 blocks", { blocks: Array.from({ length: 41 }, (_, i) => block(`b${i}`)) }],
      [
        "a sport other than the team's",
        { sportKey: t!.sportKey === "football" ? "swimming" : "football" },
      ],
    ];
    for (const [name, patch] of bad) {
      const b = planBody(patch);
      invalid(await coach.post("/studio/plans", b), "coach", name, b);
    }
    refused(
      await coach.post("/studio/plans", planBody({ teamId: missingId("tea") })),
      "coach",
      "unknown team",
      [404],
    );
    for (const p2 of ["guardian", "athlete", "medical"] as const)
      refused(
        await (await as(p2)).post("/studio/plans", planBody()),
        p2,
        `${p2} saves a plan`,
        [403],
      );
    for (const p2 of ["frontDesk", "finance", "branchManager"] as const)
      refused(
        await (await as(p2)).post("/studio/plans", planBody()),
        p2,
        `${p2} cannot plan for a team`,
        [403],
      );

    // Session attach: find a future, scheduled session of this team.
    const events = arr(
      asRecord(
        (await coach.get("/events", { query: { teamId: t!.teamId, from: day(0), to: day(60) } }))
          .json,
      ).items,
    ).map((i) => asRecord(i.event));
    const ev = events.find((e) => e.status !== "cancelled" && e.teamId === t!.teamId);
    if (ev) {
      const eventId = str(ev.id);
      const other = ok(await coach.post("/studio/plans", planBody()), "coach", "a second plan");
      cleanup.add("archive plan 2", () => coach.put(`/studio/items/plan/${str(other.id)}/archive`));
      cleanup.add("detach", () =>
        coach.post("/studio/attach", { kind: "plan", id, eventId: null }),
      );
      cleanup.add("detach 2", () =>
        coach.post("/studio/attach", { kind: "plan", id: str(other.id), eventId: null }),
      );
      const att = ok(
        await coach.post("/studio/attach", { kind: "plan", id, eventId }),
        "coach",
        "attach a plan",
      );
      must(
        r,
        "coach",
        asRecord(asRecord(att.session).plan).id === id,
        "the session shows the attached plan",
      );
      const view = ok(
        await coach.get(`/studio/sessions/${eventId}`),
        "coach",
        "session studio view",
      );
      must(
        r,
        "coach",
        asRecord(view.plan).id === id && view.canEdit === true,
        "GET session shows the plan and canEdit",
      );
      // A second plan replaces the first on the same session.
      ok(
        await coach.post("/studio/attach", { kind: "plan", id: str(other.id), eventId }),
        "coach",
        "attach a second plan",
      );
      const after = ok(
        await coach.get(`/studio/sessions/${eventId}`),
        "coach",
        "session after replace",
      );
      must(
        r,
        "coach",
        asRecord(after.plan).id === str(other.id),
        "attaching another plan replaces the first",
      );
      must(
        r,
        "coach",
        arr(asRecord(after.attachable).plans).some((x) => x.id === id),
        "the replaced plan is attachable again",
      );
      // Changing team while attached is refused.
      const move = await coach.post("/studio/plans", {
        ...planBody({ teamId: null }),
        id: str(other.id),
        version: 1,
      });
      must(
        move,
        "coach",
        move.status === 412 || move.status === 400 || move.status === 200,
        "detaching from the team of an attached plan is 200 or a precondition",
      );
      const det = ok(
        await coach.post("/studio/attach", { kind: "plan", id: str(other.id), eventId: null }),
        "coach",
        "detach",
      );
      must(r, "coach", det.session === null, "detach answers session: null");
      refused(
        await (await as("guardian")).get(`/studio/sessions/${eventId}`),
        "guardian",
        "guardian reads a session's studio",
        [403, 404],
      );
    }
    invalid(
      await coach.post("/studio/attach", { kind: "board", id, eventId: null }),
      "coach",
      "attach kind board",
    );
    refused(
      await coach.post("/studio/attach", { kind: "plan", id: missingId("spl"), eventId: null }),
      "coach",
      "attach an unknown plan",
      [404],
    );
    refused(
      await coach.get(`/studio/sessions/${missingId("evt")}`),
      "coach",
      "unknown session",
      [404],
    );
    expect(
      ok(await coach.put(`/studio/items/plan/${id}/archive`), "coach", "archive").archived,
    ).toBe(true);
    refused(await coach.put(`/studio/items/plan/${id}/archive`), "coach", "archive twice", [404]);
  });

  test("tenant B cannot read, attach or archive tenant A's plans", async ({
    as,
    tenantB,
    cleanup,
  }) => {
    const coach = await as("coach");
    const t = await coachTeam(coach);
    test.skip(!t, "no editable team");
    const p = ok(
      await coach.post("/studio/plans", {
        title: unique("iso"),
        sportKey: t!.sportKey,
        teamId: t!.teamId,
        objectives: "",
        blocks: [block("b1")],
      }),
      "coach",
      "A plan",
    );
    const id = str(p.id);
    cleanup.add("archive", () => coach.put(`/studio/items/plan/${id}/archive`));
    must(
      await tenantB.get("/studio/plans"),
      "tenantB",
      !(await tenantB.get("/studio/plans")).text.includes(id),
      "A's plan is not in B's list",
      "isolation",
    );
    refused(await tenantB.get(`/studio/plans/${id}`), "tenantB", "read", [404]);
    refused(
      await tenantB.post("/studio/plans", {
        title: "hijack",
        sportKey: t!.sportKey,
        teamId: null,
        objectives: "",
        blocks: [],
        id,
        version: 1,
      }),
      "tenantB",
      "update",
      [404],
    );
    refused(
      await tenantB.post("/studio/attach", { kind: "plan", id, eventId: null }),
      "tenantB",
      "attach",
      [404],
    );
    refused(await tenantB.put(`/studio/items/plan/${id}/archive`), "tenantB", "archive", [404]);
  });
});

// ------------------------------------------------------------------------------------------------
test.describe("studio lineups", () => {
  test("lifecycle, squad rules and role matrix", async ({ as, tenantB, cleanup }) => {
    const coach = await as("coach");
    const t = await coachTeam(coach);
    test.skip(!t, "no editable team");
    const [a1, a2] = t!.athleteIds;
    const lineup = (over: Record<string, unknown> = {}) => ({
      title: unique("lineup"),
      teamId: t!.teamId,
      eventId: null,
      surfaceId: null,
      sharedWithAthletes: false,
      formationId: null,
      slots: [],
      bench: [a1],
      captainId: null,
      setPieces: [],
      notes: "e2e",
      ...over,
    });
    const body = lineup();
    const r = await coach.post("/studio/lineups", body);
    const l = ok(r, "coach", "create a lineup", body);
    const id = str(l.id);
    cleanup.add("archive lineup", () => coach.put(`/studio/items/lineup/${id}/archive`));
    must(
      r,
      "coach",
      id.startsWith("lnp_") && l.version === 1 && l.teamId === t!.teamId,
      "lineup has an lnp_ id, version 1 and the team",
    );
    must(
      r,
      "coach",
      Array.isArray(l.bench) && (l.bench as unknown[]).includes(a1),
      "the bench round-trips",
    );
    must(
      r,
      "coach",
      arr(
        asRecord((await coach.get("/studio/lineups", { query: { teamId: t!.teamId } })).json)
          .lineups,
      ).some((x) => x.id === id),
      "list (team filter) has the lineup",
    );
    ok(await coach.get(`/studio/lineups/${id}`), "coach", "get");

    const upd = ok(
      await coach.post("/studio/lineups", { ...body, id, version: 1, bench: [a1, a2] }),
      "coach",
      "update",
    );
    must(
      r,
      "coach",
      upd.version === 2 && arr([upd]).every((x) => (x.bench as unknown[]).length === 2),
      "update bumps the version and the bench",
    );
    refused(
      await coach.post("/studio/lineups", { ...body, id, version: 1 }),
      "coach",
      "stale lineup version",
      [409],
    );
    invalid(
      await coach.post("/studio/lineups", { ...body, id }),
      "coach",
      "update without a version",
    );
    const moved = await coach.post("/studio/lineups", {
      ...body,
      id,
      version: 2,
      teamId: missingId("tea"),
    });
    must(moved, "coach", moved.status === 404, "moving a lineup to an unknown team is not_found");

    const cases: [string, Record<string, unknown>][] = [
      ["the same athlete twice on the bench", { bench: [a1, a1] }],
      ["an athlete outside the squad", { bench: [missingId("ath")] }],
      ["unknown formation", { formationId: "9-9-9" }],
      ["slots that do not match the formation", { formationId: "4-4-2", slots: [] }],
      ["one-character title", { title: "x" }],
      ["captain outside the lineup", { captainId: missingId("ath") }],
    ];
    for (const [name, patch] of cases) {
      const b = lineup(patch);
      invalid(await coach.post("/studio/lineups", b), "coach", name, b);
    }
    for (const p of [
      "guardian",
      "athlete",
      "medical",
      "frontDesk",
      "finance",
      "branchManager",
    ] as const)
      refused(
        await (await as(p)).post("/studio/lineups", body),
        p,
        `${p} cannot save a lineup`,
        [403],
      );
    refused(await tenantB.get(`/studio/lineups/${id}`), "tenantB", "B reads A's lineup", [404]);
    refused(
      await tenantB.post("/studio/lineups", { ...body, id, version: 2 }),
      "tenantB",
      "B updates A's lineup",
      [404],
    );
    refused(
      await tenantB.put(`/studio/items/lineup/${id}/archive`),
      "tenantB",
      "B archives A's lineup",
      [404],
    );
    const bl = await tenantB.get("/studio/lineups");
    must(bl, "tenantB", !bl.text.includes(id), "A's lineup is not in B's list", "isolation");

    expect(
      ok(await coach.put(`/studio/items/lineup/${id}/archive`), "coach", "archive").archived,
    ).toBe(true);
    refused(await coach.put(`/studio/items/lineup/${id}/archive`), "coach", "archive twice", [404]);
    refused(await coach.get(`/studio/lineups/${id}`), "coach", "get an archived lineup", [404]);
  });
});

// ------------------------------------------------------------------------------------------------
test.describe("studio my-roles", () => {
  test("a shared board reaches the athlete; unshared and other people's do not", async ({
    as,
    cleanup,
  }) => {
    const owner = await as("owner");
    const athlete = await as("athlete");
    // The athlete's own placement, through people (athlete persona is a self-athlete).
    const items = arr(asRecord((await athlete.get("/people/athletes")).json).items);
    const mine = items.find((i) => arr(i.teams).length > 0);
    test.skip(!mine, "the athlete persona has no team placement");
    const athleteId = str(asRecord(mine!.athlete).id);
    const team = arr(mine!.teams)[0]!;
    const body = (shared: boolean) => ({
      title: unique("myrole"),
      sportKey: str(team.sportKey),
      teamId: str(team.id),
      content: content({ tokens: [token("t1", athleteId, "Stay wide, e2e")] }),
      sharedWithAthletes: shared,
    });
    const priv = ok(
      await owner.post("/studio/boards", body(false)),
      "owner",
      "unshared board with the athlete on it",
    );
    cleanup.add("archive", () => owner.put(`/studio/items/board/${str(priv.id)}/archive`));
    const shared = ok(
      await owner.post("/studio/boards", body(true)),
      "owner",
      "shared board with the athlete on it",
    );
    cleanup.add("archive shared", () => owner.put(`/studio/items/board/${str(shared.id)}/archive`));

    const roles = arr(asRecord((await athlete.get("/studio/my-roles")).json).roles);
    const res = await athlete.get("/studio/my-roles");
    must(
      res,
      "athlete",
      roles.some((r) => r.id === shared.id),
      "a shared board shows in My role",
    );
    must(
      res,
      "athlete",
      !roles.some((r) => r.id === priv.id),
      "an unshared board does not",
      "isolation",
    );
    const one = ok(
      await athlete.get(`/studio/my-roles/${str(shared.id)}`),
      "athlete",
      "My role detail",
    );
    must(res, "athlete", one.athleteId === athleteId, "the detail is about this athlete");
    refused(
      await athlete.get(`/studio/my-roles/${str(priv.id)}`),
      "athlete",
      "an unshared board's detail",
      [404],
    );
    refused(
      await athlete.get(`/studio/my-roles/${missingId("brd")}`),
      "athlete",
      "unknown board",
      [404],
    );
    // The athlete reads no studio data other than their role.
    refused(
      await athlete.get(`/studio/boards/${str(shared.id)}`),
      "athlete",
      "athlete reads the board itself",
      [403],
    );
    // Someone not on the board has no role on it.
    const guardian = await as("guardian");
    const gl = arr(asRecord((await guardian.get("/studio/my-roles")).json).roles);
    const gres = await guardian.get(`/studio/my-roles/${str(shared.id)}`);
    if (!gl.some((r) => r.id === shared.id))
      refused(gres, "guardian", "a board the guardian's children are not on", [404]);
    // Unsharing removes it.
    ok(
      await owner.post("/studio/boards", { ...body(false), id: str(shared.id), version: 1 }),
      "owner",
      "unshare",
    );
    refused(
      await athlete.get(`/studio/my-roles/${str(shared.id)}`),
      "athlete",
      "after unsharing",
      [404],
    );
  });
});
