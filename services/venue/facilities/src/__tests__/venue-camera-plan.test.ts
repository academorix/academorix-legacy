import { withTenant } from "@academorix/db";
import { downtown, spaceCoverage, type VenueModel } from "@academorix/venue";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { config, facilities } from "~encore/clients";

import type { AuthData } from "../../../../platform/service-kit/auth-data";
import { authAs, idem } from "../../../../platform/service-kit/testing";
import { auditRecorded } from "../../../../platform/audit/src/infra/topics";
import {
  opsWorld,
  type OpsWorld,
} from "../../../../academorix/scheduling/src/__tests__/test-world";
import { PlannedCameraRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";
import { checkCamera, figureChanges } from "../modules/venues/functions/venue-camera-plan";

/*
 * Camera planning on the venue plan (LV13, ACA-1499), behind `facilities.cameraPlan`. Off (the default, everywhere):
 * every endpoint answers not_found for every role and nothing is stored. On: staff who see facilities read the plan,
 * only `facilities.manage` adds, changes and removes; a camera needs the published plan, a space it has and a spot on
 * its drawing; names are unique per venue; a stale version never wins; the audit carries figures and ids, never the
 * note; a space removed by a later plan leaves the camera without coverage. Another academy sees and changes nothing.
 */

const spy = vi.spyOn(auditRecorded, "publish");
afterEach(() => spy.mockClear());
const events = (action: string) =>
  spy.mock.calls.map(([e]) => e).filter((e) => e.action === action);

const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};
const setFlag = (tenantId: string, value: boolean) =>
  config.setFlagOverride(
    {
      idempotencyKey: idem(),
      layer: "tenant",
      tenantId,
      key: "facilities.cameraPlan",
      value,
      reason: "test",
    },
    { authData: operator },
  );

const code = async (p: Promise<unknown>): Promise<string> =>
  p.then(
    () => "ok",
    (e: unknown) =>
      typeof e === "object" && e !== null && "code" in e ? String(e.code) : String(e),
  );

async function publishPlan(w: OpsWorld, model: VenueModel): Promise<void> {
  const as = { authData: w.owner };
  const venueId = w.resources.venue;
  const cur = await facilities.venueModel({ venueId, draft: true }, as);
  const saved = await facilities.saveVenueDraft(
    { idempotencyKey: idem(), venueId, draftVersion: cur.draftVersion, model },
    as,
  );
  await facilities.publishVenue(
    { idempotencyKey: idem(), venueId, draftVersion: saved.draftVersion },
    as,
  );
}

const cameraRows = async (w: OpsWorld) =>
  withTenant(await getOrm(), w.owner, (em) => em.count(PlannedCameraRow, {}));

/** The north camera of Pitch 1 (x 4 to 64, y 4 to 44 on the downtown plan), 6 m up, looking south. */
const NORTH = {
  name: "Pitch 1 north",
  spaceId: "pitch-1",
  x: 34,
  y: 2.4,
  heightM: 6,
  tiltDeg: 28,
  headingDeg: 180,
  lensDeg: 110,
  feed: "recorder",
  mountedOn: "North fence post",
};
const SOUTH = { ...NORTH, name: "Pitch 1 south", y: 45.6, headingDeg: 0, feed: "own_stream" };

const pitch1 = downtown.spaces.find((s) => s.id === "pitch-1");
if (!pitch1) throw new Error("the downtown sample has Pitch 1");

