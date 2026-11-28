import type {
  AgentAvailability,
  CallProviderStatus,
  CallSession,
  CallState,
} from "@academorix/oversight-api";

/*
 * The call desk's state machine as the screen reads it, with no React (the node test runs this file as it is).
 * The server moves every call (`ringing` -> `open` -> `wrapping` -> `ended`, or `missed`) and the desk answers
 * where things stand; this file only decides what the screen offers for that answer:
 *
 *   mode      what the desk is doing for this agent: on a call, wrapping one up, a call ringing, or idle
 *   answer    whether Answer may be pressed, and the one reason it may not
 *   clocks    a ringing, wrapping or running call counted down or up between two answers
 *
 * Nothing here knows a caller or a child: a call is a masked number and a time.
 */

export type DeskMode = "on_call" | "wrapping" | "ringing" | "idle";

interface DeskLike {
  provider: { status: CallProviderStatus };
  agent: { availability: AgentAvailability };
  queue: readonly Pick<CallSession, "callId">[];
  session: Pick<CallSession, "state"> | null;
}

export function deskMode(desk: Pick<DeskLike, "queue" | "session">): DeskMode {
  if (desk.session?.state === "open") return "on_call";
  if (desk.session?.state === "wrapping") return "wrapping";
  return desk.queue.length > 0 ? "ringing" : "idle";
}

/** The reasons Answer is not offered, in the order the server checks them. */
export type AnswerBlock = "provider_down" | "agent_busy" | "agent_unavailable";

export function answerBlock(desk: DeskLike): AnswerBlock | null {
  if (desk.provider.status === "down") return "provider_down";
  if (desk.session !== null || desk.agent.availability === "busy") return "agent_busy";
  if (desk.agent.availability !== "available") return "agent_unavailable";
  return null;
}

/**
 * Seconds left of a countdown the server last said (`ringSecondsLeft`, `wrapSecondsLeft`), counted down
 * with this device's clock since the answer arrived. Never below 0 and never a fraction.
 */
export function secondsLeft(said: number | undefined, answeredAtMs: number, nowMs: number): number {
  if (said === undefined) return 0;
  return Math.max(0, said - Math.max(0, Math.floor((nowMs - answeredAtMs) / 1000)));
}

/** Seconds a call has been running (`elapsedSeconds` plus the time since the answer arrived). */
export function secondsRunning(said: number, answeredAtMs: number, nowMs: number): number {
  return said + Math.max(0, Math.floor((nowMs - answeredAtMs) / 1000));
}

export const mmss = (seconds: number): string =>
  `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;

/** What an agent sets: on the desk, a short break, or off the desk. `busy` is the server's, never set. */
export const AVAILABILITY_CHOICES = ["available", "away", "offline"] as const;
export type AvailabilityChoice = (typeof AVAILABILITY_CHOICES)[number];

/** The choice the chooser shows as picked: the agent's own, or none while the server says busy (on a call). */
export const availabilityChoice = (current: AgentAvailability): AvailabilityChoice | null =>
  current === "busy" ? null : current;

/**
 * Seconds the oldest call behind this one has rung (the server's `waiting.oldestWaitSeconds`), counted
 * forward with this device's clock since the answer arrived. `null` when nothing waits.
 */
export function oldestWaitNow(
  waiting: { oldestWaitSeconds: number | null },
  answeredAtMs: number,
  nowMs: number,
): number | null {
  return waiting.oldestWaitSeconds === null
    ? null
    : secondsRunning(waiting.oldestWaitSeconds, answeredAtMs, nowMs);
}

/** The call a log is linked to: the agent's own call while it is open or being wrapped up. */
export const loggableCallId = (
  session: Pick<CallSession, "callId" | "state"> | null,
): string | undefined =>
  session && (session.state === "open" || session.state === "wrapping")
    ? session.callId
    : undefined;

/** Whether a state is one of a finished call. */
export const isFinished = (state: CallState): boolean => state === "ended" || state === "missed";

/** What was logged on a call, as one number. */
export const loggedTotal = (logged: {
  complaints: number;
  unlicensed: number;
  safety: number;
}): number => logged.complaints + logged.unlicensed + logged.safety;
