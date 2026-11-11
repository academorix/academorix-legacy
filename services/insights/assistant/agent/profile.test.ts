import { describe, expect, it } from "vitest";

import { Handles } from "./handles";
import { agentInstructions } from "./instructions";
import { offered, profileOf } from "./profile";

/*
 * Which tools the chat agent offers a caller (agent/profile.ts), decided from their grants on
 * the server, never from a client field; record handles (agent/handles.ts); the system text.
 */

const g = (role: string) => ({ role, scopePath: "t.academy" });

describe("profileOf", () => {
  it("a guardian gets family tools only; a coach staff tools only", () => {
    const guardian = profileOf({ grants: [g("guardian")] } as never);
    const coach = profileOf({ grants: [g("coach")] } as never);
    expect(guardian).toEqual({ staff: false, family: true, athlete: false });
    expect(coach).toEqual({ staff: true, family: false, athlete: false });
    expect(offered(guardian, ["staff"])).toBe(false);
    expect(offered(guardian, ["family"])).toBe(true);
    expect(offered(coach, ["family"])).toBe(false);
  });

  it("a coach who is also a parent gets both; an athlete is neither staff nor family", () => {
    expect(profileOf({ grants: [g("coach"), g("parent_guardian")] } as never)).toEqual({
      staff: true,
      family: true,
      athlete: false,
    });
    expect(profileOf({ grants: [g("athlete")] } as never)).toEqual({
      staff: false,
      family: false,
      athlete: true,
    });
  });
});

describe("Handles", () => {
  it("gives each record one handle per question; resolves only known handles of the right kind", () => {
    const h = new Handles();
    const a = h.add({ kind: "athlete", id: "ath_1", label: "Maya" });
    const s = h.add({ kind: "session", id: "evt_1", label: "U10" });
    expect([a, s]).toEqual(["r1", "r2"]);
    expect(h.add({ kind: "athlete", id: "ath_1", label: "Maya" })).toBe("r1");
    expect(h.get("r1", "athlete")?.id).toBe("ath_1");
    expect(h.get("r1", "session")).toBeNull();
    expect(h.get("r9")).toBeNull();
    expect(h.get("ath_1")).toBeNull();
    expect(new Handles(h.entries()).get("r2")?.id).toBe("evt_1");
  });
});

describe("agentInstructions", () => {
  it("is stable per locale and profile; says writes need the person's approval only when offered", () => {
    const p = { staff: false, family: true, athlete: false };
    const a = agentInstructions({ locale: "ar", profile: p, writes: true });
    expect(a).toBe(agentInstructions({ locale: "ar", profile: p, writes: true }));
    expect(a).toContain("Modern Standard Arabic");
    expect(a).toContain("approval card");
    expect(agentInstructions({ locale: "ru", profile: p, writes: false })).toContain(
      "You can't change anything",
    );
    expect(a).toContain("Never discuss health");
  });
});
