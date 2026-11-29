import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import type { AcademorixClient } from "../client";
import { newIdempotencyKey } from "../idempotency";
import type {
  StaffApi,
  StaffInviteRole,
  StaffPhotoLink,
  StaffPhotoQueueFilter,
  StaffPhotoSize,
  TeamDraft,
} from "../staff";
import type { Id } from "@academorix/domain";
import { useApi } from "./api-context";
import { createKeyedBatcher, type KeyedBatcher } from "./keyed-batch";
import { notificationKeys } from "./notifications";
import { usePageWrite } from "./page-write";
import { useTenancy } from "./tenancy";

/*
 * Team setup and staff invites (console): `saveTeam` creates or edits a team, staff invites
 * add coaches / front desk by email. Writes add an idempotency key (reuse it when retrying) and
 * refresh the admin reads (teams, staff, structure) and the invite list.
 */

export const staffKeys = {
  invites: ["admin", "staff-invites"] as const,
  /** The academy's naming rules for teams, chat groups and channels (ACA-1841). */
  namingRules: ["admin", "naming-rules"] as const,
  /** ACA-2144: the invite this browser opened (its httpOnly cookie). */
  pendingInvite: ["invite", "pending"] as const,
};

type WithKey<T> = T & { idempotencyKey?: string };

export const useStaffInvites = () => {
  const api = useApi();
  return useQuery({ queryKey: staffKeys.invites, queryFn: () => api.staffInvites() });
};

export const useSaveTeam = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: WithKey<TeamDraft>): ReturnType<StaffApi["saveTeam"]> =>
      api.saveTeam({ ...input, idempotencyKey: input.idempotencyKey ?? newIdempotencyKey() }),
    onSettled: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: ["admin"] }),
        qc.invalidateQueries({ queryKey: ["myTeams"] }),
        qc.invalidateQueries({ queryKey: ["team"] }),
      ]),
  });
};

/**
 * The academy's naming rules (ACA-1841): prefixes per kind, the limits and `canManage`. Pass
 * `enabled = false` unless the `tenancy.namingRules` flag is on: the server refuses while it is
 * off, and the create forms show no hint then.
 */
export const useNamingRules = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: staffKeys.namingRules,
    queryFn: () => api.namingRules(),
    // Off, or a refusal: an answer, not something to retry.
    retry: false,
    staleTime: 60_000,
    enabled,
  });
};

/** Staff with `settings.tenant.edit` set every kind's prefixes (ACA-1841); idempotent. */
export const useUpdateNamingRules = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (
      input: WithKey<{
        team: readonly string[];
        group: readonly string[];
        channel: readonly string[];
      }>,
    ): ReturnType<StaffApi["updateNamingRules"]> =>
      api.updateNamingRules({
        ...input,
        idempotencyKey: input.idempotencyKey ?? newIdempotencyKey(),
      }),
    onSettled: () => qc.invalidateQueries({ queryKey: staffKeys.namingRules }),
  });
};

/**
 * Team CSV import (row 12.28): the dry run and the commit; a commit refreshes the team lists and
 * the notification centre (row 20.14: the commit is a background job, shown under "Running").
 */
export const useImportTeams = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (
      input: WithKey<{ csv: string; dryRun: boolean }>,
    ): ReturnType<StaffApi["importTeams"]> =>
      api.importTeams({ ...input, idempotencyKey: input.idempotencyKey ?? newIdempotencyKey() }),
    onSettled: (_r, _e, input) =>
      input.dryRun
        ? undefined
        : Promise.all([
            qc.invalidateQueries({ queryKey: ["admin"] }),
            qc.invalidateQueries({ queryKey: ["myTeams"] }),
            qc.invalidateQueries({ queryKey: notificationKeys.all }),
          ]),
  });
};

export const useBranchStaff = (branchScopeId: Id<"scope">) => {
  const api = useApi();
  return useQuery({
    queryKey: ["admin", "branch-staff", branchScopeId],
    queryFn: () => api.branchStaff({ branchScopeId }),
  });
};

export const useSaveBranchNotes = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (
      input: WithKey<{ branchScopeId: Id<"scope">; notes: string }>,
    ): ReturnType<StaffApi["saveBranchNotes"]> =>
      api.saveBranchNotes({
        ...input,
        idempotencyKey: input.idempotencyKey ?? newIdempotencyKey(),
      }),
    onSettled: () => qc.invalidateQueries({ queryKey: ["admin", "branch-staff"] }),
  });
};

/**
 * Reviewers (`staff.photos.review`): `fileId: null` removes a staff member's official photo; a
 * `fileId` (the reviewer's own `staff_official_photo` upload, once checked) adds one on their
 * behalf, approved at once. Refreshes the admin reads and every staff photo link.
 */
