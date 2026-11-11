import type { AuthData } from "../../../../lib/auth-data";
import type { AgentProfile } from "../profile";
import { selectTools } from "../rows";
import type { AgentTool } from "../types";
import { bookingTools } from "./billing";
import { readTools } from "./read";

/*
 * Every tool the chat agent has, bound to the caller (their AuthData travels with each call),
 * narrowed to what this caller is offered (agent/rows.ts `selectTools`): by their grants, and
 * writes only with `ai.agent.writeTools` on.
 */

type Caller = AuthData & { tenantID: string; userID: string };

export { AGENT_TOOL_NAMES } from "./names";

export function toolsFor(a: Caller, profile: AgentProfile, writes: boolean): AgentTool[] {
  return selectTools([...readTools(a), ...bookingTools(a)], profile, writes);
}
