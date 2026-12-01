import type { SiteDocumentV2 } from "@academorix/domain";
import { downtown, parseVenueModel, type VenueModel } from "@academorix/venue";
import { beforeAll, describe, expect, it } from "vitest";
import { config, facilities, marketing, tenancy } from "~encore/clients";

import { opsWorld, type OpsWorld } from "../../../../../scheduling/src/__tests__/test-world";
import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { authAs, idem } from "../../../../../../platform/service-kit/testing";
import { declareStaff, publishSiteV2 } from "../../../__tests__/test-fixtures";

/*
 * The website's data for the virtual tour block (LV9, ACA-1496): `GET /sites/tours?host=` answers the academy's
 * published tours, places only. An unknown host is not_found; with the flag off or no published tour the list is
 * empty; a tour carries only the chosen spaces (no schedule link, gate note, fixture name, pin or person); another
 * academy's host never shows this academy's venue.
 */

/** The free text written for staff on gates and fixtures: it must never reach a tour. */
const STAFF_TEXT = [
  ...downtown.gates.flatMap((g) => (g.note ? [g.note] : [])),
  ...downtown.fixtures.flatMap((f) => (f.name ? [f.name] : [])),
];

const code = async (p: Promise<unknown>): Promise<string> =>
  p.then(
    () => "ok",
    (e: unknown) =>
      typeof e === "object" && e !== null && "code" in e ? String(e.code) : String(e),
  );

const as = (a: AuthData) => ({ authData: a });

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

interface World extends OpsWorld {
  host: string;
}

async function world(tag: string): Promise<World> {
  const w = await opsWorld(tag);
  await declareStaff(w.tenantId);
  const { academy } = await tenancy.academyProfile({ tenantId: w.tenantId });
  const host = `${academy?.slug ?? tag}.sites.academorix.test`;
  const d: SiteDocumentV2 = {
    schema: 2,
    defaultLocale: "en",
    locales: ["en"],
    design: { preset: "bold", mode: "system" },
    announcement: null,
    header: { links: [], button: null },
    footer: { links: [] },
    pages: [
      {
        id: "home",
        path: "/",
        title: { en: "Home" },
        sections: [{ id: "hero", kind: "hero", title: { en: "Welcome" } }],
      },
    ],
    seo: {},
  };
  const v = await marketing.siteEditorV2(as(w.owner));
  const saved = await marketing.saveSiteV2(
    { idempotencyKey: idem(), version: v.version, draft: d },
    as(w.owner),
  );
  await publishSiteV2({ idempotencyKey: idem(), version: saved.version }, as(w.owner));
  return { ...w, host };
}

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

async function publishPlan(w: OpsWorld): Promise<void> {
  const venueId = w.resources.venue;
  const cur = await facilities.venueModel({ venueId, draft: true }, as(w.owner));
  const saved = await facilities.saveVenueDraft(
    { idempotencyKey: idem(), venueId, draftVersion: cur.draftVersion, model: linkedSample(w) },
    as(w.owner),
  );
  await facilities.publishVenue(
    { idempotencyKey: idem(), venueId, draftVersion: saved.draftVersion },
    as(w.owner),
  );
}

describe("site tours", () => {
  let A: World;
  let B: World;

  beforeAll(async () => {
    A = await world("tsa");
    B = await world("tsb");
    await publishPlan(A);
  });

  it("an unknown host is not_found", async () => {
    expect(await code(marketing.publicSiteTours({ host: "nobody.sites.academorix.test" }))).toBe(
      "not_found",
    );
    expect(await code(marketing.publicSiteTours({ host: "" }))).toBe("not_found");
  });

  it("flag off (the default): no tour, even once one was chosen while it was on", async () => {
    expect((await marketing.publicSiteTours({ host: A.host })).tours).toEqual([]);
    await setFlag(A.tenantId, true);
    await facilities.setVenueTour(
      {
        idempotencyKey: idem(),
        venueId: A.resources.venue,
        version: 0,
        published: true,
        spaceIds: ["pitch-1", "pool"],
        showLocation: false,
      },
      as(A.owner),
    );
    await setFlag(A.tenantId, false);
    expect((await marketing.publicSiteTours({ host: A.host })).tours).toEqual([]);
  });

  it("on and published: the chosen spaces only, places only", async () => {
    await setFlag(A.tenantId, true);
    const { tours } = await marketing.publicSiteTours({ host: A.host });
    expect(tours.map((t) => t.venueId)).toEqual([A.resources.venue]);
    const parsed = parseVenueModel(tours[0]?.model);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.model.spaces.map((s) => s.id)).toEqual(["pitch-1", "pool"]);
    expect(parsed.model.plot.pin).toBeNull();
    const text = JSON.stringify(tours);
    expect(text).not.toContain(A.resources.pitch1);
    expect(text).not.toContain(A.resources.pool);
    expect(STAFF_TEXT.length).toBeGreaterThan(0);
    for (const word of STAFF_TEXT) expect(text).not.toContain(word);
    for (const person of [A.owner, A.coach, A.guardian, A.frontDesk])
      expect(text).not.toContain(person.userID);
    expect(text).not.toContain("Olivia Owner");
  });

  it("venue narrows to one venue; an unknown or malformed venue answers no tour", async () => {
    const one = await marketing.publicSiteTours({ host: A.host, venue: A.resources.venue });
    expect(one.tours).toHaveLength(1);
    expect(
      (await marketing.publicSiteTours({ host: A.host, venue: B.resources.venue })).tours,
    ).toEqual([]);
    expect((await marketing.publicSiteTours({ host: A.host, venue: "drop table" })).tours).toEqual(
      [],
    );
  });

  it("unpublished: no tour", async () => {
    const cur = await facilities.venueTour({ venueId: A.resources.venue }, as(A.owner));
    await facilities.setVenueTour(
      {
        idempotencyKey: idem(),
        venueId: A.resources.venue,
        version: cur.version,
        published: false,
        spaceIds: cur.spaceIds,
        showLocation: false,
      },
      as(A.owner),
    );
    expect((await marketing.publicSiteTours({ host: A.host })).tours).toEqual([]);
  });

  it("another academy's host never shows this academy's venue", async () => {
    await setFlag(B.tenantId, true);
    expect((await marketing.publicSiteTours({ host: B.host })).tours).toEqual([]);
    expect(
      (await marketing.publicSiteTours({ host: B.host, venue: A.resources.venue })).tours,
    ).toEqual([]);
  });
});
