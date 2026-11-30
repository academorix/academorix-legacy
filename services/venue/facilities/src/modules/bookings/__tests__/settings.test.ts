import { fromPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { facilities } from "~encore/clients";

import { idem } from "#lib/testing";
import {
  opsWorld,
  type OpsWorld,
} from "../../../../../../academorix/scheduling/src/__tests__/test-world";
import { getOrm } from "../../../database/orm";
import { settingsFrom } from "../services/settings.service";
import { DEFAULT_CURRENCY } from "../functions/settings-definitions.function";

/*
 * Row 2.8: facility settings live in the Settings Service (`facilities.*` keys). A former
 * `facility_settings` row moves on first read and is then gone; saves land in settings.
 */

describe("settingsFrom", () => {
  it("falls back to the declared defaults", () => {
    expect(settingsFrom([])).toEqual({ publicBookingEnabled: false, currency: DEFAULT_CURRENCY });
  });

  it("reads the stored values and ignores malformed ones", () => {
    expect(
      settingsFrom([
        { key: "facilities.publicBooking.enabled", value: true },
        { key: "facilities.currency", value: "SAR" },
      ]),
    ).toEqual({ publicBookingEnabled: true, currency: "SAR" });
    expect(
      settingsFrom([
        { key: "facilities.publicBooking.enabled", value: "yes" },
        { key: "facilities.currency", value: "riyal" },
      ]),
    ).toEqual({ publicBookingEnabled: false, currency: DEFAULT_CURRENCY });
  });
});

describe("facility settings in the Settings Service", () => {
  let w: OpsWorld;
  beforeAll(async () => {
    w = await opsWorld("fac-settings");
  });

  const legacyRows = async () =>
    (
      await withTenant(await getOrm(), w.owner, (em) =>
        em.execute<{ n: number }[]>(`SELECT count(*)::int AS n FROM facility_settings`),
      )
    )[0]?.n ?? 0;

  it("moves a former facility_settings row on first read, then drops it", async () => {
    const orm = await getOrm();
    await withTenant(orm, w.owner, (em) =>
      em.execute(
        `INSERT INTO facility_settings (tenant_id, public_booking_enabled, currency, version, updated_at)
         VALUES (?::uuid, true, 'SAR', 1, now())`,
        [fromPublicId("tenant", w.owner.tenantID!)],
      ),
    );
    const view = await facilities.facilities({}, { authData: w.owner });
    expect(view.settings).toEqual({ publicBookingEnabled: true, currency: "SAR" });
    expect(await legacyRows()).toBe(0);
    // A second read answers the moved values from settings alone.
    expect((await facilities.facilities({}, { authData: w.owner })).settings).toEqual({
      publicBookingEnabled: true,
      currency: "SAR",
    });
  });

  it("a save writes the settings keys, not the former table", async () => {
    const out = await facilities.setFacilitySettings(
      { idempotencyKey: idem(), publicBookingEnabled: false, currency: "BHD" },
      { authData: w.owner },
    );
    expect(out).toEqual({ publicBookingEnabled: false, currency: "BHD" });
    expect((await facilities.facilities({}, { authData: w.owner })).settings).toEqual(out);
    expect(await legacyRows()).toBe(0);
  });
});
