import { describe, expect, it } from "vitest";

import {
  ACTOR_KINDS,
  ACTOR_KIND_LABEL,
  actorKindOf,
  actorKindOfRow,
  agentRefusal,
  isActorKind,
} from "./actor";

describe("actor kind (platform foundations F24)", () => {
  it("names the five kinds, each with a label", () => {
    expect([...ACTOR_KINDS]).toEqual(["user", "agent", "service", "system", "job"]);
    for (const k of ACTOR_KINDS) expect(ACTOR_KIND_LABEL[k].length).toBeGreaterThan(0);
  });

  it("reads a signed-in person as a user", () => {
    expect(actorKindOf({ userId: "usr_1" })).toBe("user");
    expect(actorKindOf({ userId: "usr_1", principal: "member" })).toBe("user");
    expect(actorKindOf({ userId: "usr_1", principal: "authority" })).toBe("user");
  });

  it("reads no user as the system", () => {
    expect(actorKindOf({})).toBe("system");
    expect(actorKindOf({ userId: null })).toBe("system");
  });

  it("reads a purpose as a job and a service flag as a service", () => {
    expect(actorKindOf({ userId: "usr_1", purpose: "ai.workflow.coach_brief" })).toBe("job");
    expect(actorKindOf({ service: true })).toBe("service");
    expect(actorKindOf({ userId: "usr_1", service: true })).toBe("service");
  });

  it("reads a valid agent claim as an agent", () => {
    expect(actorKindOf({ userId: "usr_1", principal: "member", agent: true })).toBe("agent");
    expect(actorKindOf({ userId: "usr_1", agent: true })).toBe("agent");
  });

  it("never lets an authority principal or a missing user be an agent", () => {
    const authority = { userId: "usr_1", principal: "authority" as const, agent: true };
    expect(agentRefusal(authority)).toMatch(/authority/);
    expect(actorKindOf(authority)).toBe("user");
    expect(agentRefusal({ agent: true })).toMatch(/signed-in member/);
    expect(actorKindOf({ agent: true })).toBe("system");
  });

  it("has no refusal when no agent claim is made", () => {
    expect(agentRefusal({ userId: "usr_1" })).toBeNull();
    expect(agentRefusal({ userId: "usr_1", agent: true })).toBeNull();
  });

  it("reads an old row without a kind as a user", () => {
    expect(actorKindOfRow(null)).toBe("user");
    expect(actorKindOfRow(undefined)).toBe("user");
    expect(actorKindOfRow("")).toBe("user");
    expect(actorKindOfRow("robot")).toBe("user");
    expect(actorKindOfRow("agent")).toBe("agent");
  });

  it("guards the kind type", () => {
    expect(isActorKind("job")).toBe(true);
    expect(isActorKind("Job")).toBe(false);
    expect(isActorKind(3)).toBe(false);
  });
});
