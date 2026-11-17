import { useOversightRead, useOversightWrite } from "./hooks";

/**
 * The call centre's desk: availability, the queue, the call in hand, the provider and what was
 * logged. It polls (the desk moves by the server's clock: a call rings, is missed, is wrapped up);
 * `desk.retryAfterSeconds` is the server's own hint for a pace slower than this default.
 */
export const useCallDesk = (options: { enabled?: boolean; refetchInterval?: number } = {}) =>
  useOversightRead("calls", "getCallDesk", undefined, {
    enabled: options.enabled,
    refetchInterval: options.refetchInterval ?? 3000,
  });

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

/** Answers a ringing call, ends the open one with an outcome, and sets whether calls are offered. */
export const useAnswerCall = () => useOversightWrite("answerCall", ["calls"]);
export const useEndCall = () => useOversightWrite("endCall", ["calls"]);
export const useSetAgentAvailability = () => useOversightWrite("setAgentAvailability", ["calls"]);
