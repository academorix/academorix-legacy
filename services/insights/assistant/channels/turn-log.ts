import { info as logInfo } from "encore.dev/log";

import type { RpcResponse } from "../mcp/protocol";
import type { TurnRecord } from "./brain";
import { mcpAdapter, rpcTurnOutcome } from "./mcp-adapter";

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

/**
 * ACA-2717 on both MCP endpoints (`mcp/legacy.ts`, `mcp/server.ts`): each tool call is recorded
 * with its channel (`mcp`) and how it ended, read from the message and the JSON-RPC response the
 * endpoint answered (channels/mcp-adapter.ts `rpcTurnOutcome`); nothing for any other method.
 */
export function logMcpToolTurn(message: unknown, response: RpcResponse | null): void {
  const outcome = rpcTurnOutcome(mcpAdapter.parse(message) ?? { kind: "invalid" }, response);
  if (outcome) logTurn({ channel: "mcp", outcome });
}
