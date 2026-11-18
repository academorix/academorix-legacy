import type {
  ListVisitExceptionsQuery,
  VisitException,
  VisitExceptionDecision,
  VisitExceptionKind,
} from "@academorix/oversight-api";
import { VISIT_EXCEPTION_KINDS } from "@academorix/oversight-api";
import { decisionNeedsReason } from "@academorix/oversight-api/checklist";

/*
 * The exceptions inbox as pure rules (no React: the node test runs this file as it is): which decision each kind of
 * exception takes and with which call, whether the decision needs a reason, and the query a view of the inbox asks.
 * Who may decide is the server's (`VisitException.canDecide`: the capability the kind needs, and never one's own);
 * nothing here works it out again.
 */

export type InboxState = "open" | "decided" | "all";
export const INBOX_STATES: readonly InboxState[] = ["open", "decided", "all"];

export interface InboxView {
  state: InboxState;
  kind: VisitExceptionKind | null;
}

/** The view an address names: an unknown state is the open ones, an unknown kind is every kind. */
export function inboxViewOf(params: { state: string | null; kind: string | null }): InboxView {
  const state = INBOX_STATES.find((s) => s === params.state) ?? "open";
  const kind = VISIT_EXCEPTION_KINDS.find((k) => k === params.kind) ?? null;
  return { state, kind };
}

/** The query of a view (the cursor is the hook's). */
export function inboxQuery(view: InboxView): Omit<ListVisitExceptionsQuery, "cursor" | "limit"> {
  return {
    ...(view.state !== "all" ? { state: view.state } : {}),
    ...(view.kind ? { kind: view.kind } : {}),
  };
}

/**
 * How an exception is decided. Three calls decide the nine kinds:
 *   place     `decideVisitPlace` (the proposal), accept or reject; the reason is optional
 *   start     `approveVisitStart`: a one-time code and a reason (required), step-up `approval`; there is no refusal,
 *             an approval not given stays open
 *   exception `decideVisitException` with the decisions the kind takes
 */
export type DecideWay =
  | { call: "place"; decisions: readonly ["accept", "reject"] }
  | { call: "start" }
  | { call: "exception"; decisions: readonly VisitExceptionDecision[] };

export function decideWayOf(kind: VisitExceptionKind): DecideWay {
  switch (kind) {
    case "place_proposal":
      return { call: "place", decisions: ["accept", "reject"] };
    case "start_approval":
      return { call: "start" };
    case "appears_permanently_closed":
      return { call: "exception", decisions: ["confirm", "dismiss"] };
    case "incident_measure":
      return { call: "exception", decisions: ["confirm", "lift"] };
    default:
      return { call: "exception", decisions: ["acknowledge"] };
  }
}

/**
 * Whether this decision needs a reason typed (10 to 500 characters): the contract's rule (`decisionNeedsReason`, the
 * server enforces it too). Others take one, never forced.
 */
export function reasonRequired(kind: VisitExceptionKind, decision?: string | null): boolean {
  return decisionNeedsReason(kind, decision ?? undefined);
}

/** What an immediate measure is waiting for, from its details (the first confirmation starts it, a second person confirms it). */
export function measureStage(
  e: Pick<VisitException, "kind" | "state" | "detail">,
): "first" | "second" | null {
  if (e.kind !== "incident_measure" || e.state !== "open") return null;
  return e.detail?.measureEndsAt ? "second" : "first";
}

/** The decisions a row may offer now: none for a row the caller may not decide or that is decided. */
export function rowDecision(
  e: Pick<VisitException, "kind" | "state" | "canDecide">,
): DecideWay | null {
  return e.state === "open" && e.canDecide ? decideWayOf(e.kind) : null;
}

/** The tone of a kind's chip: what needs the office's hand soonest is warned. */
export function kindTone(kind: VisitExceptionKind): "danger" | "warning" | "default" {
  switch (kind) {
    case "help_requested":
    case "incident_measure":
      return "danger";
    case "appears_permanently_closed":
    case "entry_refused":
    case "start_approval":
    case "place_proposal":
      return "warning";
    default:
      return "default";
  }
}
