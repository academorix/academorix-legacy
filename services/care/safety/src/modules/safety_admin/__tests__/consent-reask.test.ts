import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { PHOTO_CONSENT_TEXT_VERSION, PHOTO_REASK_SETTING } from "@academorix/domain";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { safety, settings } from "~encore/clients";

import { idem } from "#lib/testing";
import type { SettingsChangedV1 } from "../../../../../../platform/settings/src/infra/topics";
import { dropConsentPolicy, photoPolicyFrom } from "../services/consent-policy.service";
import { onPhotoReaskChanged } from "../../safety/listeners/consent-reannounce";
import { ConsentRow } from "../../../database/entities/entities";
import * as events from "../../../infra/topics";
import { getOrm } from "../../../database/orm";
import { careWorld, type CareWorld } from "../../../__tests__/test-world";

/*
 * ACA-1883 (CTO decision on x-20): a photo yes given before the photo wording had a version is
 * asked again while `consent.photo.reaskUnversioned` is on (default), still counts for 30 days from
 * when the re-ask began, then counts as no; the new answer is stamped with the version.
 */

const DAY = 86_400_000;

describe("photoPolicyFrom", () => {
  it("is on by default and runs from the recorded window", () => {
    expect(photoPolicyFrom(undefined, "2026-12-01T00:00:00.000Z")).toEqual({
      reask: true,
      openedAt: "2026-12-01T00:00:00.000Z",
    });
    expect(photoPolicyFrom({ value: "yes" }, null)).toEqual({ reask: true, openedAt: null });
  });

  it("off is off, whatever the window", () => {
    expect(photoPolicyFrom({ value: false }, "2026-12-01T00:00:00.000Z")).toEqual({
      reask: false,
      openedAt: null,
    });
  });

  it("an academy's own save of on, later than the window, starts it again", () => {
    const saved = { value: true, rowVersion: 2, updatedAt: "2027-01-10T00:00:00.000Z" };
    expect(photoPolicyFrom(saved, "2026-12-01T00:00:00.000Z").openedAt).toBe(
      "2027-01-10T00:00:00.000Z",
    );
    expect(photoPolicyFrom({ ...saved, rowVersion: 0 }, "2026-12-01T00:00:00.000Z").openedAt).toBe(
      "2026-12-01T00:00:00.000Z",
    );
  });
});

