/*
 * What a permission-gated screen shows while the permission read cannot answer (ACA-2933,
 * incident W2). `useCan` answers from the tenancy snapshot; until that snapshot is in, it answers
 * false. Read alone, that false would tell a coach whose phone cannot reach the API "your role
 * can't use the desk", which is untrue and sends them to an admin instead of to Try again.
 *
 * So a gated screen first asks this model which of four states it is in:
 * - `allowed`: the snapshot answered yes. The screen renders.
 * - `denied`: a real answer said no (the snapshot answered no, or the read itself was refused:
 *   not allowed, signed out, not found, not available). The screen keeps its role message.
 * - `pending`: the read is still running. The shared loading skeleton.
 * - `unreachable`: no connection, a timeout or a server failure. The shared can't-reach state
 *   (components/ui/screen.tsx `QueryState`: its words, its illustration, Try again).
 *
 * Fail closed: only `allowed` shows content. Pure (no React or native import), so it is unit-tested.
 */

import { isNotAvailable } from "@academorix/api";

import { errorKind } from "./error-kind";

/** The four states a permission-gated screen can be in (see the file header). */
export type GateView = "allowed" | "denied" | "pending" | "unreachable";

/** The permission read as the tenancy context reports it. */
export interface GateRead {
  /** True once the tenancy snapshot (and so `useCan`) has answered. */
  ready: boolean;
  /** Why the snapshot failed to load; null or undefined while it loads or once it has. */
  error: unknown;
}

/**
 * Which state a gated screen shows. `allowed` is the screen's `useCan(...)` answer and is trusted
 * only once the read is `ready`; before that the screen is never `allowed` (fail closed).
 */
export function permissionGateView(read: GateRead, allowed: boolean, online: boolean): GateView {
  if (read.ready) return allowed ? "allowed" : "denied";
  if (read.error === undefined || read.error === null) return online ? "pending" : "unreachable";
  // Switched off or not built: a fact about this build, not a fault (never "Try again").
  if (isNotAvailable(read.error)) return "denied";
  const kind = errorKind(read.error, online);
  return kind === "forbidden" || kind === "notFound" ? "denied" : "unreachable";
}

/** True while the screen must show the shared loading or can't-reach state instead of itself. */
export const gateWaits = (view: GateView): boolean => view === "pending" || view === "unreachable";

/** The query-shaped object `QueryState` takes: no data, the read's error, and its retry. */
export interface GateQuery {
  data: undefined;
  isError: boolean;
  error: unknown;
  fetchStatus: "fetching" | "paused" | "idle";
  refetch: () => void;
}

const noRetry = () => undefined;

/**
 * The permission read as a query, so `QueryState` draws its loading skeleton for `pending` and its
 * can't-reach state (offline, or the server failure description, with Try again) for `unreachable`.
 */
export function gateQuery(read: GateRead, online: boolean, retry?: () => void): GateQuery {
  const failed = !read.ready && read.error !== undefined && read.error !== null;
  return {
    data: undefined,
    isError: failed,
    error: failed ? read.error : null,
    fetchStatus: !online ? "paused" : failed ? "idle" : "fetching",
    refetch: retry ?? noRetry,
  };
}
