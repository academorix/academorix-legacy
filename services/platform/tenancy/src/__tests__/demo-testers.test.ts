import { describe, expect, it } from "vitest";

import {
  applyTesters,
  parseTesters,
  testerKeyPart,
  TESTER_ROLES,
  type Tester,
  type TesterPorts,
} from "../database/seeders/demo-testers.seeder";

/*
 * Acceptance testers (ACA-2016, part 3). Addresses here are made-up (`*.example`). The point of
 * these tests: the supported roles, that nothing a refusal says names an address, that the keys are
 * address-free, and that add / remove do exactly what they say through the ports.
 */

const LIST = {
  admin: "Ada.Admin@tester.example",
  front_desk: "frank@tester.example",
  coach: "cora@tester.example",
};

const refusal = (fn: () => unknown): { code?: string; message: string } => {
  try {
    fn();
  } catch (e) {
    return e as { code?: string; message: string };
  }
  throw new Error("expected a refusal");
};

describe("parseTesters", () => {
  it("accepts admin, front desk and coach, lower-casing and trimming the address", () => {
    const got = parseTesters({ ...LIST, coach: "  Cora@Tester.example " });
    expect(got).toEqual([
      { role: "admin", email: "ada.admin@tester.example" },
      { role: "front_desk", email: "frank@tester.example" },
      { role: "coach", email: "cora@tester.example" },
    ]);
    expect([...TESTER_ROLES]).toEqual(["admin", "front_desk", "coach"]);
  });

  it("refuses owner and guardian, saying to use the demo personas", () => {
    for (const role of ["owner", "guardian"]) {
      const e = refusal(() => parseTesters({ [role]: "x@tester.example" }));
      expect(e.message).toContain(`"${role}"`);
      expect(e.message).toContain("demo personas");
      expect(e.message).not.toContain("tester.example");
    }
  });

  it("refuses an unknown role, a bad address, a repeated address, nothing and too many", () => {
    expect(refusal(() => parseTesters({ janitor: "j@tester.example" })).message).toContain(
      "unknown role",
    );
    expect(refusal(() => parseTesters({ admin: "not-an-address" })).message).toContain('"admin"');
    expect(refusal(() => parseTesters({ admin: 42 as never })).message).toContain('"admin"');
    expect(
      refusal(() => parseTesters({ admin: "same@tester.example", coach: "SAME@tester.example" }))
        .message,
    ).toContain("more than one role");
    expect(refusal(() => parseTesters({})).message).toContain("at least one");
    expect(refusal(() => parseTesters(null)).message).toContain("object of role to email");
    expect(refusal(() => parseTesters(["a@tester.example"])).message).toContain("object");
    const many = Object.fromEntries(
      Array.from({ length: 11 }, (_, i) => [`coach${i}`, `p${i}@tester.example`]),
    );
    expect(refusal(() => parseTesters(many)).message).toContain("at most 10");
  });

  it("never puts an address in any refusal text", () => {
    const bad = [
      { admin: "dup@tester.example", coach: "dup@tester.example" },
      { owner: "secret.person@tester.example" },
      { admin: "secret.person@tester" },
      { janitor: "secret.person@tester.example" },
    ];
    for (const b of bad) {
      const e = refusal(() => parseTesters(b));
      expect(e.message).not.toMatch(/@/);
    }
  });
});

describe("testerKeyPart", () => {
  it("is stable, names the role and carries no part of the address", () => {
    const t: Tester = { role: "coach", email: "cora@tester.example" };
    expect(testerKeyPart(t)).toBe(testerKeyPart({ ...t }));
    expect(testerKeyPart(t)).toMatch(/^coach-[0-9a-f]{24}$/);
    expect(testerKeyPart(t)).not.toContain("cora");
    expect(testerKeyPart({ role: "coach", email: "other@tester.example" })).not.toBe(
      testerKeyPart(t),
    );
  });
});

/** Ports that record what they were asked, with a set of addresses that already hold an invite. */
function fakePorts(opts: { alreadyInvited?: readonly string[]; pending?: Record<string, string> }) {
  const calls: { invite: Tester[]; keys: string[]; revoked: string[] } = {
    invite: [],
    keys: [],
    revoked: [],
  };
  const already = new Set(opts.alreadyInvited ?? []);
  const ports: TesterPorts = {
    async invite(t, key) {
      calls.invite.push(t);
      calls.keys.push(key);
      return already.has(t.email) ? "skipped" : "invited";
    },
    async pendingInviteIds(emails) {
      return Object.entries(opts.pending ?? {})
        .filter(([email]) => emails.has(email))
        .map(([, id]) => id);
    },
    async revoke(id) {
      calls.revoked.push(id);
    },
  };
  return { ports, calls };
}

describe("applyTesters", () => {
  const testers = parseTesters(LIST);

  it("add: invites each person once, counts the ones that already hold an invite", async () => {
    const { ports, calls } = fakePorts({ alreadyInvited: ["frank@tester.example"] });
    const out = await applyTesters(testers, false, ports);
    expect(out).toEqual({ invited: 2, skipped: 1, removed: 0 });
    expect(calls.invite.map((t) => t.role)).toEqual(["admin", "front_desk", "coach"]);
    expect(calls.revoked).toEqual([]);
  });

  it("add: the idempotency keys carry no address, and the answer holds counts only", async () => {
    const { ports, calls } = fakePorts({});
    const out = await applyTesters(testers, false, ports);
    for (const k of calls.keys) expect(k).not.toMatch(/@|example|ada|frank|cora/i);
    expect(JSON.stringify(out)).not.toMatch(/@|example|ada|frank|cora/i);
  });

  it("remove: revokes only the pending invites of the listed addresses, sends nothing", async () => {
    const { ports, calls } = fakePorts({
      pending: {
        "ada.admin@tester.example": "inv_1",
        "cora@tester.example": "inv_2",
        "someone.else@tester.example": "inv_3", // not listed: never returned by the port's filter
      },
    });
    const out = await applyTesters(testers, true, ports);
    expect(out).toEqual({ invited: 0, skipped: 0, removed: 2 });
    expect(calls.revoked.sort()).toEqual(["inv_1", "inv_2"]);
    expect(calls.invite).toEqual([]);
  });

  it("remove with nothing pending does nothing", async () => {
    const { ports, calls } = fakePorts({});
    expect(await applyTesters(testers, true, ports)).toEqual({
      invited: 0,
      skipped: 0,
      removed: 0,
    });
    expect(calls.revoked).toEqual([]);
  });
});
