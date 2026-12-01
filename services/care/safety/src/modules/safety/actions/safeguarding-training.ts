/**
 * @file safeguarding-training.ts
 * @description Safeguarding training per person, for naming the safeguarding lead and deputy
 * (ACA-2886): iam's drawer offers only staff whose safeguarding training is in date, and says why
 * the others are not offered. The facts are the staff credentials safety already holds (the
 * `safeguarding_training` kind, the latest record per person), read by USER id.
 *
 *   POST /internal/safety/safeguarding-training   internal, auth; tenant from the caller's AuthData
 *
 * Purpose: answer, per user id, the training's status word and its end date.
 * Boundary: a status word and a date only: never an issuer, a reference, a document or a name. A
 * user who is not on this academy's staff directory answers `missing` (RLS: another academy's
 * people are not on it), never an error. The caller (iam) has already checked who may ask.
 * Runtime: Encore service (safety).
 * Governing contract: Linear ACA-2886; services/care/safety/AGENTS.md (staff credentials).
 */
import {
  credentialStatus,
  latestCredentials,
  parseId,
  type CredentialStatus,
  type StaffCredential,
} from "@academorix/domain";
import { withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { tenantCaller } from "../../../../../../platform/service-kit/authz";
import { coded, guard } from "../../../../../../platform/service-kit/errors";
import { today } from "../../read_model/services/core.service";
import { StaffRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { credentialsOf } from "../../read_model/functions/views.function";

/** Most people one call answers about (an academy's staff list is far smaller). */
export const TRAINING_MAX = 500;

/** One person's safeguarding training: a status word and the latest record's end date. */
export interface SafeguardingTrainingWire {
  userId: string;
  /** valid | expiring | expired | missing | unverified (care/safety's credential status). */
  status: CredentialStatus;
  /** `YYYY-MM-DD`, or null when nothing is recorded. */
  expiresOn: string | null;
}

/**
 * The training answer for one user from their latest record (pure, for the unit test). `staffId`
 * null: the user is not on the academy's staff directory, so nothing is recorded.
 */
export function trainingOf(
  userId: string,
  staffId: string | null,
  creds: readonly StaffCredential[],
  day: string,
): SafeguardingTrainingWire {
  const latest = staffId
    ? latestCredentials(creds, staffId).get("safeguarding_training")
    : undefined;
  return {
    userId,
    status: credentialStatus(latest, day),
    expiresOn: latest ? latest.expiresOn : null,
  };
}

/** `POST /internal/safety/safeguarding-training`: the training of each user id asked about. */
export const safeguardingTraining = api(
  { expose: false, auth: true, method: "POST", path: "/internal/safety/safeguarding-training" },
  async (req: { userIds: string[] }): Promise<{ staff: SafeguardingTrainingWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const ids = [...new Set(req.userIds ?? [])];
      if (ids.length > TRAINING_MAX)
        throw coded.invalidArgument(
          "safety_staff_cover_at_most",
          `ask about at most ${TRAINING_MAX} people at a time`,
        );
      const userIds = ids.map((id) => parseId("user", id));
      return withTenant(await getOrm(), a, async (em) => {
        const people = userIds.length ? await em.find(StaffRow, { userId: { $in: userIds } }) : [];
        const staffOf = new Map<string, string>();
        for (const s of people) if (s.userId) staffOf.set(s.userId, s.id);
        const creds = await credentialsOf(em, [...staffOf.values()]);
        const day = today();
        return {
          staff: ids.map((userId) => trainingOf(userId, staffOf.get(userId) ?? null, creds, day)),
        };
      });
    }),
);
