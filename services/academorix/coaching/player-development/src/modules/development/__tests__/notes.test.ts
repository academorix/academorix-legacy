import { withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { player_development as development } from "~encore/clients";

import { authAs, grant, idem } from "#lib/testing";
import { notePreview, validateNote } from "../actions/api-notes.action";
import { CoachNoteRow } from "../../../database/entities/entities";
import { assessmentsDueByTeam, noteCountsByUser } from "../actions/internal.action";
import { getOrm } from "../../../database/orm";
import { code, devWorld, type DevWorld } from "../../../__tests__/test-world";

/*
 * Coach notes (row 2.57): a family never sees a `coach_only` note; sharing makes it visible;
 * only the team's coaches write; another tenant gets nothing; RLS fails closed.
 */

let w: DevWorld;
beforeAll(async () => {
  w = await devWorld("notes");
});

const kid = () => w.u10.athletes[0]!;
const add = (who: DevWorld["owner"], body: string, visibility: string, teamId = w.u10.id) =>
  development.addCoachNote(
    { idempotencyKey: idem(), athleteId: kid(), teamId, body, visibility },
    { authData: who },
  );
const list = (who: DevWorld["owner"], athleteId = kid()) =>
  development.athleteNotes({ athleteId }, { authData: who });

describe("coach notes: visibility", () => {
  it("a family never sees coach_only notes; sharing reveals one", async () => {
    const hidden = await add(
      w.coach,
      "Struggles with the weak foot — keep it between us.",
      "coach_only",
    );
    const shared = await add(w.coach, "Brilliant effort in today's session!", "family");
    expect(hidden.visibility).toBe("coach_only");
    expect(shared.sharedAt).not.toBeNull();

    const fam = await list(w.guardian);
    expect(fam.items.map((n) => n.id)).toContain(shared.id);
    expect(fam.items.map((n) => n.id)).not.toContain(hidden.id);
    expect(fam.items.every((n) => n.visibility === "family")).toBe(true);
    expect(fam.canAdd).toBe(false);

    const staff = await list(w.coach);
    expect(staff.items.map((n) => n.id)).toEqual(expect.arrayContaining([hidden.id, shared.id]));
    expect(staff.canAdd).toBe(true);

    const now = await development.setCoachNoteVisibility(
      { idempotencyKey: idem(), noteId: hidden.id, visibility: "family" },
      { authData: w.coach },
    );
    expect(now.visibility).toBe("family");
    expect((await list(w.guardian)).items.map((n) => n.id)).toContain(hidden.id);

    await development.setCoachNoteVisibility(
      { idempotencyKey: idem(), noteId: hidden.id, visibility: "coach_only" },
      { authData: w.coach },
    );
    expect((await list(w.guardian)).items.map((n) => n.id)).not.toContain(hidden.id);
  });

  it("another family, a coach of another team and finance see nothing", async () => {
    expect(await code(list(w.otherGuardian))).toBe("not_found");
    expect(await code(list(w.otherCoach))).toBe("not_found");
    // Finance may see the athlete (root grant) but covers no team: zero notes either way.
    const fin = await list(w.finance).catch(() => ({ items: [] }));
    expect(fin.items).toEqual([]);
  });

  it("the coach feed lists only covered teams' notes", async () => {
    const mine = await development.coachNotes({}, { authData: w.coach });
    expect(mine.items.length).toBeGreaterThan(0);
    expect(mine.items.every((n) => n.teamId === w.u10.id)).toBe(true);
    expect((await development.coachNotes({}, { authData: w.otherCoach })).items).toEqual([]);
    expect(
      await code(development.coachNotes({ teamId: w.u10.id }, { authData: w.otherCoach })),
    ).toBe("not_found");
  });
});

describe("coach notes: who writes", () => {
  it("families and other teams' coaches can't write; a non-member placement is not found", async () => {
    expect(await code(add(w.guardian, "Hi", "family"))).toMatch(/not_found|permission_denied/);
    expect(await code(add(w.otherCoach, "Hi", "family"))).toBe("not_found");
    expect(await code(add(w.coach, "Hi", "family", w.u12.id))).toBe("not_found");
    expect(await code(add(w.coach, "   ", "family"))).toBe("invalid_argument");
    expect(await code(add(w.coach, "ok", "public"))).toBe("invalid_argument");
  });

  it("only the author or the team's coaches change visibility", async () => {
    const n = await add(w.coach, "Captain material.", "coach_only");
    expect(
      await code(
        development.setCoachNoteVisibility(
          { idempotencyKey: idem(), noteId: n.id, visibility: "family" },
          { authData: w.guardian },
        ),
      ),
    ).toMatch(/not_found|permission_denied/);
    expect(
      await code(
        development.setCoachNoteVisibility(
          { idempotencyKey: idem(), noteId: n.id, visibility: "family" },
          { authData: w.otherCoach },
        ),
      ),
    ).toBe("not_found");
  });
});

describe("coach notes: tenancy", () => {
  it("another tenant's caller gets not_found; without withTenant RLS returns zero rows", async () => {
    const other = await devWorld("notes-b");
    const n = await add(w.coach, "Tenant A only.", "family");
    expect(await code(list(other.owner, kid()))).toBe("not_found");
    expect(
      await code(
        development.setCoachNoteVisibility(
          { idempotencyKey: idem(), noteId: n.id, visibility: "coach_only" },
          { authData: other.owner },
        ),
      ),
    ).toBe("not_found");
    const stranger = authAs({ tenantID: other.tenantId, grants: [grant("owner", other.rootPath)] });
    expect((await development.coachNotes({}, { authData: stranger })).items).toEqual([]);

    const orm = await getOrm();
    const conn = orm.em.fork().getConnection();
    expect((await conn.execute(`SELECT count(*)::int AS n FROM coach_notes`))[0]?.n).toBe(0);
    await expect(orm.em.fork().find(CoachNoteRow, {})).rejects.toThrow(/filter 'tenant'/);
    const inA = await withTenant(orm, { tenantID: w.tenantId }, (x) => x.count(CoachNoteRow, {}));
    expect(inA).toBeGreaterThan(0);
  });
});

describe("coach notes: pure helpers", () => {
  it("validates body and visibility", () => {
    expect(validateNote("ok", "family")).toBeNull();
    expect(validateNote(" ", "family")).not.toBeNull();
    expect(validateNote("x".repeat(2001), "family")).not.toBeNull();
    expect(validateNote("ok", "everyone")).not.toBeNull();
  });

  it("previews are one line and at most 90 characters", () => {
    expect(notePreview("short\nnote")).toBe("short note");
    const p = notePreview("word ".repeat(40));
    expect(p.length).toBeLessThanOrEqual(90);
    expect(p.endsWith("…")).toBe(true);
  });
});

describe("weekly digest counts (spec 057 V.42)", () => {
  it("pure: notes reach each child's guardians and the athlete; due = never or long ago", () => {
    const counts = noteCountsByUser(
      [{ athleteId: "a1" }, { athleteId: "a1" }, { athleteId: "a2" }],
      [
        { userId: "mum", athleteId: "a1" },
        { userId: "mum", athleteId: "a2" },
        { userId: "dad", athleteId: "a3" },
      ],
      new Map([["a2", "teen"]]),
    );
    expect(Object.fromEntries(counts)).toEqual({ mum: 3, teen: 1 });
    const cutoff = new Date("2026-09-01T00:00:00Z");
    const due = assessmentsDueByTeam(
      [
        { id: "e1", teamId: "t1" },
        { id: "e2", teamId: "t1" },
        { id: "e3", teamId: "t2" },
      ],
      new Map([
        ["e1", new Date("2026-10-01T00:00:00Z")],
        ["e3", new Date("2026-08-01T00:00:00Z")],
      ]),
      cutoff,
    );
    expect(Object.fromEntries(due)).toEqual({ t1: 1, t2: 1 });
  });

  it("counts this week's family notes for the guardian, never coach-only ones", async () => {
    const since = new Date(Date.now() - 7 * 86_400_000).toISOString();
    const before = await development.digestCountsInternal({
      tenantId: w.tenantId,
      since,
      assessEveryDays: 0,
    });
    const mine = () => before.notes.find((n) => n.userId === w.guardian.userID)?.count ?? 0;
    const start = mine();
    await add(w.coach, "Coach-only: not in the digest.", "coach_only");
    await add(w.coach, "Great first touch today!", "family");
    const after = await development.digestCountsInternal({
      tenantId: w.tenantId,
      since,
      assessEveryDays: 0,
    });
    expect(after.notes.find((n) => n.userId === w.guardian.userID)?.count).toBe(start + 1);
    expect(after.notes.some((n) => n.userId === w.otherGuardian.userID)).toBe(false);
    expect(after.assessmentsDue).toEqual([]);
    const later = await development.digestCountsInternal({
      tenantId: w.tenantId,
      since: new Date(Date.now() + 86_400_000).toISOString(),
      assessEveryDays: 42,
    });
    expect(later.notes).toEqual([]);
    expect(later.assessmentsDue.find((a) => a.teamId === w.u10.id)?.due).toBeGreaterThan(0);
  });
});
