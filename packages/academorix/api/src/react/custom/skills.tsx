import type { Id } from "@academorix/domain";
import { useQuery } from "@tanstack/react-query";

import { withIdempotencyKey, type EndpointSpec } from "../../endpoint-registry";
import { putWithProgress, type PutBytes } from "../../files";
import type { SkillChallengeDetail } from "../../skills";
import { useApi } from "../api-context";
import { useEndpointMutation } from "../endpoint-hooks";

/*
 * Skills challenge hooks (AI scope wave 2). Generated (F15): the teams read and the create, close,
 * start, review and delete writes come from `generated/hooks/skills.ts`; the file next to this one
 * (`../skills.tsx`) re-exports them under the names screens import. What stays here is hand-written:
 * the two reads whose argument may be undefined (a generated read would also accept null), the
 * upload flow, and the key helpers. Every key sits under "skills". The screens using them sit
 * behind `video.skillsChallenges` (the server answers not_found while it is off). A counted or
 * rejected attempt also refreshes development reads (progress readings).
 */

export const skillsKeys = {
  teams: () => ["skills", "teams"] as const,
  team: (teamId: string) => ["skills", "team", teamId] as const,
  challenge: (id: string) => ["skills", "challenge", id] as const,
};

/** A skills write: refreshes every "skills" read, and the given roots too (once settled). */
const skillsWrite = (...roots: string[]): EndpointSpec => ({
  resource: "skills",
  op: "action",
  invalidates: ["skills", ...roots],
});

/** An attempt is still being scored: poll the challenge until it settles. */
const settling = (d: SkillChallengeDetail | undefined) =>
  !!d?.attempts.some((x) => x.status === "processing");

// --- reads ---------------------------------------------------------------------------
export const useTeamSkillChallenges = (teamId: Id<"team"> | undefined, enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: skillsKeys.team(teamId ?? ""),
    queryFn: () => api.teamSkillChallenges(teamId!),
    enabled: enabled && !!teamId,
  });
};

export const useSkillChallenge = (id: Id<"skillChallenge"> | undefined, enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: skillsKeys.challenge(id ?? ""),
    queryFn: () => api.skillChallenge(id!),
    enabled: enabled && !!id,
    refetchInterval: (q) => (settling(q.state.data) ? 3000 : false),
  });
};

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
        signal?: AbortSignal;
        idempotencyKey: string;
      },
    ) => {
      const mime = input.file.type || "video/mp4";
      const attempt = await api.startSkillAttempt({
        idempotencyKey: input.idempotencyKey,
        id: input.challengeId,
        athleteId: input.athleteId,
      });
      const up = await api.requestSkillUpload(
        withIdempotencyKey({
          id: attempt.id,
          name: input.file.name,
          mime,
          sizeBytes: input.file.size,
          durationS: input.durationS,
        }),
      );
      let sent = 0;
      for (const p of up.parts) {
        const start = (p.partNumber - 1) * up.partSize;
        await put(p.url, input.file.slice(start, start + p.sizeBytes), mime, {
          signal: input.signal,
          onProgress: (f) => input.onProgress?.((sent + f * p.sizeBytes) / input.file.size),
        });
        sent += p.sizeBytes;
      }
      return api.skillUploaded(withIdempotencyKey({ id: attempt.id }));
    },
  );
};
