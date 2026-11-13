import { publicIdPk, publicIdRef, tenantColumns, tenantFilters } from "@academorix/db";
import { defineEntity, p, type InferEntity } from "@mikro-orm/core";

/*
 * Skills challenges' tables (migration 30_skills.up.sql), both tenant-owned (RLS ENABLE + FORCE).
 * Numbers only: no frames, keypoints, images, face data or video. The clip is a private
 * `skill_clip` file slot in platform/files, referenced by file id + object key.
 */

const ts = () => p.datetime().columnType("timestamptz");
const num = () => p.double().$type<number>().runtimeType("number");
const textArray = () => p.array().columnType("text[]").defaultRaw("'{}'");

/** A challenge a coach set for one team. */
export const SkillChallengeRow = defineEntity({
  name: "SkillChallengeRow",
  tableName: "skill_challenges",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("skillChallenge"),
    ...tenantColumns(),
    teamId: publicIdRef("team"),
    sportKey: p.text(),
    kind: p.text(),
    note: p.text().nullable(),
    status: p.text(),
    closesAt: ts().nullable(),
    createdBy: publicIdRef("user"),
    createdAt: ts(),
    closedAt: ts().nullable(),
  },
});
export type SkillChallenge = InferEntity<typeof SkillChallengeRow>;

/** One recorded attempt: its clip reference, scoring and result. */
export const SkillAttemptRow = defineEntity({
  name: "SkillAttemptRow",
  tableName: "skill_attempts",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("skillAttempt"),
    ...tenantColumns(),
    challengeId: publicIdRef("skillChallenge"),
    athleteId: publicIdRef("athlete"),
    recordedBy: publicIdRef("user"),
    status: p.text(),
    clipState: p.text(),
    fileId: publicIdRef("file").nullable(),
    objectKey: p.text().nullable(),
    runner: p.text().nullable(),
    value: num().nullable(),
    confidence: num().nullable(),
    flags: textArray(),
    events: p.integer().default(0),
    durationS: num().fieldName("duration_s").nullable(),
    gpuSeconds: p.integer().default(0),
    credits: p.integer().default(0),
    errorCode: p.text().nullable(),
    createdAt: ts(),
    uploadedAt: ts().nullable(),
    scoredAt: ts().nullable(),
    reviewedBy: publicIdRef("user").nullable(),
    reviewedAt: ts().nullable(),
    retentionUntil: ts().nullable(),
  },
});
export type SkillAttempt = InferEntity<typeof SkillAttemptRow>;

export const SKILL_ENTITIES = [SkillChallengeRow, SkillAttemptRow];
