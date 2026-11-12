import type { AuthData } from "../../../../lib/auth-data";
import type { AgentProfile } from "../profile";
import { selectTools } from "../rows";
import type { AgentTool } from "../types";
import { bookingTools } from "./billing";
import { readTools } from "./read";
import { studioTools } from "./studio";
import { videoTools } from "./video";
import { videoAskTools } from "./video-ask";

/*
 * Every tool the chat agent has, bound to the caller (their AuthData travels with each call),
 * narrowed to what this caller is offered (agent/rows.ts `selectTools`): by their grants, and
 * writes only with `ai.agent.writeTools` on. Coach Studio's `my_boards` only with
 * `ai.studio.agent` on (item 13). Video match numbers (`video_match_stats`) only with
 * `ai.video.summaries` on (phase 5a). "Ask about this match" (`video_match_events`) only with
 * `ai.video.ask` on for a US-region academy (AI scope wave 2).
 */

type Caller = AuthData & { tenantID: string; userID: string };

export { AGENT_TOOL_NAMES } from "./names";

export function toolsFor(
  a: Caller,
  profile: AgentProfile,
  writes: boolean,
  opts: { studio?: boolean; video?: boolean; videoAsk?: boolean } = {},
): AgentTool[] {
  return selectTools(
    [
      ...readTools(a),
      ...bookingTools(a),
      ...(opts.studio ? studioTools(a) : []),
      ...(opts.video ? videoTools(a) : []),
      ...(opts.videoAsk ? videoAskTools(a) : []),
    ],
    profile,
    writes,
  );
}