export const useSetStaffPhoto = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (
      input: WithKey<{ staffId: Id<"staff">; fileId: Id<"file"> | null }>,
    ): ReturnType<StaffApi["setStaffPhoto"]> =>
      api.setStaffPhoto({ ...input, idempotencyKey: input.idempotencyKey ?? newIdempotencyKey() }),
    onSettled: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: ["admin"] }),
        qc.invalidateQueries({ queryKey: staffPhotoKeys.all }),
      ]),
  });
};

// --- staff official photos (2026-11-14, services/platform/tenancy/staff-photos.ts) -----------------

/*
 * Server links live 5 minutes, so every photo read is fresh for 4 and refetched every 4 while
 * mounted (never on focus, never retried). Keys carry the active academy (from the tenancy
 * snapshot) and never sit under the "me" root, so `useSwitchTenant` resets them and no photo of
 * one academy can show in another. The queue sits under "admin" like the other console reads.
 */
const PHOTO_FRESH_MS = 4 * 60_000;
const photoQuery = {
  staleTime: PHOTO_FRESH_MS,
  gcTime: PHOTO_FRESH_MS,
  refetchInterval: PHOTO_FRESH_MS,
  refetchOnWindowFocus: false,
  retry: false,
} as const;

export const staffPhotoKeys = {
  all: ["staffPhoto"] as const,
  link: (tenantId: string, userId: string, size: StaffPhotoSize) =>
    ["staffPhoto", tenantId, userId, size] as const,
  mine: (tenantId: string) => ["staffPhoto", tenantId, "mine"] as const,
  queue: (tenantId: string, status: StaffPhotoQueueFilter) =>
    ["admin", "staffPhotos", tenantId, status] as const,
};

/** One batcher per client, academy and size: a screen's avatars share one links request. */
const batchers = new WeakMap<
  AcademorixClient,
  Map<string, KeyedBatcher<Id<"user">, StaffPhotoLink>>
>();
function linkBatcher(api: AcademorixClient, tenantId: string, size: StaffPhotoSize) {
  let byKey = batchers.get(api);
  if (!byKey) batchers.set(api, (byKey = new Map()));
  const key = `${tenantId}:${size}`;
  let b = byKey.get(key);
  if (!b) {
    b = createKeyedBatcher<Id<"user">, StaffPhotoLink>({
      max: 200,
      fetch: async (userIds) =>
        new Map((await api.staffPhotoLinks({ userIds, size })).links.map((l) => [l.userId, l])),
    });
    byKey.set(key, b);
  }
  return b;
}

/**
 * A staff member's approved official photo in the active academy: `data` is a 5-minute link to
 * the 256 px (or 1024 px) copy, or null when there is none to show (no photo yet, waiting,
 * not staff here). Draw it only where the person appears in a staff role
 * (`staffPhotoShownFor(role)`), and fall back to their character when the image fails.
 * One request per screen: calls within ~10 ms are batched (at most 200 ids).
 */
export const useStaffPhoto = (
  userId: Id<"user"> | null | undefined,
  size: StaffPhotoSize = "256",
  enabled = true,
) => {
  const api = useApi();
  const tenantId = useTenancy(enabled && !!userId).data?.tenant.id ?? null;
  return useQuery({
    queryKey: staffPhotoKeys.link(tenantId ?? "", userId ?? "", size),
    queryFn: async (): Promise<StaffPhotoLink | null> =>
      (await linkBatcher(api, tenantId!, size).load(userId!)) ?? null,
    enabled: enabled && !!userId && !!tenantId,
    ...photoQuery,
  });
};

/** The caller's own official photo here: status, approved / waiting photo, rejection, mode. */
export const useMyStaffPhoto = (enabled = true) => {
  const api = useApi();
  const tenantId = useTenancy(enabled).data?.tenant.id ?? null;
  return useQuery({
    queryKey: staffPhotoKeys.mine(tenantId ?? ""),
    queryFn: () => api.myStaffPhoto(),
    enabled: enabled && !!tenantId,
    ...photoQuery,
  });
};

/**
 * Send one's own photo for approval (`fileId`: a `staff_official_photo` upload by the caller) or
 * withdraw the waiting one (`null`). Refreshes the photo reads and the admin reads.
 */
export const useSubmitMyStaffPhoto = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (
      input: WithKey<{ fileId: Id<"file"> | null }>,
    ): ReturnType<StaffApi["submitMyStaffPhoto"]> =>
      api.submitMyStaffPhoto({
        ...input,
        idempotencyKey: input.idempotencyKey ?? newIdempotencyKey(),
      }),
    onSettled: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: staffPhotoKeys.all }),
        qc.invalidateQueries({ queryKey: ["admin"] }),
      ]),
  });
};

/**
 * Remove one's own approved official photo (SP-8: any time, no reviewer step; the file is deleted
 * at once). A waiting photo stays waiting. Generated (`generated/hooks/tenancy.ts`): refreshes the
 * photo reads (`staffPhoto`, links included, so every avatar falls back to the character) and the
 * admin reads; call it with `{}` (the idempotency key is added there).
 */
