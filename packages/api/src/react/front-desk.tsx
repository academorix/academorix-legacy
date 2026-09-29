import type { ApprovalKind, IsoDate } from "@academorix/domain";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import type { AcademorixClient } from "../client";
import { newIdempotencyKey } from "../idempotency";
import { useApi } from "./api-context";

/*
 * Front desk (M9) hooks. Reads sit under "frontDesk"; a desk write refreshes the desk plus
 * the modules it wrote through — safety's timeline for check-in / pickup, commerce's orders
 * for a day pass, and every owning module for an approval decision.
 */

export const frontDeskKeys = {
  board: (date?: IsoDate) => ["frontDesk", "board", date ?? "today"] as const,
  lookup: (q: string) => ["frontDesk", "lookup", q] as const,
  visitors: (date?: IsoDate) => ["frontDesk", "visitors", date ?? "today"] as const,
  venues: (date?: IsoDate) => ["frontDesk", "venues", date ?? "today"] as const,
  passes: (date?: IsoDate) => ["frontDesk", "passes", date ?? "today"] as const,
  approvals: (kind?: ApprovalKind) => ["frontDesk", "approvals", kind ?? "all"] as const,
};

type Arg<K extends keyof AcademorixClient> = AcademorixClient[K] extends (
  a: infer A,
  ...r: never[]
) => unknown
  ? A
  : never;
type WithoutKey<T> = Omit<T, "idempotencyKey"> & { idempotencyKey?: string };

function useDeskWrite<K extends keyof AcademorixClient>(method: K, extra: readonly string[] = []) {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: WithoutKey<Arg<K>>) => {
      const full = {
        ...input,
        idempotencyKey: input.idempotencyKey ?? newIdempotencyKey(),
      } as Arg<K>;
      return (
        api[method] as (
          a: Arg<K>,
        ) => Promise<Awaited<ReturnType<Extract<AcademorixClient[K], (...a: never[]) => unknown>>>>
      )(full);
    },
    onSettled: () =>
      Promise.all(
        ["frontDesk", "audit", ...extra].map((r) => qc.invalidateQueries({ queryKey: [r] })),
      ),
  });
}

// --- reads ------------------------------------------------------------------------------------
/** Today's board; polls while mounted so arrivals from the gate and the app show up. */
export const useReceptionBoard = (date?: IsoDate, enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: frontDeskKeys.board(date),
    queryFn: () => api.receptionBoard(date ? { date } : undefined),
    refetchInterval: 20_000,
    enabled,
  });
};
/** Walk-in search; idle under 2 characters. */
export const useWalkInLookup = (q: string) => {
  const api = useApi();
  const query = q.trim();
  return useQuery({
    queryKey: frontDeskKeys.lookup(query),
    queryFn: () => api.walkInLookup({ q: query }),
    enabled: query.length >= 2,
    placeholderData: keepPreviousData,
    staleTime: 15_000,
  });
};
export const useVisitorLog = (date?: IsoDate) => {
  const api = useApi();
  return useQuery({
    queryKey: frontDeskKeys.visitors(date),
    queryFn: () => api.visitorLog(date ? { date } : undefined),
    refetchInterval: 60_000,
  });
};
export const useDayPassVenues = (date?: IsoDate) => {
  const api = useApi();
  return useQuery({
    queryKey: frontDeskKeys.venues(date),
    queryFn: () => api.dayPassVenues(date ? { date } : undefined),
  });
};
export const useDayPasses = (date?: IsoDate) => {
  const api = useApi();
  return useQuery({
    queryKey: frontDeskKeys.passes(date),
    queryFn: () => api.dayPasses(date ? { date } : undefined),
  });
};
export const useApprovals = (kind?: ApprovalKind) => {
  const api = useApi();
  return useQuery({
    queryKey: frontDeskKeys.approvals(kind),
    queryFn: () => api.approvals(kind ? { kind } : undefined),
  });
};

// --- writes -----------------------------------------------------------------------------------
export const useDeskCheckIn = () => useDeskWrite("deskCheckIn", ["safety", "coachToday", "event"]);
export const useDeskVerifyPickup = () => useDeskWrite("deskVerifyPickup", ["safety"]);
export const useCheckInVisitor = () => useDeskWrite("checkInVisitor");
export const useCheckOutVisitor = () => useDeskWrite("checkOutVisitor");
export const useAssignVisitorEscort = () => useDeskWrite("assignVisitorEscort");
export const useSellDayPass = () => useDeskWrite("sellDayPass", ["admin", "commerce", "invoices"]);
export const useRedeemDayPass = () => useDeskWrite("redeemDayPass");
/** Decisions land in the owning modules: refresh their reads too. */
export const useDecideApprovals = () =>
  useDeskWrite("decideApprovals", ["admin", "athlete", "commerce", "family", "team", "myTeams"]);