describe("photo consent with no wording version (ACA-1883)", () => {
  let w: CareWorld;
  beforeAll(async () => {
    w = await careWorld("sfreask");
  });

  const g = () => ({ authData: w.guardian });

  /** A child whose guardian said yes to photos before the wording had a version. */
  const childWithOldYes = async (first: string) => {
    const id = newPublicId("athlete");
    await safety.syncAthlete(
      {
        athleteId: id,
        scopePath: w.u10.path,
        firstName: first,
        lastName: "Reask",
        dateOfBirth: `${new Date().getUTCFullYear() - 10}-03-01`,
        athleteUserId: null,
        guardians: [{ userId: w.guardian.userID, name: "Sara Parent", isPrimary: true }],
        teams: [],
      },
      { authData: w.owner },
    );
    await withTenant(await getOrm(), w.owner, async (em) => {
      em.create(ConsentRow, {
        id: newPublicId("consentEntry") as never,
        tenantId: w.tenantId as never,
        athleteId: id as never,
        kind: "photo",
        granted: true,
        byUser: w.guardian.userID as never,
        byName: "Sara Parent",
        at: new Date(Date.now() - 400 * DAY),
        note: null,
        textVersion: null,
      });
      await em.flush();
    });
    return id;
  };

  const allowed = async (ids: string[]) =>
    (await safety.photoConsents({ athleteIds: ids }, { authData: w.coach })).allowed;

  /** Move the academy's re-ask window back, as if it began `days` ago. */
  const windowOpenedDaysAgo = async (days: number) => {
    await (
      await getOrm()
    ).em
      .fork()
      .getConnection()
      .execute(
        "UPDATE known_tenants SET photo_reask_opened_at = now() - make_interval(days => ?) WHERE tenant_id = ?::uuid",
        [days, fromPublicId("tenant", w.tenantId)],
      );
    dropConsentPolicy(w.tenantId);
  };

  const setReask = async (value: boolean) => {
    await settings.importLegacyOverrides({
      actor: "system:test",
      rows: [{ layer: "tenant" as const, tenantId: w.tenantId, key: PHOTO_REASK_SETTING, value }],
    });
    dropConsentPolicy(w.tenantId);
  };

  it("is asked again and still counts inside the 30 days", async () => {
    const id = await childWithOldYes("Inside");
    const photo = (await safety.consentCenter({ athleteId: id }, g())).current.photo;
    expect(photo).toMatchObject({ granted: true, askAgain: true, textVersion: null });
    expect(Date.parse(photo.graceUntil!)).toBeGreaterThan(Date.now() + 29 * DAY);
    expect(await allowed([id])).toEqual([id]);
  });

  it("counts as no after 30 days, also for community, until the guardian answers again", async () => {
    const id = await childWithOldYes("After");
    await windowOpenedDaysAgo(31);
    expect(await allowed([id])).toEqual([]);
    const media = (await safety.mediaConsents({ authData: w.owner })).decisions.find(
      (d) => d.athleteId === id && d.kind === "photo",
    );
    expect(media?.granted).toBe(false);
    expect(Date.parse(media!.at)).toBeLessThan(Date.now());
    // The guardian answers again: the yes is stamped with the current wording and counts.
    const v = await safety.setConsent(
      {
        idempotencyKey: idem(),
        athleteId: id,
        kind: "photo",
        granted: true,
        shownTextVersion: PHOTO_CONSENT_TEXT_VERSION,
      },
      g(),
    );
    expect(v.current.photo).toMatchObject({
      granted: true,
      askAgain: false,
      textVersion: PHOTO_CONSENT_TEXT_VERSION,
    });
    expect(v.history.filter((h) => h.kind === "photo").map((h) => h.textVersion)).toEqual([
      PHOTO_CONSENT_TEXT_VERSION,
      null,
    ]);
    expect(await allowed([id])).toEqual([id]);
  });

  it("counts as before and is not asked when the academy turns the re-ask off", async () => {
    const id = await childWithOldYes("Off");
    await windowOpenedDaysAgo(31);
    await setReask(false);
    try {
      const photo = (await safety.consentCenter({ athleteId: id }, g())).current.photo;
      expect(photo).toMatchObject({ granted: true, askAgain: false });
      expect(await allowed([id])).toEqual([id]);
    } finally {
      // Saved back on: the 30 days start again from the save.
      await setReask(true);
    }
    const photo = (await safety.consentCenter({ athleteId: id }, g())).current.photo;
    expect(photo.askAgain).toBe(true);
    expect(await allowed([id])).toEqual([id]);
  });

  it("D4: the re-ask setting turned on announces the grace end, off announces none, a lapsed yes counts again", async () => {
    const id = await childWithOldYes("Toggle");
    const change: SettingsChangedV1 = {
      version: 1,
      dedupeKey: `reask:${idem()}`,
      tenantId: w.tenantId,
      scope: "tenant",
      ref: null,
      key: PHOTO_REASK_SETTING,
      seq: 1,
      occurredAt: new Date().toISOString(),
    };
    /** The subscription handler run as a delivery would; what it announced for this child. */
    const deliver = async () => {
      const spy = vi.spyOn(events.consentChanged, "publish").mockResolvedValue("msg");
      try {
        await onPhotoReaskChanged(change);
        return spy.mock.calls.map(([m]) => m).filter((m) => m.athleteId === id);
      } finally {
        spy.mockRestore();
      }
    };
    const media = async () =>
      (await safety.mediaConsents({ authData: w.owner })).decisions.find(
        (d) => d.athleteId === id && d.kind === "photo",
      );
    try {
      // On: announced in force with the end of its grace.
      await setReask(true);
      const on = await deliver();
      expect(on).toEqual([
        expect.objectContaining({
          kind: "photo",
          granted: true,
          inForce: true,
          inForceUntil: expect.any(String),
        }),
      ]);
      expect(Date.parse(on[0]?.inForceUntil ?? "")).toBeGreaterThan(Date.now() + 29 * DAY);
      // Its grace runs out (safety's clock 31 days on): it lapses, a no for community and sites.
      vi.useFakeTimers({ toFake: ["Date"] });
      try {
        vi.setSystemTime(new Date(Date.now() + 31 * DAY));
        dropConsentPolicy(w.tenantId);
        expect(await media()).toMatchObject({ granted: false });
        expect(await allowed([id])).toEqual([]);
      } finally {
        vi.useRealTimers();
        dropConsentPolicy(w.tenantId);
      }
      // Off: announced again, read later, in force with no end; the lapsed yes counts again.
      await setReask(false);
      const off = await deliver();
      expect(off).toEqual([
        expect.objectContaining({ kind: "photo", inForce: true, inForceUntil: null }),
      ]);
      expect(off[0]?.decisionsThrough).toBe(on[0]?.decisionsThrough);
      expect(Date.parse(off[0]?.resolvedAt ?? "")).toBeGreaterThanOrEqual(
        Date.parse(on[0]?.resolvedAt ?? ""),
      );
      vi.useFakeTimers({ toFake: ["Date"] });
      try {
        vi.setSystemTime(new Date(Date.now() + 31 * DAY));
        dropConsentPolicy(w.tenantId);
        expect(await media()).toMatchObject({ granted: true });
        expect(await allowed([id])).toEqual([id]);
      } finally {
        vi.useRealTimers();
        dropConsentPolicy(w.tenantId);
      }
      // Another setting changes nothing.
      expect(
        await (async () => {
          const spy = vi.spyOn(events.consentChanged, "publish").mockResolvedValue("msg");
          try {
            await onPhotoReaskChanged({ ...change, key: "consent.other" });
            return spy.mock.calls.length;
          } finally {
            spy.mockRestore();
          }
        })(),
      ).toBe(0);
    } finally {
      await setReask(true);
    }
  });
});
