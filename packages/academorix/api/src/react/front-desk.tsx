import {
  deskBranches,
  kioskAutoSignOutMinutes,
  parseStationQuery,
  resolveDeskBranch,
  type ApprovalKind,
  type Id,
  type IsoDate,
} from "@academorix/domain";
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
  type NetworkMode,
  type QueryClient,
} from "@tanstack/react-query";
import { useMemo, useState } from "react";

import type { AcademorixClient } from "../client";
import { useApi } from "./api-context";
import { idempotentWriteOptions } from "./idempotent-write";
import { refreshReportsAfterMoney } from "./reports-refresh";
import { useEffectiveSettings, useSaveSetting } from "./settings-fw";

/*
 * Front desk (M9) hooks. Reads sit under "frontDesk"; a desk write refreshes the desk plus
 * the modules it wrote through — safety's timeline for check-in / pickup, commerce's orders
 * for a day pass, and every owning module for an approval decision.
 */

export const frontDeskKeys = {
  board: (date?: IsoDate, branchScopeId?: string | null) =>
    ["frontDesk", "board", date ?? "today", branchScopeId ?? "all"] as const,
  lookup: (q: string) => ["frontDesk", "lookup", q] as const,
  stationBoard: ["frontDesk", "stationBoard"] as const,
  stationLookup: (q: string) => ["frontDesk", "stationLookup", q] as const,
  visitors: (date?: IsoDate) => ["frontDesk", "visitors", date ?? "today"] as const,
  venues: (date?: IsoDate) => ["frontDesk", "venues", date ?? "today"] as const,
  passes: (date?: IsoDate) => ["frontDesk", "passes", date ?? "today"] as const,
  approvals: (kind?: ApprovalKind) => ["frontDesk", "approvals", kind ?? "all"] as const,
  till: ["frontDesk", "till"] as const,
  tillDay: (date?: IsoDate) => ["frontDesk", "tillDay", date ?? "today"] as const,
  receipt: (id: string) => ["frontDesk", "receipt", id] as const,
  gates: ["frontDesk", "gates"] as const,
};

/** Options a screen may pass to a desk write (ACA-722, MB-7). */
export interface DeskWriteOptions {
  /**
   * TanStack's `networkMode` for this write. The default ("online") PAUSES a write while the browser
   * thinks it is offline, which a quick-add at a desk on a flaky connection must not wait on
   * ("always" tries it and shows the error). Omitted = the library's default, as before.
   */
  networkMode?: NetworkMode;
}

interface DeskWriteConfig extends DeskWriteOptions {
  /** A write that moves money: the reports (collected, KPI tiles) are looked at again as the projection catches up (ACA-1917). */
  money?: boolean;
}

/**
 * Pure: the mutation options of a desk write (`useDeskWrite` uses them; a test can read them).
 * A set `networkMode` also turns the library retry off: a protective write (a pickup release) is
 * tried at once and fails out loud, never paused by a connection guess and sent later (F40), so one
 * press is one write.
 */
export function deskWriteOptions<K extends keyof AcademorixClient>(
  api: AcademorixClient,
  qc: Pick<QueryClient, "invalidateQueries">,
  method: K,
  extra: readonly string[] = [],
  /** 0 = the mutation (and what it answered) is dropped as soon as it settles. */
  gcTime?: number,
  options: DeskWriteConfig = {},
) {
  const { networkMode } = options;
  // The key, the call and the refresh are the shared idempotent write's (ACA-1813).
  return {
    ...idempotentWriteOptions(api, qc, method, {
      roots: ["frontDesk", "audit", ...extra],
      ...(gcTime !== undefined ? { gcTime } : {}),
      ...(networkMode ? { networkMode } : {}),
      options: {
        onSettled: () => {
          if (options.money) refreshReportsAfterMoney(qc);
        },
      },
    }),
    ...(networkMode ? { retry: false as const } : {}),
  };
}

function useDeskWrite<K extends keyof AcademorixClient>(
  method: K,
  extra: readonly string[] = [],
  /** 0 = the mutation (and what it answered) is dropped as soon as it settles. */
  gcTime?: number,
  options: DeskWriteConfig = {},
) {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation(deskWriteOptions(api, qc, method, extra, gcTime, options));
}

