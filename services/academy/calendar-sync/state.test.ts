import { newPublicId } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { calendar_sync } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { authAs, grant, idem, testSlug } from "../../lib/testing";
import { handleCalendarCallback, onStaffChanged } from "./api";
import { setCalendarFetchForTests } from "./config";
import { recordedProviders } from "./test-recordings";

/*
 * The calendar state the settings screen reads (`calendarSync` / `setCalendarSyncPrefs`):
 * recorded provider payloads, no network, no secrets.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

let tenantId: string;
let coach: AuthData;
let coach2: AuthData;
let owner: AuthData;
let outsider: AuthData;

beforeAll(async () => {
  setCalendarFetchForTests(recordedProviders().fetch);
  tenantId = newPublicId("tenant");
  const root = testSlug("cst");
  coach = authAs({
    tenantID: tenantId,
    grants: [grant("coach", `${root}.u10`)],
    name: "Carl Coach",
  });
  coach2 = authAs({
    tenantID: tenantId,
    grants: [grant("coach", `${root}.u12`)],
    name: "Dana Coach",
  });
  owner = authAs({ tenantID: tenantId, grants: [grant("owner", root)], name: "Olive Owner" });
  outsider = authAs({
    tenantID: newPublicId("tenant"),
    grants: [grant("owner", testSlug("cso"))],
  });
  for (const [u, name] of [
    [coach, "Carl Coach"],
    [coach2, "Dana Coach"],
  ] as const)
    await onStaffChanged({
      version: 1,
      dedupeKey: `d-${u.userID}`,
      tenantId,
      kind: "saved",
      revision: 1,
      occurredAt: new Date().toISOString(),
      staff: {
        staffId: newPublicId("staff"),
        userId: u.userID,
        name,
        title: "coach",
        email: null,
        office: false,
        teamIds: [],
        status: "active",
      },
    });
  const r = await calendar_sync.connectCalendar(
    { idempotencyKey: idem(), provider: "google" },
    { authData: coach },
  );
  await handleCalendarCallback("google", { code: "c", state: r.state }, async () => {});
});
afterAll(() => setCalendarFetchForTests(null));

describe("calendarSync state", () => {
  it("a coach sees their own link, names themselves and can connect", async () => {
    const s = await calendar_sync.calendarSync({ authData: coach });
    expect(s.canConnect).toBe(true);
    expect(s.overlayEnabled).toBe(true);
    expect(s.providers.map((p) => p.provider)).toEqual(["google", "microsoft"]);
    expect(s.links).toHaveLength(1);
    expect(s.links[0]).toMatchObject({
      provider: "google",
      status: "connected",
      staffName: "Carl Coach",
      pushSessions: true,
      readFreeBusy: true,
      mine: true,
    });
  });

  it("another coach does not see it; a manager sees its status but cannot own it", async () => {
    expect((await calendar_sync.calendarSync({ authData: coach2 })).links).toHaveLength(0);
    const m = await calendar_sync.calendarSync({ authData: owner });
    expect(m.canConnect).toBe(false);
    expect(m.links).toHaveLength(1);
    expect(m.links[0]).toMatchObject({ staffName: "Carl Coach", mine: false });
    // Nothing secret rides along.
    expect(JSON.stringify(m)).not.toMatch(/token|blob|secret/i);
  });

  it("switches: own link only; the overlay is a per-user preference", async () => {
    const id = (await calendar_sync.calendarSync({ authData: coach })).links[0]!.id;
    const s = await calendar_sync.setCalendarSyncPrefs(
      { idempotencyKey: idem(), linkId: id, pushSessions: false, overlayEnabled: false },
      { authData: coach },
    );
    expect(s.links[0]).toMatchObject({ pushSessions: false, readFreeBusy: true });
    expect(s.overlayEnabled).toBe(false);
    expect((await calendar_sync.calendarSync({ authData: owner })).overlayEnabled).toBe(true);

    expect(
      await code(
        calendar_sync.setCalendarSyncPrefs(
          { idempotencyKey: idem(), linkId: id, pushSessions: true },
          { authData: coach2 },
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(
        calendar_sync.setCalendarSyncPrefs(
          { idempotencyKey: idem(), linkId: id, pushSessions: true },
          { authData: owner },
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(
        calendar_sync.setCalendarSyncPrefs(
          { idempotencyKey: idem(), pushSessions: true },
          { authData: coach },
        ),
      ),
    ).toBe("invalid_argument");
  });

  it("a retry with the same idempotency key answers the same state", async () => {
    const key = idem();
    const a = await calendar_sync.setCalendarSyncPrefs(
      { idempotencyKey: key, overlayEnabled: true },
      { authData: coach },
    );
    const b = await calendar_sync.setCalendarSyncPrefs(
      { idempotencyKey: key, overlayEnabled: true },
      { authData: coach },
    );
    expect(b).toEqual(a);
    // CXF-009: the same key with a different body is refused, never silently replayed.
    await expect(
      calendar_sync.setCalendarSyncPrefs({ idempotencyKey: key, overlayEnabled: false }, { authData: coach }),
    ).rejects.toMatchObject({ code: "failed_precondition" });
  });

  it("another tenant sees nothing of it", async () => {
    const s = await calendar_sync.calendarSync({ authData: outsider });
    expect(s.links).toHaveLength(0);
    expect(s.canConnect).toBe(false);
  });
});
