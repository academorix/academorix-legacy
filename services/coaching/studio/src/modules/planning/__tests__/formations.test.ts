import { beforeAll, describe, expect, it } from "vitest";
import { studio } from "~encore/clients";

import { idem } from "../../../../../../lib/testing";
import {
  opsWorld,
  type OpsWorld,
} from "../../../../../../academy/scheduling/src/__tests__/test-world";

/* Academy formations (row 2.67): create, edit as a new version, lineups pin the version. */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

const slots = (depth: number) =>
  ["gk", "d1", "d2", "m1", "f1"].map((id, i) => ({
    id,
    role: i === 0 ? "GK" : "P",
    depth: i === 0 ? 0.02 : depth,
    lateral: i === 0 ? 0.5 : i / 5,
  }));

let w: OpsWorld;
beforeAll(async () => {
  w = await opsWorld("studiofmn");
});

describe("academy formations", () => {
  it("a coach saves a formation; the slot count must fill the format", async () => {
    const f = await studio.createStudioFormation(
      {
        idempotencyKey: idem(),
        sportKey: "football",
        format: "football-5",
        name: "Diamond",
        area: "full",
        phase: "shape",
        slots: slots(0.3),
      },
      { authData: w.headCoach },
    );
    expect(f).toMatchObject({ name: "Diamond", version: 1, canEdit: true });
    expect(f.id).toMatch(/^fmn_/);
    expect(
      await code(
        studio.createStudioFormation(
          {
            idempotencyKey: idem(),
            sportKey: "football",
            format: "football-11",
            name: "Too few",
            area: "full",
            phase: "shape",
            slots: slots(0.3),
          },
          { authData: w.headCoach },
        ),
      ),
    ).toBe("invalid_argument");
    expect(
      (
        await studio.studioFormations({ sportKey: "football" }, { authData: w.coach })
      ).formations.map((x) => x.id),
    ).toContain(f.id);
  });

  it("only the creator or an academy editor edits; stale versions abort", async () => {
    const f = await studio.createStudioFormation(
      {
        idempotencyKey: idem(),
        sportKey: "football",
        format: "football-5",
        name: "Mine",
        area: "full",
        phase: "shape",
        slots: slots(0.3),
      },
      { authData: w.headCoach },
    );
    const edit = { name: "Theirs", area: "full", phase: "shape", slots: slots(0.4) };
    expect(
      await code(
        studio.updateStudioFormation(
          { idempotencyKey: idem(), id: f.id, version: 1, ...edit },
          { authData: w.coach },
        ),
      ),
    ).toBe("permission_denied");
    const v2 = await studio.updateStudioFormation(
      { idempotencyKey: idem(), id: f.id, version: 1, ...edit },
      { authData: w.owner },
    );
    expect(v2.version).toBe(2);
    expect(
      await code(
        studio.updateStudioFormation(
          { idempotencyKey: idem(), id: f.id, version: 1, ...edit },
          { authData: w.owner },
        ),
      ),
    ).toBe("aborted");
  });

  it("a v1 lineup still renders its v1 shape after the formation moves to v2", async () => {
    const f = await studio.createStudioFormation(
      {
        idempotencyKey: idem(),
        sportKey: "football",
        format: "football-5",
        name: "Pinned",
        area: "full",
        phase: "shape",
        slots: slots(0.3),
      },
      { authData: w.headCoach },
    );
    const l = await studio.saveStudioLineup(
      {
        idempotencyKey: idem(),
        title: "Five-a-side",
        teamId: w.u10.id,
        eventId: null,
        surfaceId: "football-5",
        sharedWithAthletes: false,
        formationId: f.id,
        slots: f.slots.map((s) => ({ slotId: s.id, role: s.role, athleteId: null })),
        bench: [],
        captainId: null,
        setPieces: [],
        notes: null,
      },
      { authData: w.headCoach },
    );
    expect(l.formationVersion).toBe(1);
    await studio.updateStudioFormation(
      {
        idempotencyKey: idem(),
        id: f.id,
        version: 1,
        name: "Pinned (high line)",
        area: "full",
        phase: "shape",
        slots: slots(0.6),
      },
      { authData: w.headCoach },
    );
    const again = await studio.studioLineup({ id: l.id }, { authData: w.headCoach });
    expect(again.formationVersion).toBe(1);
    expect(again.formation).toMatchObject({ id: f.id, version: 1, name: "Pinned" });
    expect(again.formation?.slots[1]?.depth).toBe(0.3);
  });

  it("a lineup can't use a formation whose slots don't match", async () => {
    const f = await studio.createStudioFormation(
      {
        idempotencyKey: idem(),
        sportKey: "football",
        format: "football-5",
        name: "Strict",
        area: "full",
        phase: "shape",
        slots: slots(0.3),
      },
      { authData: w.headCoach },
    );
    expect(
      await code(
        studio.saveStudioLineup(
          {
            idempotencyKey: idem(),
            title: "Wrong slots",
            teamId: w.u10.id,
            eventId: null,
            surfaceId: "football-5",
            sharedWithAthletes: false,
            formationId: f.id,
            slots: [{ slotId: "nope", role: "P", athleteId: null }],
            bench: [],
            captainId: null,
            setPieces: [],
            notes: null,
          },
          { authData: w.headCoach },
        ),
      ),
    ).toBe("invalid_argument");
  });
});
