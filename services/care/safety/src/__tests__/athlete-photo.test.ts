/**
 * @file athlete-photo.test.ts
 * @description ACA-3954 (CTO ruling 3 Dec, child data): safety keeps no child photo. A realistic
 * photo of a child is never a list or profile avatar, and no safety surface draws one, so:
 *
 *   - `syncAthlete` stores `photo_url` NULL whatever the feed sends;
 *   - a copy stored before the ruling is cleared by the next snapshot;
 *   - `careContext` (other services' lists) answers `photoUrl: null` even over a stored copy.
 *
 * Purpose: catch a revert of the persisted read model. Boundary: safety's endpoints + its own
 * database. Runtime: Encore (`encore test`, run alone under the suite lock). Governing contract:
 * Linear ACA-3954.
 */
import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { safety } from "~encore/clients";

import { getOrm } from "../database/orm";
import { careWorld, type CareWorld } from "./test-world";

const PHOTO = "https://files.example.test/athletes/face.jpg";

let w: CareWorld;
beforeAll(async () => {
  w = await careWorld("photowire");
});

const sync = (athleteId: string, photoUrl: string | null) =>
  safety.syncAthlete(
    {
      athleteId,
      scopePath: w.u10.path,
      firstName: "Nour",
      lastName: "Khalil",
      dateOfBirth: `${new Date().getUTCFullYear() - 9}-03-10`,
      photoUrl,
      athleteUserId: null,
      guardians: [],
      teams: [{ teamId: w.u10.id, teamName: "U10 Boys", teamPath: w.u10.path }],
    },
    { authData: w.owner },
  );

const stored = async (athleteId: string) =>
  withTenant(await getOrm(), { tenantID: w.tenantId }, async (em) => {
    const rows = await em.execute<{ photo_url: string | null }[]>(
      `SELECT photo_url FROM athletes WHERE id = ?::uuid`,
      [fromPublicId("athlete", athleteId)],
    );
    return rows;
  });

/** Plant a copy as a feed stored it before the ruling. */
const plant = async (athleteId: string) =>
  withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
    em.execute(`UPDATE athletes SET photo_url = ? WHERE id = ?::uuid`, [
      PHOTO,
      fromPublicId("athlete", athleteId),
    ]),
  );

describe("ACA-3954 safety keeps and sends no child photo", () => {
  it("syncAthlete stores no photo, whatever the feed sends", async () => {
    const id = newPublicId("athlete");
    await sync(id, PHOTO);
    expect(await stored(id)).toEqual([{ photo_url: null }]);
  });

  it("a copy stored before the ruling is cleared on the next snapshot", async () => {
    const id = newPublicId("athlete");
    await sync(id, null);
    await plant(id);
    expect(await stored(id)).toEqual([{ photo_url: PHOTO }]);
    await sync(id, PHOTO);
    expect(await stored(id)).toEqual([{ photo_url: null }]);
  });

  it("careContext answers null even over a stored copy", async () => {
    const id = newPublicId("athlete");
    await sync(id, null);
    await plant(id);
    const r = await safety.careContext({ athleteIds: [id] }, { authData: w.owner });
    const row = r.athletes.find((x) => x.id === id);
    expect(row).toBeDefined();
    expect(row!.photoUrl).toBeNull();
    expect(JSON.stringify(r)).not.toContain(PHOTO);
  });
});
