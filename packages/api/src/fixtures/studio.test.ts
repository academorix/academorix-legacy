import {
  applyFormation,
  emptyBoardContent,
  formation,
  placeAthlete,
  slotsFor,
} from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { isApiError } from "../errors";
import { createFixtureClient } from "./client";

const NOW = new Date("2026-09-23T13:00:00");
const key = () => Math.random().toString(36).slice(2);
const code = async (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: unknown) => (isApiError(e) ? e.code : "unknown"),
  );
const client = () => createFixtureClient({ latencyMs: 0, now: NOW });
const as = async (email: string) => {
  const c = client();
  await c.signIn({ email });
  return c;
};

describe("coach studio — access", () => {
  it("coaches see their teams; console staff see all; families and athletes can't open Studio", async () => {
    const omar = await as("omar@elite.academy");
    expect((await omar.studioTeams()).map((t) => t.id).sort()).toEqual(["tea_u10", "tea_u12g"]);
    const reem = await as("reem@elite.academy");
    expect((await reem.studioTeams()).length).toBeGreaterThanOrEqual(4);
    expect(await code((await as("sara@elite.academy")).studioBoards())).toBe("permission_denied");
    expect(await code((await as("zain@student.elite.academy")).studioDrills())).toBe(
      "permission_denied",
    );
  });

  it("a coach can't read another team's board (404, not 403)", async () => {
    const lina = await as("lina@elite.academy");
    expect(await code(lina.studioBoard("brd_u10shape"))).toBe("not_found");
    expect((await lina.studioBoards()).map((b) => b.id)).toEqual(["brd_swimthreshold"]);
  });
});

describe("coach studio — boards", () => {
  it("creates, updates with optimistic locking, and replays idempotently", async () => {
    const c = await as("omar@elite.academy");
    const squad = await c.studioSquad({ teamId: "tea_u10" });
    const first = squad.players[0]!;
    let content = applyFormation(emptyBoardContent("field", "football-7"), "7-321");
    content = placeAthlete(
      content,
      { athleteId: first.athleteId, label: first.label, number: first.number },
      { tokenId: content.tokens[0]!.id },
    );
    const k = key();
    const draft = {
      idempotencyKey: k,
      title: "Defending shape",
      sportKey: "football" as const,
      teamId: "tea_u10" as const,
      content,
      sharedWithAthletes: false,
    };
    const b = await c.saveStudioBoard(draft);
    expect(b.version).toBe(1);
    expect((await c.saveStudioBoard(draft)).id).toBe(b.id);
    const v2 = await c.saveStudioBoard({
      ...draft,
      idempotencyKey: key(),
      id: b.id,
      version: 1,
      title: "Defending shape v2",
    });
    expect(v2.version).toBe(2);
    expect(
      await code(c.saveStudioBoard({ ...draft, idempotencyKey: key(), id: b.id, version: 1 })),
    ).toBe("aborted");
  });

  it("rejects invalid documents, wrong surfaces, wrong modes and outsiders", async () => {
    const c = await as("omar@elite.academy");
    const base = {
      title: "X board",
      sportKey: "football" as const,
      teamId: "tea_u10" as const,
      sharedWithAthletes: false,
    };
    const bad = { ...emptyBoardContent("field", "football-7"), layers: [] };
    expect(await code(c.saveStudioBoard({ ...base, idempotencyKey: key(), content: bad }))).toBe(
      "invalid_argument",
    );
    expect(
      await code(
        c.saveStudioBoard({
          ...base,
          idempotencyKey: key(),
          content: emptyBoardContent("field", "tennis"),
        }),
      ),
    ).toBe("invalid_argument");
    expect(
      await code(
        c.saveStudioBoard({
          ...base,
          idempotencyKey: key(),
          content: emptyBoardContent("sets", null),
        }),
      ),
    ).toBe("invalid_argument");
    const outsider = placeAthlete(
      emptyBoardContent("field", "football-7"),
      { athleteId: "ath_zain", label: "Zain", number: null },
      { x: 5, y: 5 },
    );
    expect(
      await code(c.saveStudioBoard({ ...base, idempotencyKey: key(), content: outsider })),
    ).toBe("invalid_argument");
  });

  it("archives instead of deleting", async () => {
    const c = await as("omar@elite.academy");
    await c.archiveStudioItem({ idempotencyKey: key(), kind: "board", id: "brd_u10shape" });
    expect(await code(c.studioBoard("brd_u10shape"))).toBe("not_found");
    expect(c.world.events.length).toBeGreaterThan(0);
  });
});

