import type { RequestsQuery } from "../../contracts/requests";
import { useOversightRead, useOversightWrite } from "./hooks";

/** What a request changes: its list, the rail's badge, its academy's page and drawers. */
const AFFECTED = ["requests", "session", "academies", "entities"] as const;

/** Named record requests in reach, with the counts of each tab. */
export const useRequests = (query: RequestsQuery = {}) =>
  useOversightRead("requests", "listRequests", query, { keepPrevious: true });

/** What a new request may ask for: kinds, legal bases, days, approvers. */
export const useRequestOptions = (enabled = true) =>
  useOversightRead("requests", "getRequestOptions", undefined, { enabled });

export const useCreateRequest = () => useOversightWrite("createRequest", AFFECTED);
/** An approval asks the academy: its own side (`academySide`) now has the request waiting. */
export const useApproveRequest = () =>
  useOversightWrite("approveRequest", [...AFFECTED, "academySide", "access"]);
export const useDeclineRequest = () => useOversightWrite("declineRequest", AFFECTED);
/** After a refusal: close the request, or record that an order is served outside Oversight. */
export const useCloseRequest = () =>
  useOversightWrite("closeRequest", [...AFFECTED, "academy_record"]);

/**
 * The shared record of a request. A named record is never kept by the client: it leaves the
 * cache the moment its screen closes (`gcTime: 0`), and it is not asked again behind the
 * reader's back, because every ask is an opening that is logged.
 */
export const useRequestView = (requestId: string | null) =>
  useOversightRead(
    "request-view",
    "getRequestView",
    { requestId: requestId ?? "" },
    { enabled: requestId !== null, gcTime: 0, staleTime: Number.POSITIVE_INFINITY },
  );

/** The openings of a request, newest first. */
export const useRequestOpenings = (requestId: string | null) =>
  useOversightRead(
    "requests",
    "listRequestOpenings",
    { requestId: requestId ?? "" },
    { enabled: requestId !== null },
  );

/**
 * Opens the shared record as the write it is (`openRequestView`): the opening is logged once per
 * intent. The answer is a named record and is withheld from the mutation cache (`gcTime: 0`,
 * `WITHHELD_CALLS`): take it in `mutate`'s `onSuccess`, from `mutateAsync` or from `data`, which
 * goes with `reset()` and with the screen; never put it in a cache or another state. The log of
 * openings and the audit log are asked again.
 */
export const useOpenRequestView = () =>
  useOversightWrite("openRequestView", ["requests", "audit", "academy_record"]);
