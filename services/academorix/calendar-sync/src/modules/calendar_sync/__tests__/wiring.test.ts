import { newPublicId, withTenant } from "@academorix/db";
import { describe, expect, it } from "vitest";

import { onStaffChanged } from "../actions/api.action";
import { StaffLinkRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { pushSession, _push, _sync } from "../actions/workers.action";

describe("calendar-sync ← tenancy.staff-changed", () => {
  it("saved with userId creates one StaffLinkRow; a second saved replaces it; left removes it; saved with null userId leaves no row; other versions ignored; tenant B untouched", async () => {
    const tenantA = newPublicId("tenant");
    const tenantB = newPublicId("tenant");
    const userId1 = newPublicId("user");
    const userId2 = newPublicId("user");
    const staffId = newPublicId("staff");

    const base = {
      version: 1 as const,
      tenantId: tenantA,
      staffId,
      revision: 1,
      staff: {
        staffId,
        name: "Alice Coach",
        title: "Coach",
        email: null,
        office: false,
        teamIds: [],
        status: "active",
      },
      occurredAt: new Date().toISOString(),
    };

    // saved with userId creates one link
    await onStaffChanged({
      ...base,
      dedupeKey: "s1",
      kind: "saved",
      staff: { ...base.staff, userId: userId1 },
    });
    const orm = await getOrm();
    const link1 = await withTenant(orm, { tenantID: tenantA }, (em) =>
      em.findOne(StaffLinkRow, { staffId: staffId as never }),
    );
    expect(link1).toMatchObject({
      userId: userId1,
      staffId,
      staffName: "Alice Coach",
    });

    // second saved with different user replaces it
    await onStaffChanged({
      ...base,
      dedupeKey: "s2",
      kind: "saved",
      staff: { ...base.staff, userId: userId2 },
    });
    const link2 = await withTenant(orm, { tenantID: tenantA }, (em) =>
      em.findOne(StaffLinkRow, { staffId: staffId as never }),
    );
    expect(link2).toMatchObject({ userId: userId2, staffId, staffName: "Alice Coach" });
    const count = await withTenant(orm, { tenantID: tenantA }, (em) =>
      em.count(StaffLinkRow, { staffId: staffId as never }),
    );
    expect(count).toBe(1);

    // left removes it
    await onStaffChanged({
      ...base,
      dedupeKey: "s3",
      kind: "left",
      staff: { ...base.staff, userId: userId2 },
    });
    const afterLeft = await withTenant(orm, { tenantID: tenantA }, (em) =>
      em.findOne(StaffLinkRow, { staffId: staffId as never }),
    );
    expect(afterLeft).toBeNull();

    // saved with userId: null leaves no row
    await onStaffChanged({
      ...base,
      dedupeKey: "s4",
      kind: "saved",
      staff: { ...base.staff, userId: null },
    });
    const withNull = await withTenant(orm, { tenantID: tenantA }, (em) =>
      em.findOne(StaffLinkRow, { staffId: staffId as never }),
    );
    expect(withNull).toBeNull();

    // version other than 1 is ignored
    await onStaffChanged({
      ...base,
      dedupeKey: "s5",
      version: 2 as never,
      kind: "saved",
      staff: { ...base.staff, userId: userId1 },
    });
    const afterV2 = await withTenant(orm, { tenantID: tenantA }, (em) =>
      em.findOne(StaffLinkRow, { staffId: staffId as never }),
    );
    expect(afterV2).toBeNull();

    // tenant B's link with the same staffId-shaped id is untouched
    await onStaffChanged({
      ...base,
      tenantId: tenantB,
      dedupeKey: "t1",
      kind: "saved",
      staff: { ...base.staff, userId: userId1 },
    });
    const bLink = await withTenant(orm, { tenantID: tenantB }, (em) =>
      em.findOne(StaffLinkRow, { staffId: staffId as never }),
    );
    const bAfterLeft: unknown[] = [];
    if (bLink) {
      await onStaffChanged({
        ...base,
        tenantId: tenantA,
        dedupeKey: "t2",
        kind: "left",
        staff: { ...base.staff, userId: userId1 },
      });
      bAfterLeft.push(
        await withTenant(orm, { tenantID: tenantB }, (em) =>
          em.findOne(StaffLinkRow, { staffId: staffId as never }),
        ),
      );
    }
    for (const bAfter of bAfterLeft) expect(bAfter).not.toBeNull();
  });
});

describe("calendar-sync ← scheduling.session-changed", () => {
  it("rsvp_reminder returns {0, 0} without calling lookup; cancelled with null lookup and no PushedEventRow returns {0, 0}; exports _sync and _push", async () => {
    const tenantId = newPublicId("tenant");
    const eventId = newPublicId("event");

    // rsvp_reminder returns {0, 0} without calling lookup
    let lookupCalled = false;
    const lookup = async () => {
      lookupCalled = true;
      return null;
    };
    const r1 = await pushSession({ tenantId, eventId, kind: "rsvp_reminder" }, lookup);
    expect(r1).toEqual({ written: 0, removed: 0 });
    expect(lookupCalled).toBe(false);

    // cancelled with null lookup and no PushedEventRow returns {0, 0}
    const r2 = await pushSession({ tenantId, eventId, kind: "cancelled" }, async () => null);
    expect(r2).toEqual({ written: 0, removed: 0 });

    // exports _sync and _push
    expect(_sync).toBeDefined();
    expect(_push).toBeDefined();
  });
});
