import { newPublicId } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { calendar_sync } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import { authAs, grant, idem, testSlug } from "../../../../../../lib/testing";
import { handleCalendarCallback } from "../actions/api";
import { setCalendarFetchForTests } from "../services/config";
import { CalendarConnectionRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { recordedProviders } from "../../../__tests__/test-recordings";

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

let A: AuthData;
let B: AuthData;
let sameUserOtherTenant: AuthData;

beforeAll(async () => {
  setCalendarFetchForTests(recordedProviders().fetch);
  const ta = newPublicId("tenant");
  A = authAs({ tenantID: ta, grants: [grant("coach", `${testSlug("cia")}.t`)] });
  B = authAs({ tenantID: newPublicId("tenant"), grants: [grant("coach", `${testSlug("cib")}.t`)] });
  sameUserOtherTenant = { ...A, tenantID: B.tenantID };
  const r = await calendar_sync.connectCalendar(
    { idempotencyKey: idem(), provider: "google" },
    { authData: A },
  );
  await handleCalendarCallback("google", { code: "c", state: r.state }, async () => {});
});
afterAll(() => setCalendarFetchForTests(null));

describe("calendar-sync isolation", () => {
  it("list: another tenant (even the same user) sees none of A's connections", async () => {
    expect((await calendar_sync.myCalendars({ authData: A })).connections).toHaveLength(1);
    expect((await calendar_sync.myCalendars({ authData: B })).connections).toHaveLength(0);
    expect(
      (await calendar_sync.myCalendars({ authData: sameUserOtherTenant })).connections,
    ).toHaveLength(0);
  });

  it("state + prefs: another tenant (even the same user) sees none of A's, and cannot switch it", async () => {
    const mine = (await calendar_sync.calendarSync({ authData: A })).links;
    expect(mine).toHaveLength(1);
    expect((await calendar_sync.calendarSync({ authData: B })).links).toHaveLength(0);
    expect(
      (await calendar_sync.calendarSync({ authData: sameUserOtherTenant })).links,
    ).toHaveLength(0);
    await calendar_sync.setCalendarSyncPrefs(
      { idempotencyKey: idem(), overlayEnabled: false },
      { authData: A },
    );
    expect(
      (await calendar_sync.calendarSync({ authData: sameUserOtherTenant })).overlayEnabled,
    ).toBe(true);
    expect(
      await code(
        calendar_sync.setCalendarSyncPrefs(
          { idempotencyKey: idem(), linkId: mine[0]!.id, pushSessions: false },
          { authData: sameUserOtherTenant },
        ),
      ),
    ).toBe("not_found");
  });

  it("update / delete: B on A's calendar is not_found", async () => {
    expect(
      await code(
        calendar_sync.calendarSettings(
          { idempotencyKey: idem(), provider: "google", pushEnabled: false },
          { authData: sameUserOtherTenant },
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(
        calendar_sync.disconnectCalendar(
          { idempotencyKey: idem(), provider: "google" },
          { authData: sameUserOtherTenant },
        ),
      ),
    ).toBe("not_found");
    expect(await code(calendar_sync.syncCalendarNow({ provider: "google" }, { authData: B }))).toBe(
      "not_found",
    );
  });

  it("RLS fail-closed: a query without withTenant sees zero rows", async () => {
    const conn = (await getOrm()).em.fork().getConnection();
    for (const t of [
      "calendar_connections",
      "busy_items",
      "pushed_events",
      "staff_links",
      "calendar_prefs",
    ])
      expect({
        table: t,
        n: (await conn.execute(`SELECT count(*)::int AS n FROM ${t}`))[0]?.n,
      }).toEqual({ table: t, n: 0 });
  });

  it("ORM guard: a tenant entity query outside withTenant is refused", async () => {
    const orm = await getOrm();
    await expect(orm.em.fork().find(CalendarConnectionRow, {})).rejects.toThrow(/filter 'tenant'/);
  });
});
