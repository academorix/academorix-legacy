import { withTenant } from "@academorix/db";
import { downtown, parseVenueModel, type VenueModel } from "@academorix/venue";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { config, facilities } from "~encore/clients";

import type { AuthData } from "../../../../platform/service-kit/auth-data";
import { authAs, idem } from "../../../../platform/service-kit/testing";
import { auditRecorded } from "../../../../platform/audit/src/infra/topics";
import {
  opsWorld,
  type OpsWorld,
} from "../../../../academorix/scheduling/src/__tests__/test-world";
import { VenueTourRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";
import { checkTourChoice } from "../modules/venues/functions/venue-tour";

/*
 * The virtual tour on the academy's website (LV9, ACA-1496), behind `facilities.venueTour`. Off (the default,
 * everywhere): the manager's endpoints answer not_found for every role and store nothing, and the website read
 * returns no tour. On: only `facilities.manage` chooses, a stale version never wins, a tour needs a published plan
 * and a chosen space, and the website read returns only published tours, built from the published plan with the
 * chosen spaces only: no schedule link, no gate note, no fixture name, no map pin unless chosen, no person. Another
 * academy sees and changes nothing.
 */

/** The free text written for staff on gates and fixtures: it must never reach a tour. */
const STAFF_TEXT = [
  ...downtown.gates.flatMap((g) => (g.note ? [g.note] : [])),
  ...downtown.fixtures.flatMap((f) => (f.name ? [f.name] : [])),
];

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
      key: "facilities.venueTour",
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

function linkedSample(w: OpsWorld): VenueModel {
  const m = structuredClone(downtown);
  const link: Record<string, string> = {
    "pitch-1": w.resources.pitch1,
    "pitch-2": w.resources.pitch2,
    pool: w.resources.pool,
  };
  m.spaces = m.spaces.map((s) => {
    const resourceId = link[s.id];
    return resourceId ? { ...s, resourceId } : s;
  });
  return m;
}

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

const tourRows = async (w: OpsWorld) =>
  withTenant(await getOrm(), w.owner, (em) => em.count(VenueTourRow, {}));

describe("venue tour", () => {
  let w: OpsWorld;
  let other: OpsWorld;
  let venueId: string;

  beforeAll(async () => {
    w = await opsWorld("toura");
    other = await opsWorld("tourb");
    venueId = w.resources.venue;
  });

  const owner = () => ({ authData: w.owner });
  const put = (
    version: number,
    over: Partial<{ published: boolean; spaceIds: string[]; showLocation: boolean }> = {},
    key = idem(),
    as = owner(),
  ) =>
    facilities.setVenueTour(
      {
        idempotencyKey: key,
        venueId,
        version,
        published: true,
        spaceIds: ["pitch-1", "pool"],
        showLocation: false,
        ...over,
      },
      as,
    );
  const site = (tenantId = w.tenantId, venue?: string) =>
    facilities.siteVenueTours({ tenantId, ...(venue ? { venueId: venue } : {}) });

  it("flag off (the default): not_found for every role, nothing stored, no tour on the website", async () => {
    await publishPlan(w, linkedSample(w));
    for (const authData of [w.owner, w.frontDesk, w.coach, w.guardian]) {
      const as = { authData };
      expect(await code(facilities.venueTour({ venueId }, as))).toBe("not_found");
      expect(await code(put(0, {}, idem(), as))).toBe("not_found");
    }
    expect(await tourRows(w)).toBe(0);
    expect((await site()).tours).toEqual([]);
    expect(events("venue.tour_updated")).toHaveLength(0);
  });

  it("on: a manager reads the spaces of the published plan to choose from", async () => {
    await setFlag(w.tenantId, true);
    const t = await facilities.venueTour({ venueId }, owner());
    expect(t).toMatchObject({
      venueId,
      published: false,
      spaceIds: [],
      version: 0,
      venuePublished: true,
      missing: [],
      preview: null,
      canManage: true,
    });
    expect(t.spaces.map((s) => s.id)).toEqual(downtown.spaces.map((s) => s.id));
    // places only: a space is its model id, name and kind, never a schedule id
    expect(JSON.stringify(t.spaces)).not.toContain("res_");
  });

  it("unpublished: the website shows nothing, even with spaces chosen", async () => {
    const t = await put(0, { published: false });
    expect(t).toMatchObject({ published: false, version: 1, preview: null });
    expect((await site()).tours).toEqual([]);
  });

  it("published: the website gets the chosen spaces only, with no schedule link, note, name, pin or person", async () => {
    const before = await facilities.venueTour({ venueId }, owner());
    const t = await put(before.version, { spaceIds: ["pitch-1", "pool"] });
    expect(t).toMatchObject({ published: true, spaceIds: ["pitch-1", "pool"], version: 2 });
    const { tours } = await site();
    expect(tours).toHaveLength(1);
    const tour = tours[0];
    expect(tour?.venueId).toBe(venueId);
    const parsed = parseVenueModel(tour?.model);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.model.spaces.map((s) => s.id)).toEqual(["pitch-1", "pool"]);
    expect(parsed.model.spaces.every((s) => s.resourceId === null)).toBe(true);
    expect(parsed.model.plot.pin).toBeNull();
    const text = JSON.stringify(tour?.model);
    expect(text).not.toContain("res_");
    expect(STAFF_TEXT.length).toBeGreaterThan(0);
    for (const word of STAFF_TEXT) expect(text).not.toContain(word);
    for (const s of downtown.spaces.filter((x) => !["pitch-1", "pool"].includes(x.id)))
      expect(parsed.model.spaces.some((x) => x.id === s.id)).toBe(false);
    // no person: no member's id and no name of the world's people
    for (const person of [w.owner, w.coach, w.guardian, w.frontDesk, w.headCoach])
      expect(JSON.stringify(tours)).not.toContain(person.userID);
    expect(JSON.stringify(tours)).not.toContain("Olivia Owner");
    // the manager's preview is the same tour
    expect(t.preview).toEqual(tour?.model);
  });

  it("the map pin shows only when the academy chooses it", async () => {
    const cur = await facilities.venueTour({ venueId }, owner());
    await put(cur.version, { showLocation: true });
    const parsed = parseVenueModel((await site()).tours[0]?.model);
    expect(parsed.ok && parsed.model.plot.pin).toEqual(downtown.plot.pin);
    const next = await facilities.venueTour({ venueId }, owner());
    await put(next.version, { showLocation: false });
    const hidden = parseVenueModel((await site()).tours[0]?.model);
    expect(hidden.ok && hidden.model.plot.pin).toBeNull();
  });

  it("each write is audited with switches and counts only, and a replay writes once", async () => {
    const cur = await facilities.venueTour({ venueId }, owner());
    const key = idem();
    const a = await put(cur.version, { spaceIds: ["dojo"] }, key);
    const b = await put(cur.version, { spaceIds: ["dojo"] }, key);
    expect(b).toEqual(a);
    expect((await facilities.venueTour({ venueId }, owner())).version).toBe(cur.version + 1);
    const audited = events("venue.tour_updated");
    expect(audited).toHaveLength(1);
    expect(audited[0]).toMatchObject({
      actor: { userId: w.owner.userID },
      target: { type: "venue", id: venueId },
    });
    expect(audited[0]?.changes.map((c) => c.field)).toEqual([
      "published",
      "spaces",
      "showLocation",
    ]);
    expect(JSON.stringify(audited[0]?.changes)).not.toContain("Dojo");
  });

  it("a stale version is refused and changes nothing", async () => {
    const cur = await facilities.venueTour({ venueId }, owner());
    expect(await code(put(cur.version - 1, { spaceIds: ["pool"] }))).toBe("aborted");
    expect((await facilities.venueTour({ venueId }, owner())).spaceIds).toEqual(cur.spaceIds);
  });

  it("refuses a space not in the published plan, a space chosen twice and publishing with none", async () => {
    const cur = await facilities.venueTour({ venueId }, owner());
    expect(await code(put(cur.version, { spaceIds: ["nowhere"] }))).toBe("invalid_argument");
    expect(await code(put(cur.version, { spaceIds: ["pool", "pool"] }))).toBe("invalid_argument");
    expect(await code(put(cur.version, { spaceIds: [] }))).toBe("invalid_argument");
    expect(await code(put(cur.version, { spaceIds: ["bad id!"] }))).toBe("invalid_argument");
    expect((await facilities.venueTour({ venueId }, owner())).version).toBe(cur.version);
  });

  it("only facilities.manage chooses: coaches, the front desk and families are refused", async () => {
    const cur = await facilities.venueTour({ venueId }, owner());
    for (const authData of [w.coach, w.headCoach, w.frontDesk, w.guardian]) {
      const as = { authData };
      expect(["not_found", "permission_denied"]).toContain(
        await code(facilities.venueTour({ venueId }, as)),
      );
      expect(["not_found", "permission_denied"]).toContain(
        await code(put(cur.version, { spaceIds: ["pool"] }, idem(), as)),
      );
    }
    expect((await facilities.venueTour({ venueId }, owner())).version).toBe(cur.version);
  });

  it("a space removed by a later plan drops out of the tour and is listed as missing", async () => {
    const cur = await facilities.venueTour({ venueId }, owner());
    await put(cur.version, { spaceIds: ["dojo", "pool"] });
    const m = linkedSample(w);
    m.spaces = m.spaces.filter((s) => s.id !== "dojo");
    await publishPlan(w, m);
    const t = await facilities.venueTour({ venueId }, owner());
    expect(t.missing).toEqual(["dojo"]);
    const parsed = parseVenueModel((await site()).tours[0]?.model);
    expect(parsed.ok && parsed.model.spaces.map((s) => s.id)).toEqual(["pool"]);
  });

  it("another academy sees and changes nothing", async () => {
    await setFlag(other.tenantId, true);
    const as = { authData: other.owner };
    expect(await code(facilities.venueTour({ venueId }, as))).toBe("not_found");
    expect(await code(put(0, { spaceIds: ["pool"] }, idem(), as))).toBe("not_found");
    // the website of the other academy never shows this academy's venue, even when asked for it by id
    expect((await site(other.tenantId)).tours).toEqual([]);
    expect((await site(other.tenantId, venueId)).tours).toEqual([]);
    expect(await tourRows(other)).toBe(0);
    // this academy's tour by id still answers
    expect((await site(w.tenantId, venueId)).tours.map((t) => t.venueId)).toEqual([venueId]);
  });

  it("a bad tenant or venue id answers no tour", async () => {
    expect((await site("not-a-tenant")).tours).toEqual([]);
    expect((await site(w.tenantId, "not-a-venue")).tours).toEqual([]);
  });

  it("taking the tour off the website, or the flag off, shows nothing again", async () => {
    const cur = await facilities.venueTour({ venueId }, owner());
    await put(cur.version, { published: false });
    expect((await site()).tours).toEqual([]);
    const again = await facilities.venueTour({ venueId }, owner());
    await put(again.version, { published: true, spaceIds: ["pool"] });
    expect((await site()).tours).toHaveLength(1);
    await setFlag(w.tenantId, false);
    expect((await site()).tours).toEqual([]);
    expect(await code(facilities.venueTour({ venueId }, owner()))).toBe("not_found");
  });
});

describe("checkTourChoice", () => {
  it("needs a published plan to publish, and a space", () => {
    expect(() => checkTourChoice(null, { published: true, spaceIds: [] })).toThrow();
    expect(checkTourChoice(null, { published: false, spaceIds: [] })).toEqual([]);
    expect(() => checkTourChoice(null, { published: false, spaceIds: ["pool"] })).toThrow();
    expect(() => checkTourChoice(downtown, { published: true, spaceIds: [] })).toThrow();
    expect(checkTourChoice(downtown, { published: false, spaceIds: [] })).toEqual([]);
    expect(checkTourChoice(downtown, { published: true, spaceIds: ["pool"] })).toEqual(["pool"]);
  });
});
