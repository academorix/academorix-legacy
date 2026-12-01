import { describe, expect, it } from "vitest";

import { DEMO_ACCOUNTS, DEMO_DELETABLE_EMAIL } from "../demo-accounts";
import { buildDemoWorld, demoEventTitle } from "../demo-world";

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

  it("holds three academies: Elite and Ace under one account, Dunes under its own", () => {
    const { tenancy } = w;
    expect(tenancy.tenants.map((t) => t.slug)).toEqual(["elite", "ace", "dunes"]);
    expect(tenancy.accounts.map((a) => [a.id, a.tenantIds])).toEqual([
      ["acc_elite_group", ["ten_elite", "ten_ace"]],
      ["acc_dunes", ["ten_dunes"]],
    ]);
    const dunes = tenancy.tenants.find((t) => t.id === "ten_dunes")!;
    expect(dunes).toMatchObject({ accountId: "acc_dunes", brandColor: "#1D4E89" });
    expect(dunes.sports.map((s) => s.sportKey)).toEqual(["swimming", "tennis"]);
    // academy → organization → branch → four groups, every path under the slug.
    const tree = tenancy.trees.get("ten_dunes")!;
    expect(tree.filter((n) => n.type === "team")).toHaveLength(4);
    expect(tree.every((n) => n.path === "dunes" || n.path.startsWith("dunes."))).toBe(true);
    // Its owner is one of the extra people (fictional, at .example), not an Elite login.
    const owner = tenancy.memberships.find((m) => m.tenantId === "ten_dunes")!;
    expect(owner.grants.map((g) => g.role)).toEqual(["owner"]);
    expect(tenancy.people.find((p) => p.id === owner.userId)?.email).toMatch(/\.example$/);
    for (const p of tenancy.people) {
      expect(p.email).toMatch(/\.example$/);
      expect(w.users.some((u) => u.id === p.id)).toBe(false);
    }
  });

  it("gives Ace Tennis Club its own admin and an adult athlete with a record (CTO ruling 27 Nov)", () => {
    const ace = w.tenancy.tenants.find((t) => t.slug === "ace")!;
    const members = w.tenancy.memberships.filter((m) => m.tenantId === ace.id);
    const roleOf = (userId: string) =>
      members.find((m) => m.userId === userId)?.grants.map((g) => [g.role, g.scopePath]);
    expect(roleOf("usr_yasmin")).toEqual([["admin", "ace"]]);
    expect(roleOf("usr_sami")).toEqual([["athlete", "ace"]]);
    expect(members.find((m) => m.userId === "usr_sami")?.personas).toEqual(["athlete"]);

    const athletes = (w.tenancy.athletes ?? []).filter((a) => a.tenantId === ace.id);
    expect(athletes.map((a) => [a.userId, `${a.firstName} ${a.lastName}`])).toEqual([
      ["usr_sami", "Sami Nassar"],
    ]);
    expect(
      NOW.getUTCFullYear() - Number(athletes[0]!.dateOfBirth.slice(0, 4)),
    ).toBeGreaterThanOrEqual(18);

    // Each is a sign-in account (the seed gives a world user a demo account's address by name)
    // and belongs to Ace only.
    for (const [userId, email] of [
      ["usr_yasmin", "yasmin@ace.elite.academy"],
      ["usr_sami", "sami@ace.elite.academy"],
    ] as const) {
      const u = w.users.find((x) => x.id === userId)!;
      const account = DEMO_ACCOUNTS.find((a) => a.name === `${u.firstName} ${u.lastName}`);
      expect(account?.email).toBe(email);
      expect(u.email).toBe(email);
      expect(w.personas.has(userId)).toBe(false);
      expect(w.consoleRoles.has(userId)).toBe(false);
    }
    expect(DEMO_ACCOUNTS.find((a) => a.email === "yasmin@ace.elite.academy")?.consoleRole).toBe(
      "admin",
    );
    expect(DEMO_ACCOUNTS.find((a) => a.email === "sami@ace.elite.academy")?.personas).toEqual([
      "athlete",
    ]);
  });
});
