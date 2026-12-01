import type { Id } from "@academorix/domain";

import { type EndpointSpec } from "../endpoint-registry";
import { putWithProgress, UploadAbortedError, type PutBytes } from "../platform/files";
import { endpointKeys } from "../generated/query-keys";
import {
  checkMatchVideo,
  uploadVideoPartsVia,
  type VideoUploadStatus,
} from "../vision/video-upload";
import { useEndpointMutation } from "./endpoint-hooks";

/*
 * Skills challenge hooks (AI scope wave 2). Every key sits under "skills". The screens using them
 * sit behind `video.skillsChallenges` (the server answers not_found while it is off). A counted or
 * rejected attempt also refreshes development reads (progress readings).
 *
 * Generated (ACA-183): the reads and the five plain writes come from `generated/hooks/skills.ts`
 * (`pnpm gen:hooks`; resource "skills" in services/endpoints.json, the "skills" domain of
 * hooks.config.json). A challenge is read again every 3 s while an attempt is being scored
 * (`skillChallengeSettling`); a write refreshes "skills", and reviewing or deleting an attempt also
 * the athlete and development reads.
 *
 * Stays here, with its reason: `useRecordSkillAttempt` starts the attempt, uploads the clip in signed
 * parts with progress and then asks for the score: one intent over three endpoints and a byte stream.
 */

export const skillsKeys = {
  teams: () => endpointKeys.skills.skillTeams(),
  team: (teamId: string) => endpointKeys.skills.teamSkillChallenges(teamId),
  challenge: (id: string) => endpointKeys.skills.skillChallenge(id),
};

export {
  useCloseSkillChallengeMutation as useCloseSkillChallenge,
  useCreateSkillChallengeMutation as useCreateSkillChallenge,
  useDeleteSkillAttemptMutation as useDeleteSkillAttempt,
  useReviewSkillAttemptMutation as useReviewSkillAttempt,
  useSkillChallenge,
  useSkillTeams,
  useStartSkillAttemptMutation as useStartSkillAttempt,
  useTeamSkillChallenges,
} from "../generated/hooks/skills";

/** A skills write: refreshes every "skills" read, and the given roots too (once settled). */
const skillsWrite = (...roots: string[]): EndpointSpec => ({
  resource: "skills",
  op: "action",
  invalidates: ["skills", ...roots],
});

/**
 * Record an attempt: start it, upload the clip (signed multipart, each part PUT straight to its
 * single-use URL, with progress), then `skillUploaded` scores it. One idempotency key per call.
 */
export const useRecordSkillAttempt = (opts: { put?: PutBytes } = {}) => {
  const put = opts.put ?? putWithProgress;
  return useEndpointMutation(
    skillsWrite("athlete", "development"),
    async (
      api,
      input: {
        challengeId: Id<"skillChallenge">;
        athleteId: Id<"athlete">;
        file: Blob & { name: string; type: string };
        durationS: number;
        onProgress?: (fraction: number) => void;
        onStatus?: (status: VideoUploadStatus) => void;
        signal?: AbortSignal;
        /** One key per recording: a resume after a failure reuses it. */
        idempotencyKey: string;
      },
    ) => {
      const mime = checkMatchVideo(input.file);
      const attempt = await api.startSkillAttempt({
        idempotencyKey: input.idempotencyKey,
        id: input.challengeId,
        athleteId: input.athleteId,
      });
      // The same engine as a match video; the stored request is replayed for fresh links.
      await uploadVideoPartsVia(
        () =>
          api.requestSkillUpload({
            idempotencyKey: `${input.idempotencyKey}.upload`,
            id: attempt.id,
            name: input.file.name,
            mime,
            sizeBytes: input.file.size,
            durationS: input.durationS,
          }),
        input,
        mime,
        { put },
      );
      if (input.signal?.aborted) throw new UploadAbortedError();
      return api.skillUploaded({
        idempotencyKey: `${input.idempotencyKey}.uploaded`,
        id: attempt.id,
      });
    },
  );
};
