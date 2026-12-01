import type {
  GetChecklistPackQuery,
  ListChecklistModulesQuery,
  ListChecklistPacksQuery,
  VisitPackProposalQuery,
} from "../../contracts/checklist-packs";
import type {
  CheckPlaceInput,
  ListBoundDevicesQuery,
  ListVisitExceptionsQuery,
  VisitExceptionCountsQuery,
} from "../../contracts/presence";
import type {
  ListVisitReviewsQuery,
  ListVisitTimesQuery,
  InspectorTimesQuery,
} from "../../contracts/visit-mode";
import { useOversightInfiniteList, useOversightRead, useOversightWrite } from "./hooks";

/*
 * The inspection spine: checklist packs, the pack a visit pins, typed answers, the proof of presence,
 * visit mode, the handshake, mystery visits and the office's review of visits. A visit's writes change
 * what the calendar, the academy's page and the inspector's day show, so those reads are asked again;
 * the office's lists (exceptions, reviews) are asked again by anything that adds to them.
 */

const VISIT = ["inspections"] as const;
const OFFICE = ["inspections"] as const;
const WITH_ACADEMY = ["inspections", "academySide"] as const;

/* ---- Checklist packs ------------------------------------------------------------------------ */

export const useChecklistPacks = (query: ListChecklistPacksQuery = {}) =>
  useOversightRead("inspections", "listChecklistPacks", query);

export const useChecklistPack = (query: GetChecklistPackQuery | null) =>
  useOversightRead("inspections", "getChecklistPack", query ?? { packId: "" }, {
    enabled: query !== null,
  });

export const useChecklistModules = (query: ListChecklistModulesQuery = {}) =>
  useOversightRead("inspections", "listChecklistModules", query);

export const useChecklistDiff = (query: { packId: string; from: number; to: number } | null) =>
  useOversightRead("inspections", "getChecklistDiff", query ?? { packId: "", from: 0, to: 0 }, {
    enabled: query !== null,
  });

/** The pack proposed for an academy's branch and a kind of visit; `null` until all three are chosen. */
export const useVisitPackProposal = (query: VisitPackProposalQuery | null) =>
  useOversightRead(
    "inspections",
    "getVisitPackProposal",
    query ?? { academyId: "", branchId: "", kind: "routine" },
    { enabled: query !== null, keepPrevious: true },
  );

export const useVisitPack = (inspectionId: string | null) =>
  useOversightRead(
    "inspections",
    "getVisitPack",
    { inspectionId: inspectionId ?? "" },
    { enabled: inspectionId !== null },
  );

export const useDrawSample = () => useOversightWrite("drawSample", VISIT);

/* ---- Answers, evidence, the close ---------------------------------------------------------- */

export const useSubmitItemAnswer = () => useOversightWrite("submitItemAnswer", VISIT);
export const useAttachEvidence = () => useOversightWrite("attachEvidence", VISIT);

export const useVisitClosePreview = (inspectionId: string | null) =>
  useOversightRead(
    "inspections",
    "getVisitClosePreview",
    { inspectionId: inspectionId ?? "" },
    { enabled: inspectionId !== null },
  );

export const useAmendVisit = () => useOversightWrite("amendVisit", VISIT);

/* ---- Proof of presence and the ways through ------------------------------------------------ */

export const useIssuePresenceChallenge = () => useOversightWrite("issuePresenceChallenge", []);
export const useStampVisit = () => useOversightWrite("stampVisit", VISIT);
/** How far the inspector is from the place: a read of a position, kept for no longer than the screen needs it. */
export const useCheckPlace = (query: CheckPlaceInput | null) =>
  useOversightRead(
    "inspections",
    "checkPlace",
    query ?? { inspectionId: "", place: { at: [0, 0], accuracyM: 0 } },
    { enabled: query !== null, keepPrevious: true, gcTime: 0 },
  );
export const useConfirmPlaceByCode = () => useOversightWrite("confirmPlaceByCode", VISIT);
export const useProposeVisitPlace = () => useOversightWrite("proposeVisitPlace", OFFICE);
export const useDecideVisitPlace = () => useOversightWrite("decideVisitPlace", OFFICE);
export const useRecordAttemptedVisit = () => useOversightWrite("recordAttemptedVisit", OFFICE);
export const useReportVisitException = () => useOversightWrite("reportVisitException", OFFICE);
export const useDecideVisitException = () => useOversightWrite("decideVisitException", OFFICE);
export const useCannotMakeVisit = () => useOversightWrite("cannotMakeVisit", OFFICE);
export const useDeclareConflict = () => useOversightWrite("declareConflict", OFFICE);
export const useRequestSupervisorApproval = () =>
  useOversightWrite("requestSupervisorApproval", OFFICE);
export const useApproveVisitStart = () => useOversightWrite("approveVisitStart", OFFICE);
export const useRescheduleVisit = () => useOversightWrite("rescheduleVisit", OFFICE);

/** The exceptions and decisions waiting for the office, a cursor page at a time. */
export const useVisitExceptions = (query: Omit<ListVisitExceptionsQuery, "cursor"> = {}) =>
  useOversightInfiniteList("inspections", "listVisitExceptions", query);

