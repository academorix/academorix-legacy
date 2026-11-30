import type { AuthData } from "#lib/auth-data";
import type { AiPermissionId } from "@academorix/domain";

import { permittedTools, type AgentProfile } from "../../chat/functions/profile.function";
import { selectTools } from "../../chat/functions/rows.function";
import type { AgentTool } from "../../chat/functions/types.function";
import { athleteTools } from "./athlete.function";
import { bookingTools } from "./billing.function";
import { coachTools } from "./coach.function";
import { familyTools } from "./family.function";
import { financeTools } from "./finance.function";
import { NO_PERSONAS, type PersonaKey } from "./names.function";
import { ownerTools } from "./owner.function";
import { readTools } from "./read.function";
import { studioTools } from "./studio.function";
import { videoTools } from "./video.function";
import { venueTools } from "./venue.function";
import { videoAskTools } from "./video-ask.function";

/*
 * Every tool the chat agent has, bound to the caller (their AuthData travels with each call),
 * narrowed to what this caller is offered (agent/rows.ts `selectTools`): by their grants, and
 * writes only with `ai.agent.writeTools` on. Coach Studio's `my_boards` only with
 * `ai.studio.agent` on (item 13). The phase 4 persona tools only with their own
 * `ai.personas.*` flag on (`personas`, all off by default), and then only for a caller whose
 * grants give that persona (coach / family / athlete / owner / finance audiences). Then the
 * person's AI permissions (`ai.permissions`, plan §14): `allowed` null (flag off) keeps the list
 * exactly as it was. Video match numbers (`video_match_stats`) only with `ai.video.summaries`
 * on (phase 5a). "Ask about this match" (`video_match_events`) only with
 * `ai.video.ask` on for a US-region academy (AI scope wave 2).
 */

type Caller = AuthData & { tenantID: string; userID: string };

export { AGENT_TOOL_NAMES, PERSONA_TOOL_NAMES } from "./names.function";

const PERSONA_TOOLS: Record<PersonaKey, (a: Caller, o: { studio: boolean }) => AgentTool[]> = {
  coach: (a, o) => coachTools(a, o),
  family: (a) => familyTools(a),
  athlete: (a) => athleteTools(a),
  owner: (a) => ownerTools(a),
  finance: (a) => financeTools(a),
};

export function toolsFor(
  a: Caller,
  profile: AgentProfile,
  writes: boolean,
  opts: {
    studio?: boolean;
    video?: boolean;
    videoAsk?: boolean;
    allowed?: ReadonlySet<AiPermissionId> | null;
    personas?: Readonly<Record<PersonaKey, boolean>>;
  } = {},
): AgentTool[] {
  const personas = opts.personas ?? NO_PERSONAS;
  const studio = opts.studio === true;
  const added = (Object.keys(PERSONA_TOOLS) as PersonaKey[]).flatMap((k) =>
    personas[k] ? PERSONA_TOOLS[k](a, { studio }) : [],
  );
  return permittedTools(
    selectTools(
      [
        ...readTools(a),
        ...bookingTools(a),
        // Facilities, read-only, staff (ACA-1512); facilities.view is checked first.
        ...venueTools(a),
        ...(studio ? studioTools(a) : []),
        ...(opts.video ? videoTools(a) : []),
        ...(opts.videoAsk ? videoAskTools(a) : []),
        ...added,
      ],
      profile,
      writes,
    ),
    opts.allowed ?? null,
  );
}
