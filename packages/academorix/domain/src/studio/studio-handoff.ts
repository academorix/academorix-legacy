/*
 * Coach Studio's hand-off from the assistant (plan 2026-11-11 item 13, safety review 2026-11-12).
 * The assistant's "Try in Coach Studio" hands its instruction to the board editor in memory,
 * never in the URL: only an instruction handed over this way is labelled "from the assistant". A
 * link's `ai` param (anyone can send one) fills the Studio AI box only while `ai.studio.agent` is on,
 * and is never labelled. Either way the coach reads it and presses Send; nothing runs on its own.
 * Pure (one in-memory slot per runtime; console and mobile share these rules).
 */

/** How long a hand-off waits for its board to open. */
export const HANDOFF_KEEP_MS = 60_000;
/** The longest instruction Studio AI takes (the server already cut it to this). */
const STUDIO_INSTRUCTION_MAX = 500;

let pending: { boardId: string; instruction: string; at: number } | null = null;

/** The assistant's button: this instruction is for this board, from the assistant. */
export function handOffStudioInstruction(
  boardId: string,
  instruction: string,
  now = Date.now(),
): void {
  const text = instruction.trim().slice(0, STUDIO_INSTRUCTION_MAX);
  pending = boardId && text ? { boardId, instruction: text, at: now } : null;
}

/** The instruction handed to this board in the last minute, or null (never consumed here). */
export function peekStudioHandOff(boardId: string, now = Date.now()): string | null {
  return pending && pending.boardId === boardId && now - pending.at <= HANDOFF_KEEP_MS
    ? pending.instruction
    : null;
}

/** Forget the hand-off (the editor took it). */
export function clearStudioHandOff(): void {
  pending = null;
}

/**
 * What the Studio AI box starts with: the assistant's hand-off (labelled), else a link's `ai` param
 * only while `ai.studio.agent` is on (never labelled), else nothing.
 */
export function studioPrefill(o: {
  handedOff: string | null;
  linked: string | null | undefined;
  agentOn: boolean;
}): { instruction: string; fromAssistant: boolean } {
  const handed = (o.handedOff ?? "").trim().slice(0, STUDIO_INSTRUCTION_MAX);
  if (handed) return { instruction: handed, fromAssistant: true };
  const linked = o.agentOn ? (o.linked ?? "").trim().slice(0, STUDIO_INSTRUCTION_MAX) : "";
  return { instruction: linked, fromAssistant: false };
}
