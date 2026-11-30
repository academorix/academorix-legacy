import type { MyApprovalsQuery } from "../../contracts/mobile";
import { useOversightInfiniteList, useOversightRead, useOversightWrite } from "./hooks";

/*
 * The phone's calls (`contracts/mobile.ts`). `syncPull` has no hook: the app's sync engine calls it
 * through the client and keeps the answer in its own encrypted store, never in react-query's cache.
 */

/** The caller's day in one read (the official's home on the phone). */
export const useDayBrief = (enabled = true) =>
  useOversightRead("overview", "getDayBrief", undefined, { enabled });

/** The approvals waiting for the caller's decision, soonest to expire first, a cursor page at a time. */
export const useMyApprovalPages = (query: Omit<MyApprovalsQuery, "cursor"> = {}) =>
  useOversightInfiniteList("access", "listMyApprovals", query);

/** Registers this install for pushes; nothing a screen shows reads it again. */
export const useRegisterPushDevice = () => useOversightWrite("registerPushDevice", []);

/** Stops pushes to this install (before signing out). */
export const useUnregisterPushDevice = () => useOversightWrite("unregisterPushDevice", []);
