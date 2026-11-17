import { newPublicId } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { calendar_sync } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { authAs, grant, idem, testSlug } from "../../lib/testing";
import { auditRecorded } from "../../platform/audit/events";
import { handleCalendarCallback } from "./callback";
import { setCalendarFetchForTests } from "./config";
import { recordedProviders } from "./test-recordings";

/*
 * The order of the two writes the generator wraps (service.declaration.ts): `calendarSettings` and
 * `setCalendarSyncPrefs`. Written against the hand-written endpoints before they were generated,
 * and meant to stay green without an edit afterwards:
 *
 *   write  (no permission: the rule is "the caller's own connection") -> the input check
 *          (prepare) -> the key check and the replay lookup -> the transaction -> the audit line
 *
 * Only what the generated wrapper decides is pinned here: a malformed request is refused before
 * the missing key is, a replay runs nothing twice, and the audit line is recorded once with the
 * request's key. The behaviour of each endpoint is covered in calendar-sync.test.ts, state.test.ts
 * and isolation.test.ts.
 */

const failure = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    const err = e as { code?: string; message?: string };
    return `${err.code ?? String(e)}: ${err.message ?? ""}`;
  }
};

// The header is optional on the wire; the typed client wants it, so a missing key is cast.
const noKey = undefined as unknown as string;
const MISSING_KEY = "invalid_argument: Idempotency-Key header is required";

let A: AuthData;
let linkId: string;
const audits = vi.spyOn(auditRecorded, "publish");

beforeAll(async () => {
  setCalendarFetchForTests(recordedProviders().fetch);
  A = authAs({
    tenantID: newPublicId("tenant"),
    grants: [grant("coach", `${testSlug("cord")}.t`)],
  });
  const r = await calendar_sync.connectCalendar(
    { idempotencyKey: idem(), provider: "google" },
    { authData: A },
  );
  await handleCalendarCallback("google", { code: "c", state: r.state }, async () => {});
  linkId = (await calendar_sync.myCalendars({ authData: A })).connections[0]!.id;
  audits.mockClear();
});
afterAll(() => {
  audits.mockRestore();
  setCalendarFetchForTests(null);
});

/** The `calendar_connection.updated` lines this tenant published, oldest first. */
const updated = () =>
  audits.mock.calls
    .map(([m]) => m)
    .filter((m) => m.tenantId === A.tenantID && m.action === "calendar_connection.updated");

describe("order of calendarSettings (generated write, no audit line)", () => {
  it("C1: an unknown provider is refused before the missing key is", async () => {
    expect(
      await failure(
        calendar_sync.calendarSettings(
          { idempotencyKey: noKey, provider: "icloud" },
          { authData: A },
        ),
      ),
    ).toBe("invalid_argument: provider is google or microsoft");
  });

  it("C2: a known provider without a key is refused as a missing key", async () => {
    expect(
      await failure(
        calendar_sync.calendarSettings(
          { idempotencyKey: noKey, provider: "google" },
          { authData: A },
        ),
      ),
    ).toBe(MISSING_KEY);
  });

  it("C3: a replay answers the stored result and records no audit line", async () => {
    const key = idem();
    const first = await calendar_sync.calendarSettings(
      { idempotencyKey: key, provider: "google", pushEnabled: false },
      { authData: A },
    );
    const again = await calendar_sync.calendarSettings(
      { idempotencyKey: key, provider: "google", pushEnabled: true },
      { authData: A },
    );
    expect(first.pushEnabled).toBe(false);
    expect(again).toEqual(first);
    expect(updated()).toHaveLength(0);
  });

  it("C4: an unknown connection is not_found, not stored under the key", async () => {
    const key = idem();
    expect(
      await failure(
        calendar_sync.calendarSettings(
          { idempotencyKey: key, provider: "microsoft" },
          { authData: A },
        ),
      ),
    ).toBe("not_found: calendar not connected");
    expect(
      await failure(
        calendar_sync.calendarSettings(
          { idempotencyKey: key, provider: "microsoft" },
          { authData: A },
        ),
      ),
    ).toBe("not_found: calendar not connected");
  });
});

describe("order of setCalendarSyncPrefs (generated write)", () => {
  it("C5: a switch without a link is refused before the missing key is", async () => {
    expect(
      await failure(
        calendar_sync.setCalendarSyncPrefs(
          { idempotencyKey: noKey, pushSessions: false },
          { authData: A },
        ),
      ),
    ).toBe("invalid_argument: pushSessions / readFreeBusy need a linkId");
  });

  it("C6: a valid request without a key is refused as a missing key, nothing recorded", async () => {
    audits.mockClear();
    expect(
      await failure(
        calendar_sync.setCalendarSyncPrefs(
          { idempotencyKey: noKey, overlayEnabled: false },
          { authData: A },
        ),
      ),
    ).toBe(MISSING_KEY);
    expect(updated()).toHaveLength(0);
  });

  it("C7: a replay records one audit line, with the request's key, and answers the same", async () => {
    audits.mockClear();
    const key = idem();
    const first = await calendar_sync.setCalendarSyncPrefs(
      { idempotencyKey: key, linkId, pushSessions: false },
      { authData: A },
    );
    const again = await calendar_sync.setCalendarSyncPrefs(
      { idempotencyKey: key, linkId, pushSessions: false },
      { authData: A },
    );
    expect(again).toEqual(first);
    const lines = updated();
    expect(lines).toHaveLength(1);
    expect(lines[0]!.idempotencyKey).toBe(key);
    expect(lines[0]!.target).toMatchObject({ id: linkId, label: "switches" });
  });

  it("C8: another user's link is not_found and records no audit line", async () => {
    audits.mockClear();
    expect(
      await failure(
        calendar_sync.setCalendarSyncPrefs(
          { idempotencyKey: idem(), linkId: newPublicId("calendarLink"), pushSessions: true },
          { authData: A },
        ),
      ),
    ).toBe("not_found: calendar link not found");
    expect(updated()).toHaveLength(0);
  });
});
