import type { AcademiesQuery } from "../contracts/academies";
import { useOversightRead } from "./hooks";

/** The register's rows: lowest band first, a page at a time. */
export const useAcademies = (query: AcademiesQuery = {}) =>
  useOversightRead("academies", "listAcademies", query, { keepPrevious: true });

/** The figures of the register's head, each with the filter it applies. */
export const useRegisterSummary = (query: { scope?: string } = {}) =>
  useOversightRead("academies", "getRegisterSummary", query, { keepPrevious: true });

/** One academy's page. Off while no academy is chosen. */
export const useAcademy = (academyId: string | null) =>
  useOversightRead(
    "academies",
    "getAcademy",
    { academyId: academyId ?? "" },
    {
      enabled: academyId !== null,
    },
  );

export const useScorecard = (academyId: string | null) =>
  useOversightRead(
    "academies",
    "getScorecard",
    { academyId: academyId ?? "" },
    {
      enabled: academyId !== null,
    },
  );

/** The staff an academy named for the coach register (adults only). */
export const useAcademyStaff = (academyId: string | null) =>
  useOversightRead(
    "academies",
    "listAcademyStaff",
    { academyId: academyId ?? "" },
    {
      enabled: academyId !== null,
    },
  );

/** Up to four academies side by side. Off while fewer than one is chosen. */
export const useCompare = (academyIds: readonly string[]) =>
  useOversightRead(
    "academies",
    "getCompare",
    { academyIds },
    { enabled: academyIds.length > 0, keepPrevious: true },
  );

/** How the scorecard works, on one academy's numbers. */
export const useScoreGuide = (academyId?: string) =>
  useOversightRead("academies", "getScoreGuide", academyId ? { academyId } : {});
