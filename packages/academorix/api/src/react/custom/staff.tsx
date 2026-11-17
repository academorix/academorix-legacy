import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import type { AcademorixClient } from "../../client";
import { newIdempotencyKey } from "../../idempotency";
import type {
  StaffApi,
  StaffInviteRole,
  StaffPhotoLink,
  StaffPhotoQueueFilter,
  StaffPhotoSize,
  TeamDraft,
} from "../../staff";
import type { Id } from "@academorix/domain";
import { useApi } from "../api-context";
import { createKeyedBatcher, type KeyedBatcher } from "../keyed-batch";
import { notificationKeys } from "../notifications";
import { useTenancy } from "../tenancy";

/*
 * Team setup and staff invites (console): `saveTeam` creates or edits a team, staff invites
 * add coaches / front desk by email. Writes add an idempotency key (reuse it when retrying) and
 * refresh the admin reads (teams, staff, structure) and the invite list.
 *
 * Generated (F15): the invite list read and six writes (`updateStaff`, `setStaffPhoto`, `submitMyStaffPhoto`,
 * `reviewStaffPhoto`, `revokeStaffInvite`, `importStaffInvites`) come from `generated/hooks/staff.ts`
 * (`pnpm gen:hooks`); the file next to this one (`../staff.tsx`) re-exports them under the names screens
 * import. What stays here is hand-written and moved unchanged: the writes that carry a target scope in their
 * input (`saveTeam`, `importTeams`, `saveBranchNotes`, `createStaffInvite`) or refresh everything
 * (`acceptStaffInvite`), the branch staff read (takes a scope), and the official staff photo reads (they key by
 * academy, batch their links and keep their own 4 minute cache), plus the two key helpers.
 */

export const staffKeys = {
  invites: ["admin", "staff-invites"] as const,
};

type WithKey<T> = T & { idempotencyKey?: string };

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

/** The signed-in invitee accepts (`/invite/accept?token=…`); `me` is refreshed so the academy shows. */
export const useAcceptStaffInvite = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: WithKey<{ token: string }>): ReturnType<StaffApi["acceptStaffInvite"]> =>
      api.acceptStaffInvite({
        ...input,
        idempotencyKey: input.idempotencyKey ?? newIdempotencyKey(),
      }),
    onSuccess: () => qc.invalidateQueries(),
  });
};
