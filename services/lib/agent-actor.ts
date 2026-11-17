import { agentRefusal } from "@academorix/domain";

import type { AgentActor, AuthData } from "./auth-data";
import { coded } from "./errors";

/*
 * The agent actor (platform foundations F24, docs/plans/actor-kind-f24-2026-11-16.md).
 *
 * `AuthData.actor` says the assistant made this call for a member. It is set ONLY here, by
 * `withAgentActor`, on the assistant's own server-side call path (services/insights/assistant:
 * the tools that pass `{ authData }` to other services, and the audit line of a tool write). The
 * authHandler never sets it and strips it from anything that came off the wire
 * (`stripWireActor`, called by identity/auth.ts). The caller keeps the member's own AuthData, so
 * the agent has exactly the person's rights and no more.
 *
 * The rules are plain functions with no Encore import beyond the error factory, so a test can
 * read them without a database.
 */

type ActorSubject = Pick<AuthData, "userID" | "principal" | "actingFor" | "actor">;

/** The longest tool name kept on an audit line. */
export const AGENT_TOOL_MAX = 80;

/**
 * Why an agent claim on this AuthData is refused, or null when it stands (or there is none).
 * Refused: an authority principal (an agent never acts for an official), no signed-in member to
 * act for, an Impersonation Session (an operator's session never runs an agent), a member id that
 * is not the AuthData's own, an empty tool name.
 */
export function agentActorRefusal(a: ActorSubject): string | null {
  if (!a.actor) return null;
  const base = agentRefusal({ agent: true, userId: a.userID, principal: a.principal ?? "member" });
  if (base) return base;
  if (a.actingFor) return "An agent cannot run inside an Impersonation Session.";
  if (a.actor.kind !== "agent") return "The only actor kind an AuthData can carry is agent.";
  if (a.actor.onBehalfOf !== a.userID)
    return "An agent acts only for the member whose session it runs in.";
  if (!a.actor.tool.trim()) return "An agent call must name the assistant tool that made it.";
  return null;
}

/** The valid agent actor of an AuthData, or null: what the audit line and the history read. */
export function agentActorOf(a: ActorSubject): AgentActor | null {
  return a.actor && agentActorRefusal(a) === null ? a.actor : null;
}

/**
 * THE constructor: the same member's AuthData, marked as the assistant's call through `tool`.
 * Refuses an authority principal, a missing user and an Impersonation Session.
 */
export function withAgentActor<T extends AuthData>(a: T, tool: string): T {
  const marked: T = {
    ...a,
    actor: { kind: "agent", tool: tool.trim().slice(0, AGENT_TOOL_MAX), onBehalfOf: a.userID },
  };
  const why = agentActorRefusal(marked);
  if (why) throw coded.permissionDenied("agent_actor_refused", why);
  return marked;
}

/**
 * The wire guard: AuthData as the authHandler resolved it, with any `actor` removed. The
 * authHandler reads no header, cookie or body field that could set it; this is the second line,
 * so a future change that lets one through still cannot make a request look like the assistant.
 */
export function stripWireActor<T extends Partial<Pick<AuthData, "actor">>>(a: T): T {
  if (!("actor" in a)) return a;
  const { actor: _dropped, ...rest } = a;
  return rest as T;
}