// --- reads ------------------------------------------------------------------------------------
/**
 * Today's board; polls while mounted so arrivals from the gate and the app show up.
 * `branchScopeId` narrows it to the desk's branch (`useDeskBranch`).
 */
/**
 * The reception screen's read (L-C1; `frontDesk.receptionScreen`, not_found while off). No person
 * on it. Refreshed every 30 seconds while the screen is shown.
 */
export const useReceptionScreen = (branchScopeId?: Id<"scope"> | null, enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: ["frontDesk", "receptionScreen", branchScopeId ?? "all"] as const,
    queryFn: () => api.receptionScreen(branchScopeId ? { branchScopeId } : undefined),
    refetchInterval: 30_000,
    enabled,
    retry: false,
  });
};

export const useReceptionBoard = (
  date?: IsoDate,
  enabled = true,
  branchScopeId?: Id<"scope"> | null,
) => {
  const api = useApi();
  return useQuery({
    queryKey: frontDeskKeys.board(date, branchScopeId),
    queryFn: () =>
      api.receptionBoard(
        date || branchScopeId
          ? { ...(date ? { date } : {}), ...(branchScopeId ? { branchScopeId } : {}) }
          : undefined,
      ),
    refetchInterval: 20_000,
    enabled,
  });
};

const DEFAULT_BRANCH_KEY = "frontDesk.defaultBranch";
const KIOSK_SIGN_OUT_KEY = "frontDesk.kiosk.autoSignOutMinutes";

/**
 * The branch this member's desk opens on (`frontDesk.defaultBranch`, spec 057 V.28) and the
 * picker's save. `nodes` is the selectable part of the scope tree (`useActiveScope().selectable`):
 * a saved branch outside it never selects. With fewer than two branches `branch` is null — no
 * picker and no filter. `ready` is false until the saved choice is known, so the board is
 * not fetched for the wrong branch first.
 */
export function useDeskBranch(
  nodes: readonly { id: string; type: string; name: string; path: string; status?: string }[],
  enabled = true,
) {
  const branches = useMemo(() => deskBranches(nodes), [nodes]);
  const choosing = enabled && branches.length > 1;
  const set = useEffectiveSettings(choosing ? "user" : null);
  const save = useSaveSetting();
  // The pick shows at once; the saved value takes over when the settings refetch lands.
  const [picked, setPicked] = useState<string | null>(null);
  const entry = set.data?.entries.find((e) => e.key === DEFAULT_BRANCH_KEY);
  const branch = resolveDeskBranch(picked ?? entry?.value, branches);
  const choose = (id: string, onError?: (e: unknown) => void) => {
    if (!branches.some((b) => b.id === id) || id === branch?.id) return;
    setPicked(id);
    save.mutate(
      { scope: "user", key: DEFAULT_BRANCH_KEY, value: id, expectedVersion: entry?.rowVersion },
      {
        onError: (e) => {
          setPicked(null);
          onError?.(e);
        },
      },
    );
  };
  return {
    branches,
    branch,
    branchId: (branch?.id ?? null) as Id<"scope"> | null,
    ready: !choosing || !set.isPending,
    choose,
    saving: save.isPending,
  };
}

/**
 * Minutes an unused shared desk / kiosk session lasts (`frontDesk.kiosk.autoSignOutMinutes`):
 * the desk branch's value when it overrides the academy's, else the academy's, else 15.
 */
export function useKioskAutoSignOutMinutes(branchId: string | null, enabled = true): number {
  const node = useEffectiveSettings(enabled && branchId ? `node:${branchId}` : null);
  const base = useEffectiveSettings(enabled ? "user" : null);
  const at = (s: typeof base) => s.data?.entries.find((e) => e.key === KIOSK_SIGN_OUT_KEY)?.value;
  return kioskAutoSignOutMinutes(at(node) ?? at(base));
}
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
/**
 * The check-in station's board: counts and expected ids, never names (review M2). Polls while
 * mounted so gate and app arrivals show up. The tenant and scope are the session's.
 */
