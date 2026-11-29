import { useState } from "react";

import { useOversightRead, useOversightWrite } from "./hooks";

/** Wait between asks of the desk: the server's hint (`retryAfterSeconds`), never under a second or over half a minute. */
export function callDeskPaceMs(retryAfterSeconds: number | undefined): number {
  if (retryAfterSeconds === undefined) return 3000;
  return Math.min(30_000, Math.max(1000, Math.round(retryAfterSeconds * 1000)));
}

/**
 * The call centre's desk: availability, the queue, the call in hand, the provider and what was
 * logged. It polls (the desk moves by the server's clock: a call rings, is missed, is wrapped up) at
 * the pace the last answer asked for (`retryAfterSeconds`, held by `callDeskPaceMs`; 3 seconds until
 * the first answer). `refetchInterval` fixes the pace; `enabled: false` pauses it.
 */
export const useCallDesk = (options: { enabled?: boolean; refetchInterval?: number } = {}) => {
  const [pace, setPace] = useState(3000);
  const desk = useOversightRead("calls", "getCallDesk", undefined, {
    enabled: options.enabled,
    refetchInterval: options.refetchInterval ?? pace,
  });
  // The pace follows the server's hint (set while rendering, once per change of the answer).
  const hint = desk.data ? callDeskPaceMs(desk.data.retryAfterSeconds) : undefined;
  if (hint !== undefined && hint !== pace) setPace(hint);
  return desk;
};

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
