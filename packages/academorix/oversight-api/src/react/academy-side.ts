import { useQuery } from "@tanstack/react-query";

import { useOversightApi } from "./context";
import { oversightKey, useDemoWrite, useOversightRead, useOversightWrite } from "./hooks";

/*
 * ACADEMY SIDE (boards AcRequirements, AcWhatWeShare, AcInspectionVisit, AcFinding, AcRequest,
 * AcBadge, AcLinkAccept). The sample pages signed in as a sample academy owner. A write that
 * changes what the officials see also asks their domains again.
 */

const OFFICIALS_SEE = ["requests", "inspections", "academies", "session", "evidence"] as const;

export const useAcademySide = () => useOversightRead("academySide", "getAcademySide");

export const useAcademyRequirements = () =>
  useOversightRead("academySide", "getAcademyRequirements");
export const useAcademyRequirement = (id: string | null) =>
  useOversightRead(
    "academySide",
    "getAcademyRequirement",
    { requirementId: id ?? "" },
    { enabled: id !== null },
  );
export const useSendAcademyRequirement = () =>
  useOversightWrite("sendAcademyRequirement", ["academySide"]);

export const useAuthorityLinks = () => useOversightRead("academySide", "getAuthorityLinks");
export const useAcceptAuthorityLink = () =>
  useOversightWrite("acceptAuthorityLink", ["academySide", "onboarding"]);
export const useDeclineAuthorityLink = () =>
  useOversightWrite("declineAuthorityLink", ["academySide"]);

export const useWhatWeShare = (linkId?: string) =>
  useOversightRead("academySide", "getWhatWeShare", linkId ? { linkId } : undefined);
export const useStopSharing = () => useOversightWrite("stopSharing", ["academySide"]);

export const useAcademyVisits = () => useOversightRead("academySide", "getAcademyVisits");
/**
 * The assigned inspector of a visit with their approved photo, signed for this read (ACA-1479). The link
 * is short-lived and the page keeps nothing: never cached after the screen closes (`gcTime` 0).
 */
export const useVisitInspectorPhoto = (visitId: string | null) =>
  useOversightRead(
    "academySide",
    "getVisitInspectorPhoto",
    { visitId: visitId ?? "" },
    {
      enabled: visitId !== null,
      gcTime: 0,
      staleTime: 0,
    },
  );
export const useConfirmVisit = () => useOversightWrite("confirmVisit", ["academySide"]);
export const useAskToMoveVisit = () => useOversightWrite("askToMoveVisit", ["academySide"]);
export const useAddVisitTask = () => useOversightWrite("addVisitTask", ["academySide"]);
export const useSetVisitTask = () => useOversightWrite("setVisitTask", ["academySide"]);

export const useAcademyFindings = () => useOversightRead("academySide", "getAcademyFindings");
export const useAcademyFinding = (id: string | null) =>
  useOversightRead(
    "academySide",
    "getAcademyFinding",
    { findingId: id ?? "" },
    { enabled: id !== null },
  );
/** A reply moves the officials' corrective action to replied. */
export const useReplyToFinding = () =>
  useOversightWrite("replyToFinding", ["academySide", "inspections", "overview"]);

export const useAcademyRequests = () => useOversightRead("academySide", "getAcademyRequests");
export const useAcademyRequest = (id: string | null) =>
  useOversightRead(
    "academySide",
    "getAcademyRequest",
    { requestId: id ?? "" },
    { enabled: id !== null, gcTime: 0 },
  );
const ANSWERS = ["academySide", ...OFFICIALS_SEE] as const;
export const useShareRequest = () => useOversightWrite("shareRequest", ANSWERS);
export const useRefuseRequest = () => useOversightWrite("refuseRequest", ANSWERS);
export const useAskRequestQuestion = () => useOversightWrite("askRequestQuestion", ["academySide"]);
export const useWithdrawRequestShare = () => useOversightWrite("withdrawRequestShare", ANSWERS);

export const useAcademyBadge = () => useOversightRead("academySide", "getAcademyBadge");
export const useSaveAcademyBadge = () => useOversightWrite("saveAcademyBadge", ["academySide"]);

/** The people the academy's side can be signed in as: the demo's (a real server has a sign-in). */
export function useAcademyViewers() {
  const api = useOversightApi();
  const demo = api.demo;
  const viewers = useQuery({
    queryKey: oversightKey("demo", "listAcademyViewers"),
    queryFn: () => demo!.listAcademyViewers(),
    enabled: demo !== null,
  });
  const signIn = useDemoWrite<{ academyId: string; role: "owner" | "admin" }>((input) =>
    demo ? demo.signInAsAcademy(input) : Promise.reject(new Error("No demo extension.")),
  );
  return { available: demo !== null, viewers: viewers.data ?? [], signIn };
}
