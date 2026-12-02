import type { AppealEffectQuery } from "../../contracts/appeals";
import { useOversightRead, useOversightWrite } from "./hooks";

/** The appeal of a case: grounds, documents, committee, hearing and decision. */
export const useAppeal = (caseId: string | null) =>
  useOversightRead("cases", "getAppeal", { caseId: caseId ?? "" }, { enabled: caseId !== null });

/** What a decision would change, before it is recorded. Kept off until the form asks. */
export const useAppealEffect = (query: AppealEffectQuery | null) =>
  useOversightRead("cases", "getAppealEffect", query ?? { caseId: "", outcome: "uphold" }, {
    enabled: query !== null,
    keepPrevious: true,
  });

/** Everything an appeal changes: the case, the counts, the academy's page and the register. */
const REFRESH = [
  "cases",
  "session",
  "overview",
  "academies",
  "entities",
  "map",
  "register",
] as const;

export const useFileAppeal = () => useOversightWrite("fileAppeal", REFRESH);
export const useScheduleAppealHearing = () => useOversightWrite("scheduleAppealHearing", REFRESH);
export const useDecideLateAppeal = () => useOversightWrite("decideLateAppeal", REFRESH);
export const useProposeAppealDecision = () => useOversightWrite("proposeAppealDecision", REFRESH);
export const useConfirmAppealDecision = () => useOversightWrite("confirmAppealDecision", REFRESH);

/** The authority's enforcement ladder, its windows and limits, and a live example. */
export const useEnforcementLadder = () => useOversightRead("cases", "getEnforcementLadder");
