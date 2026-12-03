/**
 * @file athlete-photo.test.ts
 * @description ACA-3954 (CTO ruling 3 Dec, child data): reports keeps no child photo. A realistic
 * photo of a child is never a list or profile avatar, and no report draws one, so:
 *
 *   - `syncAthlete` stores `photo_url` NULL whatever the feed sends;
 *   - a copy stored before the ruling is cleared by the next sync, whether it comes from the sync
 *     endpoint or from people's athlete-registered event (late or redelivered);
 *   - the engine's store (every report, the athlete attendance header) reads `photoUrl: null`
 *     even over a stored copy.
 *
 * Purpose: catch a revert of the persisted read model. Boundary: reports' endpoint + its own
 * database. Runtime: Encore (`encore test`, run alone under the suite lock). Governing contract:
 * Linear ACA-3954.
 */
import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { describe, expect, it } from "vitest";
import { reports } from "~encore/clients";

import type { AthleteRegisteredV1 } from "../../../../../people/src/infra/topics";
import { getOrm } from "../../../database/orm";
import { loadStore } from "../../reports/services/engine.service";
import { applyAthleteRegistered } from "../actions/internal.action";

const PHOTO = "https://files.example.test/athletes/face.jpg";
const T = newPublicId("tenant");

const sync = (id: string, photoUrl: string | null) =>
  reports.syncAthlete({ tenantId: T, id, name: "Nour Khalil", photoUrl });

const stored = async (id: string) =>
  withTenant(await getOrm(), { tenantID: T }, (em) =>
    em.execute<{ photo_url: string | null }[]>(
      `SELECT photo_url FROM rpt_athletes WHERE id = ?::uuid`,
      [fromPublicId("athlete", id)],
    ),
  );

/** people.athlete-registered for the athlete (late or redelivered). */
const registered = (id: string): AthleteRegisteredV1 => ({
  version: 1,
  dedupeKey: `reg:${id}`,
  tenantId: T,
  scopeId: newPublicId("scope"),
  scopePath: "root",
  athleteId: id,
  athlete: { firstName: "Nour", lastName: "Khalil", dateOfBirth: "2016-03-10" },
  guardians: [],
  enrollment: null,
  membership: null,
  source: "create",
  sourceId: null,
  actorUserId: null,
  occurredAt: new Date().toISOString(),
});

/** Plant a copy as the feed stored it before the ruling. */
const plant = async (id: string) =>
  withTenant(await getOrm(), { tenantID: T }, (em) =>
    em.execute(`UPDATE rpt_athletes SET photo_url = ? WHERE id = ?::uuid`, [
      PHOTO,
      fromPublicId("athlete", id),
    ]),
  );

describe("ACA-3954 reports keeps and sends no child photo", () => {
  it("syncAthlete stores no photo, whatever the feed sends", async () => {
    const id = newPublicId("athlete");
    await sync(id, PHOTO);
    expect(await stored(id)).toEqual([{ photo_url: null }]);
  });

  it("a copy stored before the ruling is cleared on the next sync", async () => {
    const id = newPublicId("athlete");
    await sync(id, null);
    await plant(id);
    expect(await stored(id)).toEqual([{ photo_url: PHOTO }]);
    await sync(id, PHOTO);
    expect(await stored(id)).toEqual([{ photo_url: null }]);
  });

  it("a copy stored before the ruling is cleared by the athlete-registered event too", async () => {
    const id = newPublicId("athlete");
    await sync(id, null);
    await plant(id);
    expect(await stored(id)).toEqual([{ photo_url: PHOTO }]);
    await withTenant(await getOrm(), { tenantID: T }, (em) =>
      applyAthleteRegistered(em, registered(id)),
    );
    expect(await stored(id)).toEqual([{ photo_url: null }]);
  });

  it("the engine's store reads null even over a stored copy", async () => {
    const id = newPublicId("athlete");
    await sync(id, null);
    await plant(id);
    const store = await withTenant(await getOrm(), { tenantID: T }, (em) =>
      loadStore(em, () => true),
    );
    expect(store.athletes.get(id)).toEqual({ name: "Nour Khalil", photoUrl: null });
  });
});