export const useStationBoard = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: frontDeskKeys.stationBoard,
    queryFn: () => api.stationBoard(),
    refetchInterval: 20_000,
    enabled,
  });
};
/**
 * The station's search: exact first name + last initial ("Sam K"); idle until the query has both
 * (review H3). Nothing is kept once the screen is left (`gcTime: 0`).
 */
export const useStationLookup = (q: string) => {
  const api = useApi();
  const query = q.trim();
  return useQuery({
    queryKey: frontDeskKeys.stationLookup(query),
    queryFn: () => api.stationLookup({ q: query }),
    enabled: parseStationQuery(query) !== null,
    placeholderData: keepPreviousData,
    staleTime: 15_000,
    gcTime: 0,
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
export const useApprovals = (kind?: ApprovalKind, enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: frontDeskKeys.approvals(kind),
    queryFn: () => api.approvals(kind ? { kind } : undefined),
    enabled,
  });
};

/** The caller's till (open, or waiting for a variance review). */
export const useTillState = (enabled = true) => {
  const api = useApi();
  return useQuery({ queryKey: frontDeskKeys.till, queryFn: () => api.tillState(), enabled });
};
/** End of day / Z-report for `date` (default today). */
export const useTillDay = (date?: IsoDate, enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: frontDeskKeys.tillDay(date),
    queryFn: () => api.tillDay(date ? { date } : undefined),
    placeholderData: keepPreviousData,
    enabled,
  });
};
export const useTillReceipt = (movementId: string | null) => {
  const api = useApi();
  return useQuery({
    queryKey: frontDeskKeys.receipt(movementId ?? ""),
    queryFn: () => api.tillReceipt({ movementId: movementId! }),
    enabled: !!movementId,
  });
};

/** The academy's active check-in gates (the staff phone's gate picker). */
export const useCheckInGates = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: frontDeskKeys.gates,
    queryFn: () => api.checkInGates(),
    staleTime: 5 * 60_000,
    enabled,
  });
};

// --- writes -----------------------------------------------------------------------------------
export const useDeskCheckIn = (options?: DeskWriteOptions) =>
  useDeskWrite("deskCheckIn", ["safety", "coachToday", "event"], undefined, options);
/** A band / QR read at a gate (NFC or camera on the staff phone). */
export const useGateCheckIn = (options?: DeskWriteOptions) =>
  useDeskWrite("gateCheckIn", ["safety", "coachToday", "event", "attendance"], undefined, options);
/** A check-in at the station: the answer is a short label and counts, not the roster. */
export const useStationCheckIn = (options?: DeskWriteOptions) =>
  useDeskWrite("stationCheckIn", ["safety", "coachToday", "event"], 0, options);
// A pickup's answer names the child and the collector: keep it in memory no longer than it is shown.
export const useDeskVerifyPickup = () =>
  useDeskWrite("deskVerifyPickup", ["safety"], 0, { networkMode: "always" });
// The pickup release above is always "always" (F40), so it takes no option a screen could weaken.
export const useCheckInVisitor = (options?: DeskWriteOptions) =>
  useDeskWrite("checkInVisitor", [], undefined, options);
export const useCheckOutVisitor = (options?: DeskWriteOptions) =>
  useDeskWrite("checkOutVisitor", [], undefined, options);
export const useAssignVisitorEscort = (options?: DeskWriteOptions) =>
  useDeskWrite("assignVisitorEscort", [], undefined, options);
export const useSellDayPass = () => useDeskWrite("sellDayPass", ["admin", "commerce", "invoices"]);
export const useRedeemDayPass = () => useDeskWrite("redeemDayPass");
export const useOpenTill = () => useDeskWrite("openTill");
export const useRecordTillMovement = () => useDeskWrite("recordTillMovement");
/** Settles an order on the caller's open till — commerce's order + invoice reads change too. */
export const useTakeTillPayment = () =>
  useDeskWrite(
    "takeTillPayment",
    ["admin", "commerce", "invoices", "invoice", "finance"],
    undefined,
    { money: true },
  );
export const useCloseTill = () => useDeskWrite("closeTill");
export const useReviewTill = () => useDeskWrite("reviewTill");
/** Decisions land in the owning modules: refresh their reads too. */
export const useDecideApprovals = () =>
  useDeskWrite("decideApprovals", ["admin", "athlete", "commerce", "family", "team", "myTeams"]);
