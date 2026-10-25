import { describe, expect, it } from "vitest";

import { DEMO_ACCOUNTS, DEMO_DELETABLE_EMAIL } from "./demo-accounts";
import { buildDemoWorld, demoEventTitle } from "./demo-world";
import { PORTRAIT_CAST } from "./portraits";

/*
 * The demo world's journey invariants (spec 050 Requirement 13, pure): real names for every
 * guardian, sport-specific session titles, an adult athlete and a deletable account.
 */

const NOW = new Date("2026-10-17T08:00:00Z");

describe("demo world for the mobile journeys", () => {
  const w = buildDemoWorld(NOW);

  it("gives every guardian a first and a last name (no 'Guardian' placeholder)", () => {
    for (const g of w.guardians) {
      const u = w.users.find((x) => x.id === g.userId);
      expect(u, `guardian ${g.userId}`).toBeDefined();
      expect(u!.firstName.trim()).not.toBe("");
      expect(u!.lastName.trim()).not.toBe("");
      expect(u!.firstName).not.toBe("Guardian");
    }
  });

  it("never seeds two players with one full name on a team (MOB-030); the cast matches", () => {
    for (const teamId of new Set(w.enrollments.map((e) => e.teamId))) {
      const names = w.enrollments
        .filter((e) => e.teamId === teamId && e.endedOn === null)
        .map((e) => w.athletes.find((a) => a.id === e.athleteId)!)
        .map((a) => `${a.firstName} ${a.lastName}`);
      expect(new Set(names).size, teamId).toBe(names.length);
    }
    for (const c of PORTRAIT_CAST.filter((x) => x.group === "athletes")) {
      const a = w.athletes.find((x) => x.id === c.seedKey);
      if (a) expect(`${a.firstName} ${a.lastName}`, c.seedKey).toBe(c.name);
    }
  });

  it("titles every training session for its team and sport, never just 'Training'", () => {
    for (const e of w.events) expect(e.title).not.toMatch(/(^|\s)Training$/);
    const training = w.events.filter((e) => e.kind === "training");
    expect(training.length).toBeGreaterThan(0);
    expect(training.filter((e) => !/ — \S/.test(e.title))).toEqual([]);
  });

  it("rotates the focus and falls back to a generic one for an unknown sport", () => {
    const swim = { name: "U12 Swim", sportKey: "swimming" };
    expect(demoEventTitle(swim, "training", null, 0)).toBe("U12 Swim — technique");
    expect(demoEventTitle(swim, "training", null, 1)).not.toBe(
      demoEventTitle(swim, "training", null, 0),
    );
    expect(demoEventTitle(swim, "training", null, -3)).toMatch(/^U12 Swim — /);
    expect(demoEventTitle({ name: "Squad", sportKey: "padel" }, "training", null)).toBe(
      "Squad — technique",
    );
    expect(demoEventTitle(swim, "match", "Marina Sharks")).toBe("U12 Swim vs Marina Sharks");
  });

  it("has an adult athlete with her own login and a deletable account with no children", () => {
    const maya = w.athletes.find((a) => a.id === w.athleteLogins.get("usr_maya"));
    expect(maya).toBeDefined();
    expect(NOW.getUTCFullYear() - Number(maya!.dateOfBirth.slice(0, 4))).toBeGreaterThanOrEqual(18);

    const deletable = DEMO_ACCOUNTS.find((a) => a.email === DEMO_DELETABLE_EMAIL);
    expect(deletable?.personas).toEqual(["family"]);
    const user = w.users.find((u) => `${u.firstName} ${u.lastName}` === deletable!.name);
    expect(user).toBeDefined();
    expect(w.guardians.filter((g) => g.userId === user!.id)).toEqual([]);
    expect(w.personas.get(user!.id)).toEqual(["family"]);
  });
});
