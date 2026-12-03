/**
 * @file athlete-photo.test.ts
 * @description ACA-3954 (CTO ruling 3 Dec, child data): safety keeps no child photo. A realistic
 * photo of a child is never a list or profile avatar, and no safety surface draws one, so:
 *
 *   - `syncAthlete` stores `photo_url` NULL whatever the feed sends;
 *   - a copy stored before the ruling is cleared by the next snapshot;
 *   - that holds whatever the snapshot's version: a row that already stands on a newer versioned
 *     snapshot is cleared by an older, equal (redelivered) or unversioned one too, while that
 *     stale snapshot still leaves the row's facts alone (the photo is not a snapshot fact);
 *   - `careContext` (other services' lists) answers `photoUrl: null` even over a stored copy.
 *
 * Purpose: catch a revert of the persisted read model. Boundary: safety's endpoints + its own
 * database. Runtime: Encore (`encore test`, run alone under the suite lock). Governing contract:
 * Linear ACA-3954.
 */
import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { safety } from "~encore/clients";

import type {
  AthleteRegisteredV1,
  AthleteUpdatedV1,
} from "../../../../academorix/people/src/infra/topics";
import { getOrm } from "../database/orm";
import { onAthleteRegistered } from "../modules/read_model/actions/internal.action";
import { onAthleteUpdated } from "../modules/read_model/listeners/wiring.listener";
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

/** The row's photo copy with the snapshot facts a stale snapshot must leave alone. */
const facts = async (athleteId: string) =>
  withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
    em.execute<{ photo_url: string | null; first_name: string; source_seq: number | null }[]>(
      `SELECT photo_url, first_name, source_seq::int AS source_seq FROM athletes WHERE id = ?::uuid`,
      [fromPublicId("athlete", athleteId)],
    ),
  );

/** people.athlete-updated for the athlete, at `sourceSeq` (omitted: an unversioned message). */
const updated = (athleteId: string, firstName: string, sourceSeq?: number): AthleteUpdatedV1 => ({
  version: 1,
  dedupeKey: `athlete:${athleteId}:${sourceSeq ?? "none"}`,
  tenantId: w.tenantId,
  athleteId,
  scopePath: w.u10.path,
  firstName,
  lastName: "Khalil",
  dateOfBirth: `${new Date().getUTCFullYear() - 9}-03-10`,
  gender: "female",
  photoConsent: true,
  selfUserId: null,
  status: "active",
  ...(sourceSeq === undefined ? {} : { sourceSeq }),
  occurredAt: new Date().toISOString(),
});

/** people.athlete-registered for the athlete (never versioned; add-only guardians). */
const registered = (athleteId: string): AthleteRegisteredV1 => ({
  version: 1,
  dedupeKey: `reg:${athleteId}`,
  tenantId: w.tenantId,
  scopeId: newPublicId("scope"),
  scopePath: w.u10.path,
  athleteId,
  athlete: {
    firstName: "Late",
    lastName: "Khalil",
    dateOfBirth: `${new Date().getUTCFullYear() - 9}-03-10`,
  },
  guardians: [],
  enrollment: null,
  membership: null,
  source: "create",
  sourceId: null,
  actorUserId: null,
  occurredAt: new Date().toISOString(),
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

  it("a row on a newer versioned snapshot is cleared by an older or equal one; facts stay", async () => {
    const id = newPublicId("athlete");
    await onAthleteUpdated(updated(id, "Nour", 5));
    await plant(id);
    expect(await facts(id)).toEqual([{ photo_url: PHOTO, first_name: "Nour", source_seq: 5 }]);
    // An older snapshot arrives late: its facts are ignored, the photo copy is still cleared.
    await onAthleteUpdated(updated(id, "Older", 3));
    expect(await facts(id)).toEqual([{ photo_url: null, first_name: "Nour", source_seq: 5 }]);
    // A redelivery of the standing snapshot (equal seq) clears a copy too.
    await plant(id);
    await onAthleteUpdated(updated(id, "Nour", 5));
    expect(await facts(id)).toEqual([{ photo_url: null, first_name: "Nour", source_seq: 5 }]);
  });

  it("an unversioned snapshot clears a versioned row's copy; facts stay", async () => {
    const id = newPublicId("athlete");
    await onAthleteUpdated(updated(id, "Nour", 2));
    // athlete-updated without a seq (published before the field existed).
    await plant(id);
    await onAthleteUpdated(updated(id, "Unversioned"));
    expect(await facts(id)).toEqual([{ photo_url: null, first_name: "Nour", source_seq: 2 }]);
    // athlete-registered, late or redelivered (never versioned).
    await plant(id);
    await onAthleteRegistered(registered(id));
    expect(await facts(id)).toEqual([{ photo_url: null, first_name: "Nour", source_seq: 2 }]);
    // The sync endpoint (no seq) with a photo in the feed.
    await plant(id);
    await sync(id, PHOTO);
    expect(await facts(id)).toEqual([{ photo_url: null, first_name: "Nour", source_seq: 2 }]);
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
