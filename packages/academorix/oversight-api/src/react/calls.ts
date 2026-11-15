import { useOversightRead, useOversightWrite } from "./hooks";

/** The call centre's desk: the open call, the topics, the numbers and what was logged. */
export const useCallDesk = () => useOversightRead("calls", "getCallDesk");

/** A name or a licence number, looked up on the public register's facts. Kept off until typed. */
export const useCallLookup = (query: string) =>
  useOversightRead(
    "calls",
    "lookupCallAcademy",
    { query },
    { enabled: query.trim().length >= 2, keepPrevious: true },
  );

/** One academy as a family sees it on the register, with what to say and its complaints. */
export const useCallAcademy = (academyId: string | null) =>
  useOversightRead(
    "calls",
    "getCallAcademy",
    { academyId: academyId ?? "" },
    { enabled: academyId !== null },
  );

/** A complaint, an unlicensed operator or a safety call: each changes the desk and the queues. */
const REFRESH = ["calls", "session", "safeguarding", "overview"] as const;
export const useLogComplaint = () => useOversightWrite("logComplaint", REFRESH);
export const useLogUnlicensedOperator = () => useOversightWrite("logUnlicensedOperator", REFRESH);
export const useLogSafetyCall = () => useOversightWrite("logSafetyCall", REFRESH);
