/*
 * Who acted: the actor kind of an audit line (platform foundations F24). Pure: no Encore, no I/O,
 * no import of AuthData. Nothing uses it yet; the code that sets it on AuthData and the audit
 * record waits for the sign-in by realm work (docs/plans/actor-kind-f24-2026-11-16.md).
 *
 * The kinds follow the sister framework's names so a later move stays mechanical:
 *   user     a signed-in person (a member, an operator, an official)
 *   agent    the assistant acting for a member through its own server-side tool path
 *   service  an internal call under a service's own identity
 *   system   no user at all (a webhook, a retention sweep)
 *   job      a scheduled or queued job that runs as a member with an allow-listed purpose
 */

export type ActorKind = "user" | "agent" | "service" | "system" | "job";

export const ACTOR_KINDS: readonly ActorKind[] = ["user", "agent", "service", "system", "job"];

export const isActorKind = (v: unknown): v is ActorKind =>
  typeof v === "string" && (ACTOR_KINDS as readonly string[]).includes(v);

/**
 * A plain description of the caller, filled by server code that already read AuthData. Every field
 * is optional so a caller passes only what it knows; an empty object is a system actor.
 */
export interface ActorKindInput {
  /** The audit actor's user id; null or absent = no user. */
  userId?: string | null;
  /** `authority` for an Oversight official. An authority is never an agent. */
  principal?: "member" | "authority" | null;
  /** True only on the assistant's own server-side call path (never read from a request). */
  agent?: boolean;
  /** The allow-listed purpose of a system job's AuthData (`ai.workflow.coach_brief` ...). */
  purpose?: string | null;
  /** True for an internal call under a service's own identity. */
  service?: boolean;
}

/**
 * Why an agent claim is refused, or null when it stands. An agent acts on behalf of a member
 * principal only: it needs a user to act for, and never an authority (ADR 0057, ADR 0065).
 */
export function agentRefusal(input: ActorKindInput): string | null {
  if (!input.agent) return null;
  if (input.principal === "authority")
    return "An agent cannot act for an Oversight official: an authority principal is never an agent.";
  if (!input.userId) return "An agent must act on behalf of a signed-in member.";
  return null;
}

/**
 * The actor kind of an audit line. The first rule that matches wins:
 * a job purpose, a service identity, no user, a valid agent claim, else a user. An agent claim that
 * `agentRefusal` rejects is not honoured here: the line then reads as the person it really is.
 */
export function actorKindOf(input: ActorKindInput): ActorKind {
  if (input.purpose) return "job";
  if (input.service) return "service";
  if (!input.userId) return "system";
  if (input.agent && agentRefusal(input) === null) return "agent";
  return "user";
}

/** Old audit rows have no kind: a null, empty or unknown stored value reads as `user`. */
export function actorKindOfRow(stored: string | null | undefined): ActorKind {
  return isActorKind(stored) ? stored : "user";
}

/** The sentence part for a history line: "by the assistant for Sara" style wording starts here. */
export const ACTOR_KIND_LABEL: Readonly<Record<ActorKind, string>> = {
  user: "a person",
  agent: "the assistant",
  service: "a service",
  system: "the system",
  job: "a scheduled job",
};
