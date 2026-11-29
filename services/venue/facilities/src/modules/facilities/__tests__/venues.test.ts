import { downtown, type VenueModel } from "@academorix/venue";
import { beforeAll, describe, expect, it } from "vitest";
import { facilities, scheduling } from "~encore/clients";

import { idem } from "../../../../../../lib/testing";
import {
  opsWorld,
  type OpsWorld,
} from "../../../../../../academy/scheduling/src/__tests__/test-world";

/*
 * Venue in 3D, step 1 (ADR 0058, D1 to D8): a venue's shape is drawn as a draft, published as versions,
 * restored; the live read never shows a half-edited draft; writes check facilities.manage and the model.
 */

/** The Downtown sample with three of its shapes linked to the test world's schedule spaces. */
function linkedSample(w: OpsWorld): VenueModel {
  const m = structuredClone(downtown);
  const link: Record<string, string> = {
    "pitch-1": w.resources.pitch1,
    "pitch-2": w.resources.pitch2,
    pool: w.resources.pool,
  };
  m.spaces = m.spaces.map((s) => (link[s.id] ? { ...s, resourceId: link[s.id]! } : s));
  return m;
}

describe("venue shape (D1 to D8)", () => {
  let w: OpsWorld;
  beforeAll(async () => {
    w = await opsWorld("venue");
  });

  it("a venue with no shape answers 'not set up' and lists its schedule spaces as not placed (D1, D8)", async () => {
    const r = await facilities.venueModel({ venueId: w.resources.venue }, { authData: w.owner });
    expect(r.status).toBe("not_set_up");
    expect(r.model).toBeNull();
    expect(r.unplaced).toEqual(
      expect.arrayContaining([w.resources.pitch1, w.resources.pitch2, w.resources.pool]),
    );
    const list = await facilities.venues({ authData: w.owner });
    expect(list.venues.find((v) => v.venueId === w.resources.venue)).toMatchObject({
      status: "not_set_up",
      placed: 0,
      canManage: true,
    });
  });

  it("drafts, publishes and reads back the same numbers; the live read never shows the draft (D1 to D5)", async () => {
    const model = linkedSample(w);
    const draft = await facilities.saveVenueDraft(
      { idempotencyKey: idem(), venueId: w.resources.venue, draftVersion: 0, model },
      { authData: w.owner },
    );
    expect(draft).toMatchObject({ status: "draft", draftVersion: 1, source: "draft", failing: [] });
    const live0 = await facilities.venueModel(
      { venueId: w.resources.venue },
      { authData: w.owner },
    );
    expect(live0.model).toBeNull();

    const pub = await facilities.publishVenue(
      { idempotencyKey: idem(), venueId: w.resources.venue, draftVersion: 1 },
      { authData: w.owner },
    );
    expect(pub).toMatchObject({ status: "published", publishedVersion: 1 });
    // The published pin is the venue's place on the schedule's map (Schedule › Map, ACA-2025).
    const placed = (await scheduling.resources({}, { authData: w.owner })).items.find(
      (r) => r.id === w.resources.venue,
    );
    expect(placed?.location).toEqual(downtown.plot.pin);
    const live = await facilities.venueModel({ venueId: w.resources.venue }, { authData: w.owner });
    expect(live.model).toEqual(model);
    expect(live.unplaced).not.toContain(w.resources.pitch1);

    // a three-level building reads back with its rooms on the right levels (D3)
    const marina = (await import("@academorix/venue")).marina;
    const second = await facilities.saveVenueDraft(
      { idempotencyKey: idem(), venueId: w.resources.venue, draftVersion: 1, model: marina },
      { authData: w.owner },
    );
    const back = second.model as VenueModel;
    expect(back.buildings[0]!.levels.map((l) => l.short)).toEqual(["G", "1", "2"]);
    expect(Object.fromEntries(back.spaces.map((s) => [s.id, s.level]))).toMatchObject({
      pool: 0,
      "studio-1": 1,
      fitness: 2,
    });
    // ... and the live page still shows version 1 until it is published (D5)
    expect(
      (await facilities.venueModel({ venueId: w.resources.venue }, { authData: w.owner })).model,
    ).toEqual(model);
  });

  it("restoring a version publishes it again as a new version (D5)", async () => {
    const pub2 = await facilities.publishVenue(
      { idempotencyKey: idem(), venueId: w.resources.venue, draftVersion: 2 },
      { authData: w.owner },
    );
    expect(pub2.publishedVersion).toBe(2);
    const restored = await facilities.restoreVenueVersion(
      { idempotencyKey: idem(), venueId: w.resources.venue, version: 1 },
      { authData: w.owner },
    );
    expect(restored.publishedVersion).toBe(3);
    expect(restored.model).toEqual(linkedSample(w));
    const versions = await facilities.venueVersions(
      { venueId: w.resources.venue },
      { authData: w.owner },
    );
    expect(versions.items.map((v) => [v.version, v.restoredFrom, v.live])).toEqual([
      [3, 1, true],
      [2, null, false],
      [1, null, false],
    ]);
  });

  it("refuses a stale draft, a broken model, a link outside the venue and a publish that fails its checks", async () => {
    const now = await facilities.venueModel(
      { venueId: w.resources.venue, draft: true },
      { authData: w.owner },
    );
    await expect(
      facilities.saveVenueDraft(
        {
          idempotencyKey: idem(),
          venueId: w.resources.venue,
          draftVersion: now.draftVersion - 1,
          model: downtown,
        },
        { authData: w.owner },
      ),
    ).rejects.toMatchObject({ code: "aborted" });
    await expect(
      facilities.saveVenueDraft(
        {
          idempotencyKey: idem(),
          venueId: w.resources.venue,
          draftVersion: now.draftVersion,
          model: { schema: 1, name: "x" },
        },
        { authData: w.owner },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    const outside = structuredClone(downtown);
    outside.spaces[3] = { ...outside.spaces[3]!, resourceId: w.resources.venue };
    await expect(
      facilities.saveVenueDraft(
        {
          idempotencyKey: idem(),
          venueId: w.resources.venue,
          draftVersion: now.draftVersion,
          model: outside,
        },
        { authData: w.owner },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    const overlap = structuredClone(downtown);
    overlap.spaces.find((s) => s.id === "padel-1")!.rect = [40, 50, 20, 10];
    const saved = await facilities.saveVenueDraft(
      {
        idempotencyKey: idem(),
        venueId: w.resources.venue,
        draftVersion: now.draftVersion,
        model: overlap,
      },
      { authData: w.owner },
    );
    expect(saved.failing).toContain("Pitch 2 overlaps Padel 1");
    await expect(
      facilities.publishVenue(
        { idempotencyKey: idem(), venueId: w.resources.venue, draftVersion: saved.draftVersion },
        { authData: w.owner },
      ),
    ).rejects.toMatchObject({ code: "failed_precondition" });
  });

  it("a coach cannot change the venue's shape or read its draft", async () => {
    await expect(
      facilities.saveVenueDraft(
        { idempotencyKey: idem(), venueId: w.resources.venue, draftVersion: 99, model: downtown },
        { authData: w.coach },
      ),
    ).rejects.toMatchObject({ code: expect.stringMatching(/permission_denied|not_found/) });
    await expect(
      facilities.venueModel({ venueId: w.resources.venue, draft: true }, { authData: w.coach }),
    ).rejects.toMatchObject({
      code: expect.stringMatching(/permission_denied|not_found/),
    });
  });

  it("an unknown venue id is not_found", async () => {
    await expect(
      facilities.venueModel({ venueId: w.resources.pitch1 }, { authData: w.owner }),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("a space made before the venue can be moved under it and then placed (D8); a cycle is refused", async () => {
    const venue = await facilities.venueModel(
      { venueId: w.resources.venue },
      { authData: w.owner },
    );
    const branch = (await scheduling.resources({}, { authData: w.owner })).items.find(
      (r) => r.id === w.resources.venue,
    )!.branchScopeId;
    const loose = await scheduling.saveResource(
      {
        idempotencyKey: idem(),
        kind: "court",
        name: "Court outside",
        branchScopeId: branch,
        shared: false,
        sportKeys: ["tennis"],
      },
      { authData: w.owner },
    );
    expect(venue.scheduleSpaces.map((s) => s.id)).not.toContain(loose.id);
    await scheduling.saveResource(
      {
        idempotencyKey: idem(),
        id: loose.id,
        kind: "court",
        name: "Court outside",
        branchScopeId: branch,
        parentId: w.resources.venue,
      },
      { authData: w.owner },
    );
    const after = await facilities.venueModel(
      { venueId: w.resources.venue },
      { authData: w.owner },
    );
    expect(after.unplaced).toContain(loose.id);
    await expect(
      scheduling.saveResource(
        {
          idempotencyKey: idem(),
          id: w.resources.venue,
          kind: "venue",
          name: "Venue",
          branchScopeId: branch,
          parentId: loose.id,
        },
        { authData: w.owner },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });
});
