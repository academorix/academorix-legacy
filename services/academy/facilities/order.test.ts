import { newPublicId } from "@academorix/db";
import { ERROR_CODE_FIELD } from "@academorix/domain";
import { afterAll, beforeAll, describe, expect, it, vi, type MockInstance } from "vitest";
import { facilities } from "~encore/clients";

import { authAs, grant, idem } from "../../lib/testing";
import { auditRecorded } from "../../platform/audit/events";
import { opsWorld, type OpsWorld } from "../scheduling/test-world";

/*
 * The order of the endpoints the generator wraps (service.declaration.ts), pinned through what a
 * caller and the audit topic can see. Written against the hand-written endpoints before they were
 * generated, and meant to stay green without an edit afterwards:
 *
 *   write  permission -> input checks (prepare) -> key checks and replay lookup
 *          -> one transaction -> audit -> answer
 *   read   permission (or the family check) -> input checks (prepare) -> the transaction
 *   venue  the venue is looked up (not_found for a venue the caller cannot see) before the
 *          draft or manage right is asked for
 *
 * Only what the generated wrapper decides is pinned here: the order of the checks, that a replay
 * runs nothing, and that a refusal stores nothing. The behaviour of each endpoint is covered in
 * facilities.test.ts, venues.test.ts and venues-live.test.ts.
 */

interface Stable {
  code: string;
  message: string;
  /** The stable catalogue code carried in `details` ("missing_permission", ...), if any. */
  stable: string | undefined;
}

const failure = async (p: Promise<unknown>): Promise<Stable | "ok"> => {
  try {
    await p;
    return "ok";
  } catch (e) {
    const err = e as {
      code?: string;
      message?: string;
      details?: { fields?: { field: string; message: string }[] };
    };
    return {
      code: err.code ?? String(e),
      message: err.message ?? "",
      stable: err.details?.fields?.find((f) => f.field === ERROR_CODE_FIELD)?.message,
    };
  }
};

// The header is optional on the wire; the typed client wants it, so a missing key is cast.
// An empty key (the header present, its value empty): a missing header is refused by Encore
// while decoding the request, before any code of ours runs, so it cannot show our order.
const noKey = "";

const MISSING_KEY = "Idempotency-Key header is required";
const DENIED = {
  code: "permission_denied",
  message: "missing permission facilities.manage",
  stable: "missing_permission",
};

let w: OpsWorld;
beforeAll(async () => {
  w = await opsWorld("fac-order");
});

describe("order of setFacilitySettings (generated write)", () => {
  // The spy is made in a hook, once Encore's runtime has set its topics up; one made while the
  // file is collected wraps a publish that is not wired yet (a suite error, not a test failure).
  let audits: MockInstance<typeof auditRecorded.publish>;
  beforeAll(() => {
    audits = vi.spyOn(auditRecorded, "publish").mockResolvedValue("msg");
  });
  afterAll(() => audits.mockRestore());

  /** The `facility.updated` lines about the settings row this tenant published, oldest first. */
  const lines = () =>
    audits.mock.calls
      .map(([m]) => m)
      .filter(
        (m) =>
          m.tenantId === w.tenantId &&
          m.action === "facility.updated" &&
          m.target.id === "settings",
      );

  it("F1 permission is checked before the input check and before the key", async () => {
    // A coach with a bad currency and no key is told about the permission.
    expect(
      await failure(
        facilities.setFacilitySettings(
          { idempotencyKey: noKey, publicBookingEnabled: true, currency: "dirham" },
          { authData: w.coach },
        ),
      ),
    ).toEqual(DENIED);

    // The owner with a bad currency and no key is told about the currency.
    expect(
      await failure(
        facilities.setFacilitySettings(
          { idempotencyKey: noKey, publicBookingEnabled: true, currency: "dirham" },
          { authData: w.owner },
        ),
      ),
    ).toMatchObject({
      code: "invalid_argument",
      message: "currency must be a 3-letter code",
    });

    // The owner with a good currency and no key is told about the key.
    expect(
      await failure(
        facilities.setFacilitySettings(
          { idempotencyKey: noKey, publicBookingEnabled: true, currency: "AED" },
          { authData: w.owner },
        ),
      ),
    ).toEqual({
      code: "invalid_argument",
      message: MISSING_KEY,
      stable: "idempotency_key_required",
    });
    expect(lines()).toHaveLength(0);
  });

  it("F2 a replay returns the first answer and records one audit line", async () => {
    const key = idem();
    const first = await facilities.setFacilitySettings(
      { idempotencyKey: key, publicBookingEnabled: true, currency: "AED" },
      { authData: w.owner },
    );
    const again = await facilities.setFacilitySettings(
      { idempotencyKey: key, publicBookingEnabled: true, currency: "AED" },
      { authData: w.owner },
    );
    expect(again).toEqual(first);
    const mine = lines().filter((m) => m.idempotencyKey === key);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({
      action: "facility.updated",
      target: { type: "facility", id: "settings" },
    });
  });

  it("F3 permission is checked before a replay is served", async () => {
    const userID = newPublicId("user");
    const asOwner = authAs({
      tenantID: w.tenantId,
      userID,
      grants: [grant("owner", w.rootPath)],
      name: "member",
    });
    const asCoach = authAs({
      tenantID: w.tenantId,
      userID,
      grants: [grant("coach", w.rootPath)],
      name: "member",
    });
    const key = idem();
    const before = lines().length;
    await facilities.setFacilitySettings(
      { idempotencyKey: key, publicBookingEnabled: false },
      { authData: asOwner },
    );
    // The same caller, the same key, but the right is gone: the stored answer is not served.
    expect(
      await failure(
        facilities.setFacilitySettings(
          { idempotencyKey: key, publicBookingEnabled: false },
          { authData: asCoach },
        ),
      ),
    ).toEqual(DENIED);
    expect(lines().length).toBe(before + 1);
  });
});

