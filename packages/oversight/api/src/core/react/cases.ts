import type { CasesQuery } from "../../contracts/cases";
import { useOversightRead, useOversightWrite } from "./hooks";

/** Cases in reach, with the figures of the head. */
export const useCases = (query: CasesQuery = {}) =>
  useOversightRead("cases", "listCases", query, { keepPrevious: true });

/** One case: its timeline, standard, legal reference and what may be done next. */
export const useCase = (caseId: string | null) =>
  useOversightRead("cases", "getCase", { caseId: caseId ?? "" }, { enabled: caseId !== null });

/**
 * Appends a step to a case. The rail's badge, the overview and the wall count cases, and the
 * academy's page and drawer show them, so all of them are asked again.
 */
export const useIssueCaseStep = () =>
  useOversightWrite("issueCaseStep", [
    "access",
    "cases",
    "session",
    "overview",
    "academies",
    "entities",
    "map",
  ]);

/**
 * What the "Open a case" sheet needs: the academies that can have a case, the pack's standards,
 * the owners and the approval chain, and (with an academy) the grounds its own record offers.
 */
export const useOpenCaseOptions = (academyId: string | null, enabled = true) =>
  useOversightRead("cases", "getOpenCaseOptions", academyId ? { academyId } : {}, { enabled });

/**
 * Opens a case with no step issued yet. The list, the rail's badge, the overview, the wall and
 * the academy's page count cases, and the audit log has a line for it, so all of them are asked
 * again.
 */
export const useOpenCase = () =>
  useOversightWrite("openCase", [
    "cases",
    "session",
    "overview",
    "academies",
    "entities",
    "map",
    "audit",
  ]);