describe("coach studio — drills", () => {
  it("templates are read-only; forking copies the diagram into an own drill", async () => {
    const c = await as("omar@elite.academy");
    const lib = await c.studioDrills({ sportKey: "football" });
    const rondo = lib.find((d) => d.id === "drl_rondo")!;
    expect(rondo.canEdit).toBe(false);
    expect(
      await code(
        c.saveStudioDrill({
          ...rondo,
          idempotencyKey: key(),
          id: rondo.id,
          version: rondo.version,
          title: "Mine now",
        }),
      ),
    ).toBe("permission_denied");
    const mine = await c.forkStudioDrill({ idempotencyKey: key(), id: rondo.id });
    expect(mine).toMatchObject({ source: "own", canEdit: true });
    expect(mine.boardId).not.toBe(rondo.boardId);
    const diagram = await c.studioBoard(mine.boardId!);
    expect(diagram.content.tokens).toHaveLength(5);
    // Own drills are private to their owner.
    const lina = await as("lina@elite.academy");
    expect((await lina.studioDrills()).some((d) => d.id === mine.id)).toBe(false);
  });

  it("validates drafts with field errors", async () => {
    const c = await as("omar@elite.academy");
    const res = c.saveStudioDrill({
      idempotencyKey: key(),
      sportKey: "football",
      title: "x",
      category: "technical",
      objective: "",
      durationMin: 0,
      intensity: 3,
      minPlayers: 4,
      maxPlayers: null,
      equipment: [],
      coachingPoints: [],
      tags: [],
      ageGroups: [],
    });
    await expect(res).rejects.toMatchObject({ code: "invalid_argument" });
  });
});

describe("coach studio — plans, lineups, sessions", () => {
  it("the seeded plan is attached to the next U10 training and mirrored on the session", async () => {
    const c = await as("omar@elite.academy");
    const plan = await c.studioPlan("spl_u10thu");
    expect(plan.session).not.toBeNull();
    const ev = c.world.events.find((e) => e.id === plan.eventId) as { sessionPlanId?: string };
    expect(ev.sessionPlanId).toBe("spl_u10thu");
    const s = await c.sessionStudio(plan.eventId!);
    expect(s.plan?.id).toBe("spl_u10thu");
    await c.attachToSession({ idempotencyKey: key(), kind: "plan", id: plan.id, eventId: null });
    expect(ev.sessionPlanId ?? null).toBeNull();
  });

  it("lineups attach to matches only and reject duplicates", async () => {
    const c = await as("omar@elite.academy");
    const l = await c.studioLineup("lnp_u10next");
    const training = c.world.events.find(
      (e) => e.teamId === "tea_u10" && e.kind === "training" && e.status !== "cancelled",
    )!;
    expect(
      await code(
        c.attachToSession({
          idempotencyKey: key(),
          kind: "lineup",
          id: l.id,
          eventId: training.id,
        }),
      ),
    ).toBe("failed_precondition");
    const dupe = l.slots[0]!.athleteId!;
    const draft = { ...l, idempotencyKey: key(), bench: [...l.bench, dupe] };
    expect(await code(c.saveStudioLineup(draft))).toBe("invalid_argument");
    const fm = formation("7-321")!;
    const ok = await c.saveStudioLineup({
      ...l,
      idempotencyKey: key(),
      formationId: fm.id,
      slots: slotsFor(fm),
      bench: [],
      captainId: null,
      setPieces: [],
    });
    expect(ok.version).toBe(l.version + 1);
  });

  it("a plan can't link a drill the coach can't see and must be valid", async () => {
    const c = await as("omar@elite.academy");
    const p = await c.studioPlan("spl_u10thu");
    const bad = { ...p, idempotencyKey: key(), blocks: [{ ...p.blocks[0]!, durationMin: 0 }] };
    expect(await code(c.saveStudioPlan(bad))).toBe("invalid_argument");
    const hidden = {
      ...p,
      idempotencyKey: key(),
      blocks: [{ ...p.blocks[0]!, drillId: "drl_nope" }],
    };
    expect(await code(c.saveStudioPlan(hidden))).toBe("invalid_argument");
  });

  it("the squad shows RSVP and availability for a session", async () => {
    const c = await as("omar@elite.academy");
    const l = await c.studioLineup("lnp_u10next");
    const squad = await c.studioSquad({ teamId: "tea_u10", eventId: l.eventId });
    expect(squad.players.length).toBeGreaterThan(5);
    for (const p of squad.players)
      expect(["available", "doubtful", "unavailable"]).toContain(p.availability);
  });
});

describe("coach studio — my role", () => {
  it("an athlete sees shared boards they're on, read-only; not other teams'", async () => {
    const zain = await as("zain@student.elite.academy");
    const roles = await zain.myRoles();
    expect(roles.map((r) => r.id)).toContain("brd_swimthreshold");
    const view = await zain.myRole({ id: "brd_swimthreshold" });
    expect(view.lane).toMatch(/Lane/);
    expect(view.content.mode).toBe("sets");
    expect(await code(zain.myRole({ id: "brd_u10shape" }))).toBe("not_found");
  });

  it("a guardian sees their child's lineup role", async () => {
    const c = await as("omar@elite.academy");
    const l = await c.studioLineup("lnp_u10next");
    const sara = await as("sara@elite.academy");
    const roles = await sara.myRoles();
    const inLineup = [...l.slots.map((s) => s.athleteId), ...l.bench].includes("ath_adam");
    expect(roles.some((r) => r.kind === "lineup" && r.athleteId === "ath_adam")).toBe(inLineup);
  });
});