/** The exceptions counted by kind (and the starts off site) over a period, for the reports and the inbox. */
export const useVisitExceptionCounts = (query: VisitExceptionCountsQuery = {}, enabled = true) =>
  useOversightRead("inspections", "getVisitExceptionCounts", query, { enabled });

/* ---- Bound devices -------------------------------------------------------------------------- */

export const useBoundDevices = (query: ListBoundDevicesQuery = {}) =>
  useOversightRead("session", "listBoundDevices", query);
export const useBeginDeviceBinding = () => useOversightWrite("beginDeviceBinding", ["session"]);
export const useCompleteDeviceBinding = () =>
  useOversightWrite("completeDeviceBinding", ["session"]);
export const useRequestRebind = () => useOversightWrite("requestRebind", ["session"]);
export const useApproveRebind = () => useOversightWrite("approveRebind", ["session"]);

/* ---- Visit mode, time, incidents ------------------------------------------------------------ */

export const useRecordVisitEvents = () => useOversightWrite("recordVisitEvents", []);
export const usePauseVisit = () => useOversightWrite("pauseVisit", VISIT);
export const useResumeVisit = () => useOversightWrite("resumeVisit", VISIT);
export const useRequestHelp = () => useOversightWrite("requestHelp", OFFICE);
export const useReportIncident = () => useOversightWrite("reportIncident", OFFICE);

export const useVisitTimeline = (inspectionId: string | null) =>
  useOversightRead(
    "inspections",
    "getVisitTimeline",
    { inspectionId: inspectionId ?? "" },
    { enabled: inspectionId !== null },
  );

/** The inspector's own time on site; polled by the visit screen while it is open. */
export const useVisitTime = (inspectionId: string | null, refetchInterval?: number) =>
  useOversightRead(
    "inspections",
    "getVisitTime",
    { inspectionId: inspectionId ?? "" },
    { enabled: inspectionId !== null, refetchInterval },
  );

export const usePackTimings = () => useOversightRead("inspections", "getPackTimings");

/** The office's review of time on site: visits against the usual time of their pack, a cursor page at a time. */
export const useVisitTimes = (query: Omit<ListVisitTimesQuery, "cursor"> = {}) =>
  useOversightInfiniteList("inspections", "listVisitTimes", query);

/** The same by inspector over a period. */
export const useInspectorTimes = (query: InspectorTimesQuery = {}, enabled = true) =>
  useOversightRead("inspections", "getInspectorTimes", query, { enabled });

/* ---- Rules, reviews ------------------------------------------------------------------------- */

export const useVisitRules = () => useOversightRead("settings", "getVisitRules");
export const useSaveVisitRules = () =>
  useOversightWrite("saveVisitRules", ["settings", "inspections"]);

/** Closed visits to review, a cursor page at a time. */
export const useVisitReviews = (query: Omit<ListVisitReviewsQuery, "cursor"> = {}) =>
  useOversightInfiniteList("inspections", "listVisitReviews", query);
export const useDecideVisitReview = () => useOversightWrite("decideVisitReview", OFFICE);

/* ---- Handshake and the receipt -------------------------------------------------------------- */

export const useBeginHandshake = () => useOversightWrite("beginHandshake", []);
export const useSkipHandshake = () => useOversightWrite("skipHandshake", VISIT);
export const useLookupHandshake = () => useOversightWrite("lookupHandshake", []);
export const useConfirmHandshake = () => useOversightWrite("confirmHandshake", WITH_ACADEMY);
export const useRefuseHandshake = () => useOversightWrite("refuseHandshake", WITH_ACADEMY);
export const useRequestPublicHandshakeCode = () =>
  useOversightWrite("requestPublicHandshakeCode", []);
export const useCompletePublicHandshake = () => useOversightWrite("completePublicHandshake", []);

export const useVisitReceipt = (visitId: string | null) =>
  useOversightRead(
    "academySide",
    "getVisitReceipt",
    { visitId: visitId ?? "" },
    { enabled: visitId !== null },
  );
export const useSignReceived = () => useOversightWrite("signReceived", WITH_ACADEMY);

/* ---- Mystery visits ------------------------------------------------------------------------- */

export const useMysteryScenarios = (enabled = true) =>
  useOversightRead("inspections", "listMysteryScenarios", undefined, { enabled });
export const useMysteryVisits = (enabled = true) =>
  useOversightRead("inspections", "listMysteryVisits", undefined, { enabled });
export const usePlanMysteryVisit = () => useOversightWrite("planMysteryVisit", OFFICE);
export const useSubmitMysteryChecklist = () => useOversightWrite("submitMysteryChecklist", OFFICE);
export const useExtendMysteryChecklist = () => useOversightWrite("extendMysteryChecklist", OFFICE);
export const useRevealMystery = () => useOversightWrite("revealMystery", WITH_ACADEMY);
export const useMysteryReveal = () => useOversightRead("academySide", "getMysteryReveal");
