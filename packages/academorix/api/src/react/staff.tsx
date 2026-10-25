import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { newIdempotencyKey } from "../idempotency";
import type { StaffApi, StaffInviteRole, TeamDraft } from "../staff";
import type { Id } from "@academorix/domain";
import { useApi } from "./api-context";
import { usePageWrite } from "./page-write";

/*
 * Team setup and staff invites (console): `saveTeam` creates or edits a team, staff invites
 * add coaches / front desk by email. Writes add an idempotency key (reuse it when retrying) and
 * refresh the admin reads (teams, staff, structure) and the invite list.
 */

export const staffKeys = {
  invites: ["admin", "staff-invites"] as const,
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

/** Team CSV import (row 12.28): the dry run and the commit; a commit refreshes the team lists. */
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

export const useSetStaffPhoto = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (
      input: WithKey<{ staffId: Id<"staff">; fileId: Id<"file"> | null }>,
    ): ReturnType<StaffApi["setStaffPhoto"]> =>
      api.setStaffPhoto({ ...input, idempotencyKey: input.idempotencyKey ?? newIdempotencyKey() }),
    onSettled: () => qc.invalidateQueries({ queryKey: ["admin"] }),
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

/** Staff CSV import (row 12.28): dry run + commit; refreshes the admin reads (invite list). */
export const useImportStaffInvites = () => usePageWrite("importStaffInvites", []);

export const useResendStaffInvite = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (
      input: WithKey<{ inviteId: Id<"staffInvite"> }>,
    ): ReturnType<StaffApi["resendStaffInvite"]> =>
      api.resendStaffInvite({
        ...input,
        idempotencyKey: input.idempotencyKey ?? newIdempotencyKey(),
      }),
    onSettled: () => qc.invalidateQueries({ queryKey: ["admin"] }),
  });
};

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
