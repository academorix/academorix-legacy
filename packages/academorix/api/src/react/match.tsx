import type { EndpointSpec } from "../endpoint-registry";
import type { MatchApi } from "../match";
import { useEndpointMutation, useEndpointQuery } from "./endpoint-hooks";

/*
 * Match Day hooks (plan ai-full-scope §16). Reads are keyed by resource (`matchLog`, `matchLive`,
 * `matchReports`) and refresh from the live feed's `match` notices (live.tsx). Every endpoint
 * answers not_found while its flag is off: treat that as "not available here" and hide the entry.
 * The coach's offline queue (ids only) lives in the app (`@academorix/domain` offline-queue.ts);
 * `useSyncMatchEvents` sends a batch and the answer's `accepted` ids leave the queue.
 */

type In<K extends keyof MatchApi> = Parameters<MatchApi[K]>[0];

const log: EndpointSpec = { resource: "matchLog", op: "get", method: "GET", params: ["fixtureId"] };
const live: EndpointSpec = {
  resource: "matchLive",
  op: "get",
  method: "GET",
  params: ["fixtureId"],
};
const reports: EndpointSpec = {
  resource: "matchReports",
  op: "list",
  method: "GET",
  params: ["fixtureId"],
};
const logWrite = (op: "action" | "update"): EndpointSpec => ({
  resource: "matchLog",
  op,
  method: "POST",
  invalidates: ["matchLog", "matchLive", "competition"],
});
const reportWrite: EndpointSpec = {
  resource: "matchReports",
  op: "action",
  method: "POST",
  invalidates: ["matchReports"],
};

/** The fixture's match log (the team's staff and scorers). */
export const useMatchEventLog = (fixtureId: string | null, enabled = true) =>
  useEndpointQuery(
    log,
    { fixtureId: fixtureId ?? "" },
    (api, p) => api.matchEventLog(p.fixtureId),
    {
      enabled: enabled && !!fixtureId,
    },
  );

/** The role-shaped live view (staff full; families score, minute, own child; medical injuries). */
export const useMatchLive = (fixtureId: string | null, enabled = true) =>
  useEndpointQuery(live, { fixtureId: fixtureId ?? "" }, (api, p) => api.matchLive(p.fixtureId), {
    enabled: enabled && !!fixtureId,
  });

/** Send queued taps (idempotent per clientEventId); drop `accepted` ids from the device queue. */
export const useSyncMatchEvents = () =>
  useEndpointMutation(logWrite("action"), (api, input: In<"syncMatchEvents">) =>
    api.syncMatchEvents(input),
  );

/** Void a mistaken tap (the score follows). */
export const useVoidMatchEvent = () =>
  useEndpointMutation(logWrite("action"), (api, input: In<"voidMatchEvent">) =>
    api.voidMatchEvent(input),
  );

/** Full time into the result, once (`version` from the log; `aborted` means reload). */
export const useConfirmFullTime = () =>
  useEndpointMutation(logWrite("update"), (api, input: In<"confirmFullTime">) =>
    api.confirmFullTime(input),
  );

/** Staff: a fixture's drafts, or (no fixture) the approval queue; families: approved reports. */
export const useMatchReports = (fixtureId: string | null, enabled = true) =>
  useEndpointQuery(
    reports,
    { fixtureId: fixtureId ?? "" },
    (api, p) => api.matchReports(p.fixtureId ? { fixtureId: p.fixtureId } : {}),
    { enabled },
  );

/** After the confirmed full time: draft the per-role reports (AI; the team's coaches). */
export const useGenerateMatchReports = () =>
  useEndpointMutation(reportWrite, (api, input: In<"generateMatchReports">) =>
    api.generateMatchReports(input),
  );

/** Approve a report (optionally edited): families see it and get a push without a child's name. */
export const useApproveMatchReport = () =>
  useEndpointMutation(reportWrite, (api, input: In<"approveMatchReport">) =>
    api.approveMatchReport(input),
  );

export const useDiscardMatchReport = () =>
  useEndpointMutation(reportWrite, (api, input: In<"discardMatchReport">) =>
    api.discardMatchReport(input),
  );
