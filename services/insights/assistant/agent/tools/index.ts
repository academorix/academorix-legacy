import type { AuthData } from "../../../../lib/auth-data";
import type { AiPermissionId } from "@academorix/domain";

import { permittedTools, type AgentProfile } from "../profile";
import { selectTools } from "../rows";
import type { AgentTool } from "../types";
import { athleteTools } from "./athlete";
import { bookingTools } from "./billing";
import { coachTools } from "./coach";
import { familyTools } from "./family";
import { financeTools } from "./finance";
import { generatedToolsFor, type GeneratedToolsInput } from "./generated";
import { NO_PERSONAS, type PersonaKey } from "./names";
import { ownerTools } from "./owner";
import { readTools } from "./read";
import { studioTools } from "./studio";
import { videoTools } from "./video";
import { videoAskTools } from "./video-ask";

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
 * `ai.video.ask` on for a US-region academy (AI scope wave 2). Tools made from the action
 * catalogue (`generated`, flag `ai.tools.generated`, platform foundations F18) are added last and
 * only when `generated.on`; the flag is off everywhere and the table is empty, so the list is
 * exactly as it was (agent/tools/generated.test.ts).
 */

type Caller = AuthData & { tenantID: string; userID: string };

export { AGENT_TOOL_NAMES, PERSONA_TOOL_NAMES } from "./names";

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
    /** The generated tools (F18): omitted or `on: false` adds nothing. */
    generated?: Omit<GeneratedToolsInput, "allowed">;
  } = {},
): AgentTool[] {
  const personas = opts.personas ?? NO_PERSONAS;
  const studio = opts.studio === true;
  const added = (Object.keys(PERSONA_TOOLS) as PersonaKey[]).flatMap((k) =>
    personas[k] ? PERSONA_TOOLS[k](a, { studio }) : [],
  );
  const today = permittedTools(
    selectTools(
      [
        ...readTools(a),
        ...bookingTools(a),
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
  if (!opts.generated?.on) return today;
  return [
    ...today,
    ...generatedToolsFor(a, profile, { ...opts.generated, allowed: opts.allowed ?? null }),
  ];
}
