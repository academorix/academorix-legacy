import type { AuthData } from "../../../../lib/auth-data";
import type { AiPermissionId } from "@academorix/domain";

import { permittedTools, type AgentProfile } from "../profile";
import { selectTools } from "../rows";
import type { AgentTool } from "../types";
import { bookingTools } from "./billing";
import { readTools } from "./read";
import { studioTools } from "./studio";

/*
 * Every tool the chat agent has, bound to the caller (their AuthData travels with each call),
 * narrowed to what this caller is offered (agent/rows.ts `selectTools`): by their grants, and
 * writes only with `ai.agent.writeTools` on. Coach Studio's `my_boards` only with
 * `ai.studio.agent` on (item 13). Then the person's AI permissions (`ai.permissions`, plan §14):
 * `allowed` null (flag off) keeps the list exactly as it was.
 */

type Caller = AuthData & { tenantID: string; userID: string };

export { AGENT_TOOL_NAMES } from "./names";

export function toolsFor(
  a: Caller,
  profile: AgentProfile,
  writes: boolean,
  opts: { studio?: boolean; allowed?: ReadonlySet<AiPermissionId> | null } = {},
): AgentTool[] {
  return permittedTools(
    selectTools(
      [...readTools(a), ...bookingTools(a), ...(opts.studio ? studioTools(a) : [])],
      profile,
      writes,
    ),
    opts.allowed ?? null,
  );
}
