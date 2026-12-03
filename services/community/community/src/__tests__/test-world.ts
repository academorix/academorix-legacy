import { careWorld, type CareWorld } from "../../../../care/safety/src/__tests__/test-world";
import { seedDslRota } from "../../../../care/safety/src/__tests__/dsl-rota-seed";
import { idem } from "#lib/testing";
import { withTenant } from "@academorix/db";
import { community, files, settings } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import {
  onAthleteUpdated,
  onConsentChanged,
  onEnrollmentChanged,
} from "../modules/data_lifecycle/actions/lifecycle.action";
import { resetReadinessCache } from "../modules/access/actions/readiness.action";
import { forgetSettings } from "../modules/access/listeners/settings-read.listener";
import { FileRow } from "../../../../platform/files/src/database/entities/entities";
import { getOrm as filesOrm } from "../../../../platform/files/src/database/orm";

/*
 * Test world for community: the care world (an academy, a branch, U10 + U12 with rosters, a head
 * coach and a coach on U10, two guardians, a 16-year-old athlete login, a DSL, an admin) with
 * the athlete facts community keeps (photo consent, date of birth, node) fed the way production
 * feeds them — through `people.athlete-updated`. Tests only.
 */

export interface CommunityWorld extends CareWorld {
  /** Adam (9, U10): Sara's child. */
  adam: string;
  /** Kid1 (9, U10): Khalid's child. */
  kid1: string;
  /** A U12 athlete with no guardian on record. */
  girl: string;
}

const dob = (age: number) => `${new Date().getUTCFullYear() - age}-01-15`;

export async function setFacts(
  w: CareWorld,
  athleteId: string,
  over: {
    photoConsent?: boolean;
    scopePath?: string;
    age?: number;
    selfUserId?: string | null;
    firstName?: string;
    status?: string;
    /**
     * The Consent Centre's Video answer (finding B: clips and live need an explicit yes).
     * Default: yes when photo consent is on, as a guardian who said yes to both would have.
     * `null` = no decision.
     */
    videoConsent?: boolean | null;
  } = {},
) {
  const at = new Date().toISOString();
  // As in production (PR 874 finding 6): people places the athlete on the branch; the team is an
  // enrolment. `over.scopePath` names the team.
  const teamPath = over.scopePath ?? w.u10.path;
  const out = await onAthleteUpdated({
    version: 1,
    dedupeKey: `athlete.updated:${athleteId}:${at}:${over.photoConsent ?? true}:${Math.random()}`,
    tenantId: w.tenantId,
    athleteId,
    scopePath: w.branch.path,
    firstName: over.firstName ?? "Adam",
    lastName: "Haddad",
    dateOfBirth: dob(over.age ?? 9),
    gender: "male",
    photoConsent: over.photoConsent ?? true,
    selfUserId: over.selfUserId ?? null,
    status: over.status ?? "active",
    occurredAt: at,
  });
  await onEnrollmentChanged({
    version: 1,
    dedupeKey: `enrollment.started:${athleteId}:${teamPath}`,
    tenantId: w.tenantId,
    scopePath: teamPath,
    kind: "started",
    enrollmentId: "enr_test",
    athleteId,
    teamId: "tem_test",
    seasonId: "sea_test",
    sportKey: "football",
    on: at.slice(0, 10),
    endReason: null,
    transferId: null,
    occurredAt: at,
  });
  const video = over.videoConsent === undefined ? (over.photoConsent ?? true) : over.videoConsent;
  if (video !== null)
    await onConsentChanged({
      version: 1,
      dedupeKey: `consent:${athleteId}:video:${at}:${Math.random()}`,
      tenantId: w.tenantId,
      athleteId,
      kind: "video",
      granted: video,
      occurredAt: at,
    });
  return out;
}

export async function communityWorld(label: string): Promise<CommunityWorld> {
  const w = await careWorld(label);
  await makeReady(w);
  // The academy's first request, as in production: the academy becomes known here and its
  // athletes are copied from people (the care world's have no people record). Facts events for an
  // academy that never used the community copy nothing (review 2026-11-12, F8).
  await acceptRules(w.owner);
  const adam = w.u10.athletes[0]!;
  const kid1 = w.u10.athletes[1]!;
  const girl = w.u12.athletes[0]!;
  await setFacts(w, adam, { photoConsent: true });
  await setFacts(w, kid1, { photoConsent: true, firstName: "Kid1" });
  await setFacts(w, w.teenAthleteId, {
    photoConsent: true,
    age: 16,
    selfUserId: w.teen.userID,
    firstName: "Kid5",
  });
  await setFacts(w, girl, { photoConsent: false, scopePath: w.u12.path, firstName: "Girl0" });
  for (const authData of [
    w.owner,
    w.admin,
    w.headCoach,
    w.coach,
    w.guardian,
    w.otherGuardian,
    w.teen,
  ])
    await acceptRules(authData);
  return { ...w, adam, kid1, girl };
}

export const acceptRules = (authData: AuthData) =>
  community.acceptRules({ idempotencyKey: idem(), version: 1 }, { authData });

interface PostOver {
  kind?: string;
  body?: string;
  taggedAthleteIds?: string[];
  noAthletesConfirmed?: boolean;
  sharedPostId?: string;
  commentsOff?: boolean;
  clipAssetRef?: string;
  fileIds?: string[];
  posterTitle?: string;
}

/** A text post by `authData` to `scopePath`. */
export const post = (authData: AuthData, scopePath: string, over: PostOver = {}) =>
  community.createPost(
    { idempotencyKey: idem(), scopePath, body: "Well done today", ...over },
    { authData },
  );

/**
 * A community photo uploaded by `authData`, scanned clean with its derived sizes, as the files
 * pipeline leaves it: what a photo post's `fileIds` takes.
 */
export async function communityPhoto(authData: AuthData): Promise<string> {
  const r = await files.requestUpload(
    {
      idempotencyKey: idem(),
      purpose: "community_media",
      name: "team.png",
      mime: "image/png",
      sizeBytes: 4,
    },
    { authData },
  );
  const fileId: string = r.file.id;
  await withTenant(await filesOrm(), authData, async (em) => {
    const row = await em.findOneOrFail(FileRow, { id: fileId });
    row.status = "clean";
    row.variants = ["256", "1024"];
  });
  return fileId;
}

export const feedIds = async (authData: AuthData) =>
  (await community.communityFeed({}, { authData })).items.map((p) => p.id);

/** Set one `community.*` academy setting as the owner and drop the cached set. */
export async function setSetting(w: CareWorld, key: string, value: unknown) {
  await settings.putValue(
    { idempotencyKey: idem(), scope: "tenant", key, value },
    { authData: w.owner },
  );
  await forgetSettings(w.tenantId);
}

/**
 * The release gate, as an academy meets it in production: a moderation contact, and someone on
 * the safeguarding lead rota (the care world already puts its DSL there).
 */
export async function makeReady(w: CareWorld) {
  await seedDslRota(w.tenantId, [{ userId: w.dsl.userID, name: "Dana DSL" }]);
  await setSetting(w, "community.moderationContact", "safeguarding@academy.example");
  resetReadinessCache();
}