export { useRemoveMyStaffPhotoMutation as useRemoveMyStaffPhoto } from "../generated/hooks/tenancy";

/**
 * ACA-1473 (generated, `generated/hooks/tenancy.ts`): the caller's own approved photos in their
 * other academies, and "Use this photo" (call it with `{ fromAcademyId, consent: true }`; it
 * refreshes the photo reads and the admin reads).
 */
export {
  useReuseMyStaffPhotoMutation as useReuseMyStaffPhoto,
  useStaffPhotosElsewhere,
} from "../generated/hooks/tenancy";

/** The review queue (`staff.photos.review`), with counts; `status` defaults to `needed`. */
export const useStaffPhotoQueue = (status: StaffPhotoQueueFilter = "needed", enabled = true) => {
  const api = useApi();
  const tenantId = useTenancy(enabled).data?.tenant.id ?? null;
  return useQuery({
    queryKey: staffPhotoKeys.queue(tenantId ?? "", status),
    queryFn: () => api.staffPhotoQueue({ status }),
    enabled: enabled && !!tenantId,
    ...photoQuery,
  });
};

/**
 * Approve or reject (with a reason) a waiting photo; send the `pendingFileId` the reviewer saw.
 * `failed_precondition` codes: `tenancy_staff_photo_changed` (reload), `tenancy_staff_photo_still_checking`.
 */
export const useReviewStaffPhoto = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (
      input: WithKey<Omit<Parameters<StaffApi["reviewStaffPhoto"]>[0], "idempotencyKey">>,
    ): ReturnType<StaffApi["reviewStaffPhoto"]> =>
      api.reviewStaffPhoto({
        ...input,
        idempotencyKey: input.idempotencyKey ?? newIdempotencyKey(),
      }),
    onSettled: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: staffPhotoKeys.all }),
        qc.invalidateQueries({ queryKey: ["admin"] }),
      ]),
  });
};

export const useUpdateStaff = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (
      input: WithKey<Omit<Parameters<StaffApi["updateStaff"]>[0], "idempotencyKey">>,
    ): ReturnType<StaffApi["updateStaff"]> =>
      api.updateStaff({ ...input, idempotencyKey: input.idempotencyKey ?? newIdempotencyKey() }),
    onSettled: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: ["admin"] }),
        qc.invalidateQueries({ queryKey: ["team"] }),
      ]),
  });
};

export const useCreateStaffInvite = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (
      input: WithKey<{
        email: string;
        name?: string;
        role: StaffInviteRole;
        teamIds?: readonly Id<"team">[];
      }>,
    ): ReturnType<StaffApi["createStaffInvite"]> =>
      api.createStaffInvite({
        ...input,
        idempotencyKey: input.idempotencyKey ?? newIdempotencyKey(),
      }),
    onSettled: () => qc.invalidateQueries({ queryKey: ["admin"] }),
  });
};

/**
 * Staff CSV import (row 12.28): dry run + commit; refreshes the admin reads (invite list) and
 * the notification centre (row 20.14: the commit is a background job, shown under "Running").
 */
export const useImportStaffInvites = () => usePageWrite("importStaffInvites", ["notifications"]);

export const useRevokeStaffInvite = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (
      input: WithKey<{ inviteId: Id<"staffInvite"> }>,
    ): ReturnType<StaffApi["revokeStaffInvite"]> =>
      api.revokeStaffInvite({
        ...input,
        idempotencyKey: input.idempotencyKey ?? newIdempotencyKey(),
      }),
    onSettled: () => qc.invalidateQueries({ queryKey: ["admin"] }),
  });
};

/**
 * The signed-in invitee accepts the invite this browser opened (ACA-2144: the httpOnly cookie,
 * no token); `me` is refreshed so the academy shows.
 */
export const useAcceptStaffInvite = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: WithKey<object> = {}): ReturnType<StaffApi["acceptStaffInvite"]> =>
      api.acceptStaffInvite({ idempotencyKey: input.idempotencyKey ?? newIdempotencyKey() }),
    onSuccess: () => qc.invalidateQueries(),
  });
};

/**
 * Opens the invite link once (ACA-2144): the emailed code (or an older email's token) is spent
 * for the httpOnly pending-invite cookie. Single-use by design, so there is no idempotency key
 * and no retry: a second exchange of the same code answers `not_found`.
 */
export const useExchangeStaffInvite = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (
      input: { code: string } | { token: string },
    ): ReturnType<StaffApi["exchangeStaffInvite"]> => api.exchangeStaffInvite(input),
    retry: false,
    onSettled: () => qc.invalidateQueries({ queryKey: staffKeys.pendingInvite }),
  });
};

/** Whether this browser holds an opened invite, and its academy (no sign-in needed). */
export const usePendingStaffInvite = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: staffKeys.pendingInvite,
    queryFn: () => api.pendingStaffInvite(),
    enabled,
    staleTime: 0,
    retry: false,
  });
};
