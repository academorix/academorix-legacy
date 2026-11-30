import { info as logInfo } from "encore.dev/log";

import type { TurnRecord } from "./brain";

/*
 * ACA-2717: every turn records its channel. One log line per turn with the channel and how it
 * ended (channels/brain.ts `TurnOutcomeWord`), never the question, an answer, a person, a record
 * or a sender id. The stored answer carries its channel too (`ai_drafts.channel`,
 * 28_turn_channel.up.sql), as does a channel conversation (`assistant_threads.channel`) and an
 * approval (`confirmations.ts`, the binding's channel).
 */
export function logTurn(r: TurnRecord): void {
  logInfo("assistant turn", { channel: r.channel, outcome: r.outcome });
}
