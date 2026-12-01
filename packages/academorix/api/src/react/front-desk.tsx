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
import { endpointKeys } from "../generated/query-keys";
import {
  useApprovalsFor,
  useDayPassesFor,
  useDayPassVenuesFor,
  useReceptionBoardFor,
  useTillDayFor,
  useTillReceiptFor,
  useVisitorLogFor,
  useWalkInLookupFor,
} from "../generated/hooks/front-desk";
import { useApi } from "./api-context";
import { idempotentWriteOptions } from "./idempotent-write";
import { refreshReportsAfterMoney } from "./reports-refresh";
import { useEffectiveSettings, useSaveSetting } from "./settings-fw";

/*
 * Front desk (M9) hooks. Reads sit under "frontDesk"; a desk write refreshes the desk plus
 * the modules it wrote through — safety's timeline for check-in / pickup, commerce's orders
 * for a day pass, and every owning module for an approval decision.
 *
 * Generated (ACA-183): eleven reads and twelve writes come from `generated/hooks/front-desk.ts`
 * (`pnpm gen:hooks`; resource "frontDesk" in services/endpoints.json, the "front-desk" domain of
 * hooks.config.json). Each read is keyed ["frontDesk", <name>, params]; a write refreshes
 * "frontDesk" and the audit log plus the modules it wrote through, as before, and takes the same
 * `networkMode` option. This file keeps the names and arguments screens import (a date and a branch
 * stay separate arguments behind a one-line wrapper).
 *
 * Stays here, with its reason:
 *   - `useStationLookup`: a POST read, and nothing it finds is kept once the screen is left
 *     (`gcTime: 0`, the answer names children).
 *   - `useStationCheckIn`, `useDeskVerifyPickup`: the answer names the child and the collector, so
 *     the mutation is dropped from memory as it settles (`gcTime: 0`); a pickup release is always
 *     `networkMode: "always"`.
 *   - `useTakeTillPayment`: a money write, after which the reports are looked at again as the
 *     projection catches up (`refreshReportsAfterMoney`).
 *   - `useDeskBranch`, `useKioskAutoSignOutMinutes`: settings at a target scope, no endpoint of the desk.
 */

export {
  useAssignVisitorEscortMutation as useAssignVisitorEscort,
  useCheckInGates,
  useCheckInVisitorMutation as useCheckInVisitor,
  useCheckOutVisitorMutation as useCheckOutVisitor,
  useCloseTillMutation as useCloseTill,
  useDecideApprovalsMutation as useDecideApprovals,
  useDeskCheckInMutation as useDeskCheckIn,
  useGateCheckInMutation as useGateCheckIn,
  useOpenTillMutation as useOpenTill,
  useRecordTillMovementMutation as useRecordTillMovement,
  useRedeemDayPassMutation as useRedeemDayPass,
  useReviewTillMutation as useReviewTill,
  useSellDayPassMutation as useSellDayPass,
  useStationBoard,
  useTillState,
} from "../generated/hooks/front-desk";

/**
 * Today's board; polls while mounted so arrivals from the gate and the app show up.
 * `branchScopeId` narrows it to the desk's branch (`useDeskBranch`).
 */
export const useReceptionBoard = (
  date?: IsoDate,
  enabled = true,
  branchScopeId?: Id<"scope"> | null,
) =>
  useReceptionBoardFor(
    date || branchScopeId
      ? { ...(date ? { date } : {}), ...(branchScopeId ? { branchScopeId } : {}) }
      : undefined,
    enabled,
  );

/** Walk-in search; idle under 2 characters. */
export const useWalkInLookup = (q: string) => {
  const query = q.trim();
  return useWalkInLookupFor(query.length >= 2 ? { q: query } : null);
};
export const useVisitorLog = (date?: IsoDate) => useVisitorLogFor(date ? { date } : undefined);
export const useDayPassVenues = (date?: IsoDate) =>
  useDayPassVenuesFor(date ? { date } : undefined);
export const useDayPasses = (date?: IsoDate) => useDayPassesFor(date ? { date } : undefined);
export const useApprovals = (kind?: ApprovalKind, enabled = true) =>
  useApprovalsFor(kind ? { kind } : undefined, enabled);

/** End of day / Z-report for `date` (default today). */
export const useTillDay = (date?: IsoDate, enabled = true) =>
  useTillDayFor(date ? { date } : undefined, enabled);
export const useTillReceipt = (movementId: string | null) =>
  useTillReceiptFor(movementId ? { movementId } : null);

export const frontDeskKeys = {
  board: (date?: IsoDate, branchScopeId?: string | null) =>
    endpointKeys.frontDesk.receptionBoardFor({
      ...(date ? { date } : {}),
      ...(branchScopeId ? { branchScopeId } : {}),
    }),
  lookup: (q: string) => endpointKeys.frontDesk.walkInLookupFor({ q }),
  stationBoard: endpointKeys.frontDesk.stationBoard(),
  stationLookup: (q: string) => ["frontDesk", "stationLookup", q] as const,
  visitors: (date?: IsoDate) => endpointKeys.frontDesk.visitorLogFor(date ? { date } : {}),
  venues: (date?: IsoDate) => endpointKeys.frontDesk.dayPassVenuesFor(date ? { date } : {}),
  passes: (date?: IsoDate) => endpointKeys.frontDesk.dayPassesFor(date ? { date } : {}),
  approvals: (kind?: ApprovalKind) => endpointKeys.frontDesk.approvalsFor(kind ? { kind } : {}),
  till: endpointKeys.frontDesk.tillState(),
  tillDay: (date?: IsoDate) => endpointKeys.frontDesk.tillDayFor(date ? { date } : {}),
  receipt: (id: string) => endpointKeys.frontDesk.tillReceiptFor({ movementId: id }),
  gates: endpointKeys.frontDesk.checkInGates(),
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
/** A check-in at the station: the answer is a short label and counts, not the roster. */
export const useStationCheckIn = (options?: DeskWriteOptions) =>
  useDeskWrite("stationCheckIn", ["safety", "coachToday", "event"], 0, options);
// A pickup's answer names the child and the collector: keep it in memory no longer than it is shown.
export const useDeskVerifyPickup = () =>
  useDeskWrite("deskVerifyPickup", ["safety"], 0, { networkMode: "always" });
/** Settles an order on the caller's open till — commerce's order + invoice reads change too. */
export const useTakeTillPayment = () =>
  useDeskWrite(
    "takeTillPayment",
    ["admin", "commerce", "invoices", "invoice", "finance"],
    undefined,
    { money: true },
  );
