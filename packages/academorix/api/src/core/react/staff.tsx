import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import type { AcademorixClient } from "../client";
import { endpointKeys } from "../generated/query-keys";
import { useBranchStaffFor } from "../generated/hooks/staff-admin";
import { newIdempotencyKey } from "../idempotency";
import type {
  StaffApi,
  StaffInviteRole,
  StaffPhotoLink,
  StaffPhotoQueueFilter,
  StaffPhotoSize,
} from "../academy/staff";
import type { Id } from "@academorix/domain";
import { useApi } from "./api-context";
import { createKeyedBatcher, type KeyedBatcher } from "./keyed-batch";
import { notificationKeys } from "./notifications";
import { useTenancy } from "./tenancy";

/*
 * Team setup and staff invites (console): `saveTeam` creates or edits a team, staff invites
 * add coaches / front desk by email. Writes add an idempotency key (reuse it when retrying) and
 * refresh the admin reads (teams, staff, structure) and the invite list.
 *
 * Generated (ACA-183): the invite list, a branch's staff, the pending invite and ten writes (save a
 * team, branch notes, the three staff photo writes, update a staff member, revoke or import
 * invites, accept an invite) come from `generated/hooks/staff-admin.ts` (`pnpm gen:hooks`; resource
 * "staffAdmin" in services/endpoints.json, the "staff-admin" domain of hooks.config.json). The
 * reads keep the "admin" and "invite" key roots; a write refreshes "staffAdmin" (so those) and the
 * roots it refreshed before; accepting an invite refreshes every read, as before.
 *
 * Stays here, with its reason:
 *   - `useImportTeams`: a dry run refreshes nothing, a commit does (the answer decides).
 *   - `useCreateStaffInvite`: the invite names the node it applies to (`scopeId`), which the
 *     tenant-and-scope rule refuses as a hook parameter until the owner says how a target scope
 *     may be sent.
 *   - `useExchangeStaffInvite`: single-use by design, with no idempotency key and no retry.
 *   - the staff photo reads and `useStaffPhoto`: keyed by the active academy from the tenancy
 *     snapshot, kept 4 minutes, one batched request per screen.
 */

export {
  useAcceptStaffInviteMutation as useAcceptStaffInvite,
  useImportStaffInvitesMutation as useImportStaffInvites,
  usePendingStaffInvite,
  useReviewStaffPhotoMutation as useReviewStaffPhoto,
  useRevokeStaffInviteMutation as useRevokeStaffInvite,
  useSaveBranchNotesMutation as useSaveBranchNotes,
  useSaveTeamMutation as useSaveTeam,
  useSetStaffPhotoMutation as useSetStaffPhoto,
  useStaffInvites,
  useSubmitMyStaffPhotoMutation as useSubmitMyStaffPhoto,
  useUpdateStaffMutation as useUpdateStaff,
} from "../generated/hooks/staff-admin";

export const useBranchStaff = (branchScopeId: Id<"scope">) => useBranchStaffFor({ branchScopeId });

export const staffKeys = {
  invites: endpointKeys.staffAdmin.staffInvites(),
  /** The academy's naming rules for teams, chat groups and channels (ACA-1841). */
  namingRules: ["admin", "naming-rules"] as const,
  /** ACA-2144: the invite this browser opened (its httpOnly cookie). */
  pendingInvite: endpointKeys.staffAdmin.pendingStaffInvite(),
};

type WithKey<T> = T & { idempotencyKey?: string };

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

// --- staff official photos (2026-11-14, services/platform/tenancy/src/modules/staff/actions/staff-photos.action.ts) -----------------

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
