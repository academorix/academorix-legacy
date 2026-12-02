import type { RowRef } from "../../assistant/functions/context.function";
import type { Handles } from "./handles.function";
import { offered, type AgentProfile } from "./profile.function";
import type { AgentTool } from "./types.function";

/*
 * Pure helpers for the agent's tools: put a handle on each listed item a builder returned (the
 * record ids stay in the question's handle map, never in what the model reads), and choose the
 * tools a caller is offered.
 */

function at(root: unknown, path: string): unknown {
  let cur = root;
  for (const k of path.split(".")) {
    if (cur === null || typeof cur !== "object") return undefined;
    cur = Array.isArray(cur) ? cur[Number(k)] : (cur as Record<string, unknown>)[k];
  }
  return cur;
}

/**
 * A copy of `facts` where every item a row names gets `handle: "rN"` (the same record gets the
 * same handle within the question). Items without a row are left as they are.
 */
export function withHandles(
  facts: unknown,
  rows: Readonly<Record<string, readonly RowRef[]>> | undefined,
  handles: Handles,
): unknown {
  const copy = JSON.parse(JSON.stringify(facts ?? null)) as unknown;
  for (const [path, refs] of Object.entries(rows ?? {})) {
    const list = at(copy, path);
    if (!Array.isArray(list)) continue;
    refs.forEach((r, i) => {
      const item = list[i] as Record<string, unknown> | undefined;
      if (item && typeof item === "object" && !Array.isArray(item)) item.handle = handles.add(r);
    });
  }
  return copy;
}

/**
 * The tools offered to this caller: by audience (agent/profile.ts) and, for writes, only with
 * `ai.agent.writeTools` on. A tool not offered is never shown to the model; one it names anyway
 * answers a tool error (agent/turn.ts).
 */
export function selectTools(
  all: readonly AgentTool[],
  profile: AgentProfile,
  writes: boolean,
): AgentTool[] {
  return all.filter((t) => offered(profile, t.audiences) && (t.kind === "read" || writes));
}