describe("order of the console reads (generated)", () => {
  it("F4 the permission comes before the input check", async () => {
    const view = {
      code: "permission_denied",
      message: "missing permission facilities.view",
      stable: "missing_permission",
    };
    expect(await failure(facilities.facilityDay({ date: "soon" }, { authData: w.coach }))).toEqual(
      view,
    );
    expect(
      await failure(facilities.facilityDay({ date: "soon" }, { authData: w.owner })),
    ).toMatchObject({ code: "invalid_argument", message: "date is YYYY-MM-DD" });

    expect(
      await failure(
        facilities.facilityUtilisation(
          { from: "2026-12-10", to: "2026-12-01" },
          { authData: w.coach },
        ),
      ),
    ).toEqual(view);
    expect(
      await failure(
        facilities.facilityUtilisation(
          { from: "2026-12-10", to: "2026-12-01" },
          { authData: w.owner },
        ),
      ),
    ).toMatchObject({ code: "invalid_argument", message: "the range ends before it starts" });
    expect(
      await failure(
        facilities.facilityUtilisation(
          { from: "2026-01-01", to: "2026-12-31" },
          { authData: w.owner },
        ),
      ),
    ).toMatchObject({ code: "invalid_argument", message: "report on up to 3 months at a time" });
  });
});

describe("order of the app reads (generated)", () => {
  it("F5 the family check comes before the date check", async () => {
    const notFamily = {
      code: "permission_denied",
      message: "only academy families can book",
    };
    expect(
      await failure(
        facilities.facilityAvailability(
          { resourceId: w.resources.pitch1, date: "soon", minutes: 60 },
          { authData: w.coach },
        ),
      ),
    ).toMatchObject(notFamily);
    expect(await failure(facilities.bookableFacilities({ authData: w.coach }))).toMatchObject(
      notFamily,
    );
    expect(
      await failure(
        facilities.facilityAvailability(
          { resourceId: w.resources.pitch1, date: "soon", minutes: 60 },
          { authData: w.guardian },
        ),
      ),
    ).toMatchObject({ code: "invalid_argument", message: "date is YYYY-MM-DD" });
  });
});

describe("order of the venue reads (generated)", () => {
  it("F6 an unknown venue is not_found before any right is asked for", async () => {
    const gone = { code: "not_found", message: "venue not found" };
    // one call at a time: calls started together reject before they are awaited (unhandled)
    for (const call of [
      () => facilities.venueModel({ venueId: "res_nope", draft: true }, { authData: w.owner }),
      () => facilities.venueVersions({ venueId: "res_nope" }, { authData: w.owner }),
      () => facilities.venueLive({ venueId: "res_nope" }, { authData: w.owner }),
    ])
      expect(await failure(call())).toMatchObject(gone);
  });

  it("F7 the draft and the versions need facilities.manage, the published model does not", async () => {
    const venueId = w.resources.venue;
    expect(await failure(facilities.venueModel({ venueId }, { authData: w.frontDesk }))).toBe("ok");
    expect(
      await failure(facilities.venueModel({ venueId, draft: true }, { authData: w.frontDesk })),
    ).toEqual(DENIED);
    expect(await failure(facilities.venueVersions({ venueId }, { authData: w.frontDesk }))).toEqual(
      DENIED,
    );
  });

  it("F8 the moment of the live read is checked before the venue is looked up", async () => {
    expect(
      await failure(
        facilities.venueLive(
          { venueId: "res_nope", at: "when the match ends" },
          { authData: w.owner },
        ),
      ),
    ).toMatchObject({ code: "invalid_argument", message: "at is an ISO 8601 time" });
  });
});
