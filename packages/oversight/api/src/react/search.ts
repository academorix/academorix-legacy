import { useOversightRead } from "./hooks";

/**
 * The top bar's search of the register: academies and licences inside reach. Asked only once
 * something is typed, and the last answer stays up while the next one loads. Never a child.
 */
export const useGlobalSearch = (q: string, limit = 8) =>
  useOversightRead(
    "academies",
    "searchAcademies",
    { q: q.trim(), limit },
    { enabled: q.trim().length > 0, keepPrevious: true, staleTime: 30_000 },
  );