describe("venue camera plan", () => {
  let w: OpsWorld;
  let other: OpsWorld;
  let venueId: string;
  let northId: string;

  beforeAll(async () => {
    w = await opsWorld("campa");
    other = await opsWorld("campb");
    venueId = w.resources.venue;
  });

  const owner = () => ({ authData: w.owner });
  const add = (over: Partial<typeof NORTH> = {}, as = owner(), key = idem()) =>
    facilities.addPlannedCamera({ idempotencyKey: key, venueId, ...NORTH, ...over }, as);
  const plan = (as = owner()) => facilities.venueCameraPlan({ venueId }, as);

  it("flag off (the default): not_found for every role, nothing stored", async () => {
    for (const authData of [w.owner, w.frontDesk, w.coach, w.guardian]) {
      const as = { authData };
      expect(await code(plan(as))).toBe("not_found");
      expect(await code(add({}, as))).toBe("not_found");
      expect(
        await code(
          facilities.updatePlannedCamera(
            { idempotencyKey: idem(), venueId, cameraId: "fpc_x", version: 1, ...NORTH },
            as,
          ),
        ),
      ).toBe("not_found");
      expect(
        await code(
          facilities.removePlannedCamera(
            { idempotencyKey: idem(), venueId, cameraId: "fpc_x", version: 1 },
            as,
          ),
        ),
      ).toBe("not_found");
    }
    expect(await cameraRows(w)).toBe(0);
    expect(events("planned_camera.added")).toHaveLength(0);
  });

  it("on, before the plan is published: an empty plan, and a camera is refused", async () => {
    await setFlag(w.tenantId, true);
    expect(await plan()).toMatchObject({
      venueId,
      venuePublished: false,
      plot: null,
      spaces: [],
      cameras: [],
      limit: 60,
      canManage: true,
    });
    expect(await code(add())).toBe("failed_precondition");
    expect(await cameraRows(w)).toBe(0);
  });

  it("adds a camera on the published plan, with its figures, reach and coverage", async () => {
    await publishPlan(w, downtown);
    const c = await add();
    northId = c.id;
    expect(c).toMatchObject({
      name: "Pitch 1 north",
      spaceId: "pitch-1",
      spaceName: "Pitch 1",
      x: 34,
      y: 2.4,
      heightM: 6,
      tiltDeg: 28,
      headingDeg: 180,
      bearingDeg: 180,
      compass: "S",
      lensDeg: 110,
      feed: "recorder",
      mountedOn: "North fence post",
      outsidePlot: false,
      version: 1,
    });
    expect(c.id).toMatch(/^fpc_/);
    expect(c.coverage).toBe(
      spaceCoverage(pitch1, [
        { at: [34, 2.4], heightM: 6, tiltDeg: 28, headingDeg: 180, lensDeg: 110 },
      ]),
    );
    expect(c.nearM).toBeGreaterThan(0);
    expect(c.farM).toBeGreaterThan(c.nearM);
  });

  it("the plan lists every space of the published plan with its cameras and their joint coverage", async () => {
    const south = await add(SOUTH);
    const p = await plan();
    expect(p.venuePublished).toBe(true);
    expect(p.plot).toEqual({ width: 120, depth: 80, bearingDeg: 0 });
    expect(p.spaces.map((s) => s.id)).toEqual(downtown.spaces.map((s) => s.id));
    const p1 = p.spaces.find((s) => s.id === "pitch-1");
    expect(p1?.cameraIds).toEqual([northId, south.id]);
    const one = p.cameras.find((c) => c.id === northId)?.coverage ?? 0;
    expect(p1?.coverage).toBeGreaterThan(one);
    expect(p.spaces.find((s) => s.id === "pool")).toMatchObject({ cameraIds: [], coverage: null });
    // places and numbers only: no member's id or name
    for (const person of [w.owner, w.coach, w.guardian, w.frontDesk, w.headCoach])
      expect(JSON.stringify(p)).not.toContain(person.userID);
    expect(JSON.stringify(p)).not.toContain("Olivia Owner");
  });

  it("the front desk (facilities.view) reads the plan but cannot change it; coaches and families never see it", async () => {
    const desk = { authData: w.frontDesk };
    const seen = await plan(desk);
    expect(seen.canManage).toBe(false);
    expect(seen.cameras.map((c) => c.id)).toContain(northId);
    expect(await code(add({ name: "Desk camera" }, desk))).toBe("permission_denied");
    for (const authData of [w.coach, w.headCoach, w.guardian]) {
      const as = { authData };
      expect(["not_found", "permission_denied"]).toContain(await code(plan(as)));
      expect(["not_found", "permission_denied"]).toContain(await code(add({ name: "Nope" }, as)));
    }
    expect(await cameraRows(w)).toBe(2);
  });

  it("refuses a space not in the plan, a spot off the drawing, figures out of range, an unknown feed and contact details", async () => {
    expect(await code(add({ name: "A", spaceId: "pitch-9" }))).toBe("invalid_argument");
    expect(await code(add({ name: "B", x: 121 }))).toBe("invalid_argument");
    expect(await code(add({ name: "C", heightM: 0.1 }))).toBe("invalid_argument");
    expect(await code(add({ name: "D", tiltDeg: 95 }))).toBe("invalid_argument");
    expect(await code(add({ name: "E", headingDeg: 360 }))).toBe("invalid_argument");
    expect(await code(add({ name: "F", lensDeg: 10 }))).toBe("invalid_argument");
    expect(await code(add({ name: "G", feed: "live" }))).toBe("invalid_argument");
    expect(await code(add({ name: "Call 050 123 4567" }))).toBe("invalid_argument");
    expect(await code(add({ name: "H", mountedOn: "ask coach@example.com" }))).toBe(
      "invalid_argument",
    );
    expect(await code(add({ name: "   " }))).toBe("invalid_argument");
    expect(await cameraRows(w)).toBe(2);
  });

  it("names are unique per venue, whatever the case", async () => {
    expect(await code(add({ name: "pitch 1 NORTH" }))).toBe("already_exists");
    expect(await cameraRows(w)).toBe(2);
  });

  it("a replay adds once and is audited once, with figures and ids, never the note", async () => {
    const key = idem();
    const a = await add(
      { name: "Pool corner", spaceId: "pool", x: 72, y: 44, headingDeg: 135 },
      owner(),
      key,
    );
    const b = await add(
      { name: "Pool corner", spaceId: "pool", x: 72, y: 44, headingDeg: 135 },
      owner(),
      key,
    );
    expect(b).toEqual(a);
    const audited = events("planned_camera.added");
    expect(audited).toHaveLength(1);
    expect(audited[0]).toMatchObject({
      actor: { userId: w.owner.userID },
      target: { type: "planned_camera", id: a.id },
    });
    expect(audited[0]?.changes.map((c) => c.field)).toEqual([
      "venueId",
      "spaceId",
      "x",
      "y",
      "heightM",
      "tiltDeg",
      "headingDeg",
      "lensDeg",
      "feed",
      "mounted",
    ]);
    expect(JSON.stringify(audited[0])).not.toContain("North fence post");
  });

  it("moves and turns a camera; the audit lists only what changed; a stale version is aborted", async () => {
    const before = (await plan()).cameras.find((c) => c.id === northId);
    expect(before?.version).toBe(1);
    const moved = await facilities.updatePlannedCamera(
      {
        idempotencyKey: idem(),
        venueId,
        cameraId: northId,
        version: 1,
        ...NORTH,
        x: 44.444,
        headingDeg: 190.04,
        mountedOn: "",
      },
      owner(),
    );
    expect(moved).toMatchObject({ x: 44.44, headingDeg: 190, mountedOn: null, version: 2 });
    const changed = events("planned_camera.changed");
    expect(changed).toHaveLength(1);
    expect(changed[0]?.changes.map((c) => c.field)).toEqual([
      "version",
      "x",
      "headingDeg",
      "mounted",
    ]);
    expect(
      await code(
        facilities.updatePlannedCamera(
          { idempotencyKey: idem(), venueId, cameraId: northId, version: 1, ...NORTH, x: 10 },
          owner(),
        ),
      ),
    ).toBe("aborted");
    expect((await plan()).cameras.find((c) => c.id === northId)?.x).toBe(44.44);
  });

  it("renaming onto another camera's name is refused", async () => {
    expect(
      await code(
        facilities.updatePlannedCamera(
          {
            idempotencyKey: idem(),
            venueId,
            cameraId: northId,
            version: 2,
            ...NORTH,
            name: "Pitch 1 South",
          },
          owner(),
        ),
      ),
    ).toBe("already_exists");
  });

  it("a space removed by a later plan leaves the camera listed without coverage", async () => {
    const m = structuredClone(downtown);
    m.spaces = m.spaces.filter((s) => s.id !== "pool");
    await publishPlan(w, m);
    const p = await plan();
    const pool = p.cameras.find((c) => c.name === "Pool corner");
    expect(pool).toMatchObject({ spaceId: "pool", spaceName: null, coverage: null });
    expect(p.spaces.some((s) => s.id === "pool")).toBe(false);
    // it can be moved onto a space the plan has, or removed
    await publishPlan(w, downtown);
  });

  it("removes a camera with its version; a stale or unknown one is refused; audited without the note", async () => {
    const p = await plan();
    const south = p.cameras.find((c) => c.name === "Pitch 1 south");
    if (!south) throw new Error("the south camera is planned");
    expect(
      await code(
        facilities.removePlannedCamera(
          { idempotencyKey: idem(), venueId, cameraId: south.id, version: south.version + 1 },
          owner(),
        ),
      ),
    ).toBe("aborted");
    expect(
      await code(
        facilities.removePlannedCamera(
          { idempotencyKey: idem(), venueId, cameraId: "not-an-id", version: 1 },
          owner(),
        ),
      ),
    ).toBe("not_found");
    const key = idem();
    const gone = await facilities.removePlannedCamera(
      { idempotencyKey: key, venueId, cameraId: south.id, version: south.version },
      owner(),
    );
    expect(gone).toEqual({ removed: true });
    const again = await facilities.removePlannedCamera(
      { idempotencyKey: key, venueId, cameraId: south.id, version: south.version },
      owner(),
    );
    expect(again).toEqual({ removed: true });
    expect(events("planned_camera.removed")).toHaveLength(1);
    expect((await plan()).cameras.some((c) => c.id === south.id)).toBe(false);
  });

  it("another academy sees and changes nothing", async () => {
    await setFlag(other.tenantId, true);
    const as = { authData: other.owner };
    expect(await code(plan(as))).toBe("not_found");
    expect(await code(add({ name: "Theirs" }, as))).toBe("not_found");
    expect(
      await code(
        facilities.updatePlannedCamera(
          { idempotencyKey: idem(), venueId, cameraId: northId, version: 2, ...NORTH, x: 1 },
          as,
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(
        facilities.removePlannedCamera(
          { idempotencyKey: idem(), venueId, cameraId: northId, version: 2 },
          as,
        ),
      ),
    ).toBe("not_found");
    // their own venue does not reach this academy's camera either
    expect(
      await code(
        facilities.removePlannedCamera(
          {
            idempotencyKey: idem(),
            venueId: other.resources.venue,
            cameraId: northId,
            version: 2,
          },
          as,
        ),
      ),
    ).toBe("not_found");
    expect(await cameraRows(other)).toBe(0);
    expect((await plan()).cameras.find((c) => c.id === northId)).toMatchObject({
      x: 44.44,
      version: 2,
    });
  });

  it("the flag off again hides the plan and refuses writes, keeping what was planned", async () => {
    const before = await cameraRows(w);
    await setFlag(w.tenantId, false);
    expect(await code(plan())).toBe("not_found");
    expect(await code(add({ name: "Later" }))).toBe("not_found");
    expect(await cameraRows(w)).toBe(before);
  });
});

describe("checkCamera", () => {
  const fields = {
    name: "  Pitch 1 north ",
    spaceId: "pitch-1",
    x: 34.004,
    y: 2.4,
    heightM: 6,
    tiltDeg: 28,
    headingDeg: 359.97,
    lensDeg: 110,
    feed: "phone",
    mountedOn: "  ",
  };

  it("needs the published plan", () => {
    expect(() => checkCamera(null, fields)).toThrow();
  });

  it("trims the texts, drops an empty note and rounds the placement", () => {
    expect(checkCamera(downtown, fields)).toEqual({
      name: "Pitch 1 north",
      spaceId: "pitch-1",
      placement: { at: [34, 2.4], heightM: 6, tiltDeg: 28, headingDeg: 0, lensDeg: 110 },
      feed: "phone",
      mountedOn: null,
    });
  });

  it("refuses what cameraProblem names", () => {
    expect(() => checkCamera(downtown, { ...fields, spaceId: "nowhere" })).toThrow();
    expect(() => checkCamera(downtown, { ...fields, x: -1 })).toThrow();
    expect(() => checkCamera(downtown, { ...fields, feed: "rtsp" })).toThrow();
  });
});

describe("figureChanges", () => {
  const f = {
    spaceId: "pitch-1",
    x: 1,
    y: 2,
    heightM: 6,
    tiltDeg: 28,
    headingDeg: 180,
    lensDeg: 110,
    feed: "recorder",
    mounted: true,
  };
  it("lists every figure on add and remove, only the changed ones on a change", () => {
    expect(figureChanges(null, f).map((c) => c.field)).toHaveLength(9);
    expect(figureChanges(f, null).every((c) => c.after === undefined)).toBe(true);
    expect(figureChanges(f, { ...f, x: 3, mounted: false })).toEqual([
      { field: "x", before: 1, after: 3, class: "internal" },
      { field: "mounted", before: true, after: false, class: "internal" },
    ]);
  });
});
