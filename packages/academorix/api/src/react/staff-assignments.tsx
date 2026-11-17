import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { newIdempotencyKey } from "../idempotency";
import type { StaffApi } from "../staff";
import type { Id } from "@academorix/domain";
import { useApi } from "./api-context";

/*
 * Staff branch assignments and transfers (M8). One read per staff member: the branch history,
 * the transfers, the current branch and what the caller may do (`can`). Every write answers with
 * that same read, so a screen can show it at once; the writes still refresh the read and the
 * admin staff lists. The server decides who may assign, request or decide.
 */

export const staffAssignmentsKeys = {
  all: ["staffAssignments"] as const,
  detail: (staffId: string) => ["staffAssignments", staffId] as const,
};

type WithKey<T> = Omit<T, "idempotencyKey"> & { idempotencyKey?: string };
type Input<K extends keyof StaffApi> = Parameters<StaffApi[K]>[0];

export const useStaffAssignments = (staffId: Id<"staff"> | null) => {
  const api = useApi();
  return useQuery({
    queryKey: staffAssignmentsKeys.detail(staffId ?? ""),
    queryFn: () => api.staffAssignments({ staffId: staffId as Id<"staff"> }),
    enabled: staffId !== null,
  });
};

function useStaffAssignmentWrite<
  K extends "assignStaff" | "requestStaffTransfer" | "decideStaffTransfer",
>(method: K) {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: WithKey<Input<K>>): ReturnType<StaffApi[K]> =>
      (api[method] as (i: unknown) => ReturnType<StaffApi[K]>)({
        ...input,
        idempotencyKey: input.idempotencyKey ?? newIdempotencyKey(),
      }),
    // settled, not success: an aborted write may still have landed
    onSettled: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: staffAssignmentsKeys.all }),
        qc.invalidateQueries({ queryKey: ["admin"] }),
      ]),
  });
}

/** The first branch assignment (later moves are transfers). */
export const useAssignStaff = () => useStaffAssignmentWrite("assignStaff");
/** Ask to move a staff member to another branch. */
export const useRequestStaffTransfer = () => useStaffAssignmentWrite("requestStaffTransfer");
/** Approve, reject (with a note) or cancel a transfer. */
export const useDecideStaffTransfer = () => useStaffAssignmentWrite("decideStaffTransfer");
