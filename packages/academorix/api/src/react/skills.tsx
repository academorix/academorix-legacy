import type { Id } from "@academorix/domain";
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";

import { putWithProgress, type PutBytes } from "../files";
import { newIdempotencyKey } from "../idempotency";
import type { SkillChallengeDetail, SkillsApi } from "../skills";
import { useApi } from "./api-context";

/*
 * Skills challenge hooks (AI scope wave 2). Every key sits under "skills". The screens using them
 * sit behind `video.skillsChallenges` (the server answers not_found while it is off). A counted or
 * rejected attempt also refreshes development reads (progress readings).
 */

export const skillsKeys = {
  teams: () => ["skills", "teams"] as const,
  team: (teamId: string) => ["skills", "team", teamId] as const,
  challenge: (id: string) => ["skills", "challenge", id] as const,
};

const refresh = (qc: QueryClient, ...roots: string[]) =>
  Promise.all(["skills", ...roots].map((r) => qc.invalidateQueries({ queryKey: [r] })));

/** An attempt is still being scored: poll the challenge until it settles. */
const settling = (d: SkillChallengeDetail | undefined) =>
  !!d?.attempts.some((x) => x.status === "processing");

// --- reads ---------------------------------------------------------------------------
export const useSkillTeams = (enabled = true) => {
  const api = useApi();
  return useQuery({ queryKey: skillsKeys.teams(), queryFn: () => api.skillTeams(), enabled });
};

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

// --- writes (idempotency key added here; reuse `idempotencyKey` to retry one intent) ---
type Keyed<T> = Omit<T, "idempotencyKey"> & { idempotencyKey?: string };
type Input<K extends keyof SkillsApi> = Parameters<SkillsApi[K]>[0];

function useSkillsWrite<
  K extends
    | "createSkillChallenge"
    | "closeSkillChallenge"
    | "startSkillAttempt"
    | "reviewSkillAttempt"
    | "deleteSkillAttempt",
>(method: K, roots: readonly string[] = []) {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: Keyed<Input<K>>) =>
      (api[method] as (a: Input<K>) => ReturnType<SkillsApi[K]>)({
        ...input,
        idempotencyKey: input.idempotencyKey ?? newIdempotencyKey(),
      } as Input<K>) as Promise<Awaited<ReturnType<SkillsApi[K]>>>,
    onSettled: () => refresh(qc, ...roots),
  });
}

export const useCreateSkillChallenge = () => useSkillsWrite("createSkillChallenge");
export const useCloseSkillChallenge = () => useSkillsWrite("closeSkillChallenge");
export const useStartSkillAttempt = () => useSkillsWrite("startSkillAttempt");
/** Accept or reject: also refreshes development (progress readings). */
export const useReviewSkillAttempt = () =>
  useSkillsWrite("reviewSkillAttempt", ["athlete", "development"]);
export const useDeleteSkillAttempt = () =>
  useSkillsWrite("deleteSkillAttempt", ["athlete", "development"]);

/**
 * Record an attempt: start it, upload the clip (signed multipart, each part PUT straight to its
 * single-use URL, with progress), then `skillUploaded` scores it. One idempotency key per call.
 */
export const useRecordSkillAttempt = (opts: { put?: PutBytes } = {}) => {
  const api = useApi();
  const qc = useQueryClient();
  const put = opts.put ?? putWithProgress;
  return useMutation({
    mutationFn: async (input: {
      challengeId: Id<"skillChallenge">;
      athleteId: Id<"athlete">;
      file: Blob & { name: string; type: string };
      durationS: number;
      onProgress?: (fraction: number) => void;
      signal?: AbortSignal;
    }) => {
      const mime = input.file.type || "video/mp4";
      const attempt = await api.startSkillAttempt({
        idempotencyKey: newIdempotencyKey(),
        id: input.challengeId,
        athleteId: input.athleteId,
      });
      const up = await api.requestSkillUpload({
        idempotencyKey: newIdempotencyKey(),
        id: attempt.id,
        name: input.file.name,
        mime,
        sizeBytes: input.file.size,
        durationS: input.durationS,
      });
      let sent = 0;
      for (const p of up.parts) {
        const start = (p.partNumber - 1) * up.partSize;
        await put(p.url, input.file.slice(start, start + p.sizeBytes), mime, {
          signal: input.signal,
          onProgress: (f) => input.onProgress?.((sent + f * p.sizeBytes) / input.file.size),
        });
        sent += p.sizeBytes;
      }
      return api.skillUploaded({ idempotencyKey: newIdempotencyKey(), id: attempt.id });
    },
    onSettled: () => refresh(qc, "athlete", "development"),
  });
};
