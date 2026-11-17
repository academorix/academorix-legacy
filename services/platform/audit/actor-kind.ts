import { actorKindOfRow, isActorKind, type ActorKind } from "@academorix/domain";

import type { AuditActorV1 } from "./events";

/*
 * The actor kind of an audit line (platform foundations F24). The publisher's `actor.kind` is
 * never trusted: a value that is not an ActorKind is dropped (stored as null, never an error),
 * and the tool name is kept only for an agent, trimmed and capped. A missing kind is kept missing,
 * so a line from an old producer seals exactly as it always did and old rows still verify (the
 * chain hashes the stored event as it is, never one rebuilt from columns).
 */

const TOOL_MAX = 80;

export interface SealedActor {
  /** The actor as it goes into the sealed event. */
  actor: AuditActorV1;
  /** The `audit_events.actor_kind` column: a known kind, or null (absent or not recognised). */
  actorKind: ActorKind | null;
}

export function sealedActorOf(actor: AuditActorV1): SealedActor {
  const { kind, tool, ...rest } = actor;
  if (!isActorKind(kind)) return { actor: rest, actorKind: null };
  if (kind !== "agent") return { actor: { ...rest, kind }, actorKind: kind };
  const name = typeof tool === "string" ? tool.trim().slice(0, TOOL_MAX) : "";
  return { actor: { ...rest, kind, ...(name ? { tool: name } : {}) }, actorKind: kind };
}

/** What a history line reads: the stored kind, or `user` for an old row (no kind stored). */
export const actorKindOfEvent = (actor: { kind?: string | null }): ActorKind =>
  actorKindOfRow(actor.kind);
