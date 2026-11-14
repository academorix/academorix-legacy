import type { CasesQuery } from "../contracts/cases";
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
    "cases",
    "session",
    "overview",
    "academies",
    "entities",
    "map",
  ]);
