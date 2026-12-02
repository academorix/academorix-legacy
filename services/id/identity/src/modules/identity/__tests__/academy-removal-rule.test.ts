/**
 * The pure rules of ending access to an academy (ACA-2773, academy-removal-rule.ts): who may
 * remove whom, the sole-owner rule for leaving, what happens to each session, and the owners'
 * value-free notice about revoked API keys; the one spelling of a user id (D1) and a membership
 * the academy ended staying ended for an organization's sync (D2), and for a family-only return
 * that staff did not confirm (ACA-2769 b1).
 */

import { toPublicId, uuidv7 } from "@academorix/db";
import { describe, expect, it } from "vitest";

import {
  apiKeysRevokedIntents,
  auditActionOf,
  canonicalUserId,
  END_CAUSES,
  END_VIAS,
  endedStatusOf,
  endSteps,
  familyReturnHeld,
  heldByAcademy,
  leaveRefusal,
  planSessions,
  removalRefusal,
} from "../actions/academy-removal-rule";

const OWNER = "usr_owner";
const OWNER2 = "usr_owner2";
const ADMIN = "usr_admin";
const COACH = "usr_coach";

describe("removalRefusal", () => {
  it("lets an admin remove a coach", () => {
    expect(removalRefusal({ actorUserId: ADMIN, targetUserId: COACH, owners: [OWNER] })).toBeNull();
  });

  it("never removes the caller themself: leaving is its own action", () => {
    expect(
      removalRefusal({ actorUserId: ADMIN, targetUserId: ADMIN, owners: [OWNER] }),
    ).toMatchObject({ kind: "failed_precondition", code: "identity_remove_yourself_by_leaving" });
  });

  it("refuses an admin removing an owner", () => {
    expect(
      removalRefusal({ actorUserId: ADMIN, targetUserId: OWNER, owners: [OWNER, OWNER2] }),
    ).toMatchObject({ kind: "permission_denied", code: "identity_only_owner_removes_owner" });
  });

  it("lets one owner remove another while an owner stays", () => {
    expect(
      removalRefusal({ actorUserId: OWNER, targetUserId: OWNER2, owners: [OWNER, OWNER2] }),
    ).toBeNull();
  });

  it("never removes the academy's last owner", () => {
    // The actor is an owner on paper but the list read by the server says the target is the last.
    expect(
      removalRefusal({ actorUserId: OWNER, targetUserId: OWNER2, owners: [OWNER2, OWNER2] }),
    ).toMatchObject({ kind: "permission_denied" });
    expect(
      removalRefusal({ actorUserId: OWNER2, targetUserId: OWNER, owners: [OWNER, OWNER2] }),
    ).toBeNull();
  });
});

describe("leaveRefusal", () => {
  it("lets a member who is not an owner leave", () => {
    expect(leaveRefusal({ userId: COACH, owners: [OWNER] })).toBeNull();
  });

  it("refuses the sole owner", () => {
    expect(leaveRefusal({ userId: OWNER, owners: [OWNER] })).toMatchObject({
      kind: "failed_precondition",
      code: "identity_sole_owner_cannot_leave",
    });
    // A duplicate row for the same owner is still one owner.
    expect(leaveRefusal({ userId: OWNER, owners: [OWNER, OWNER] })).toMatchObject({
      code: "identity_sole_owner_cannot_leave",
    });
  });

  it("lets an owner leave while another owner stays", () => {
    expect(leaveRefusal({ userId: OWNER, owners: [OWNER, OWNER2] })).toBeNull();
  });
});

describe("planSessions", () => {
  const T = "ten_a";
  const OTHER = "ten_b";
  const plain = (id: string, activeTenantId: string | null) => ({
    id,
    activeTenantId,
    impersonated: false,
    hostBound: false,
  });

  it("ends every session in the academy when the person belongs nowhere else", () => {
    expect(planSessions(T, [plain("s1", T), plain("s2", T)], null)).toEqual({
      end: ["s1", "s2"],
      move: [],
      moveTo: null,
    });
  });

  it("moves the sessions to the default academy when the person still belongs to one", () => {
    expect(planSessions(T, [plain("s1", T), plain("s2", OTHER)], OTHER)).toEqual({
      end: [],
      move: ["s1"],
      moveTo: OTHER,
    });
  });

  it("always ends a support session and one bound to the academy's host", () => {
    const sessions = [
      { id: "imp", activeTenantId: T, impersonated: true, hostBound: false },
      { id: "host", activeTenantId: T, impersonated: false, hostBound: true },
      plain("s", T),
    ];
    expect(planSessions(T, sessions, OTHER)).toEqual({
      end: ["imp", "host"],
      move: ["s"],
      moveTo: OTHER,
    });
  });

  it("leaves sessions in other academies and without an academy alone", () => {
    expect(planSessions(T, [plain("x", OTHER), plain("y", null)], OTHER)).toEqual({
      end: [],
      move: [],
      moveTo: null,
    });
  });

  it("never moves a session back into the academy it is leaving", () => {
    expect(planSessions(T, [plain("s", T)], T)).toEqual({ end: ["s"], move: [], moveTo: null });
  });
});

describe("apiKeysRevokedIntents", () => {
  const base = {
    owners: [OWNER, OWNER2, OWNER],
    creatorUserId: COACH,
    dedupeKey: "tmb_1:2026-11-30T10:00:00.000Z",
    at: "2026-11-30T10:00:00.000Z",
  };

  it("tells each owner once, with a count and no name", () => {
    const intents = apiKeysRevokedIntents({ ...base, revoked: 2 });
    expect(intents.map((i) => i.recipientUserId)).toEqual([OWNER, OWNER2]);
    for (const i of intents) {
      expect(i).toMatchObject({ category: "account", kind: "access_changed" });
      expect(i.title).toBe("2 API keys were revoked");
      expect(i.body.length).toBeLessThanOrEqual(90);
      expect(i.dedupeKey).toBe(`api-keys-revoked:${base.dedupeKey}`);
      expect(JSON.stringify(i)).not.toContain(COACH);
    }
  });

  it("words one key in the singular", () => {
    const [i] = apiKeysRevokedIntents({ ...base, revoked: 1 });
    expect(i?.title).toBe("An API key was revoked");
    expect(i?.body.length).toBeLessThanOrEqual(90);
  });

  it("sends nothing for no keys, and never to the creator", () => {
    expect(apiKeysRevokedIntents({ ...base, revoked: 0 })).toEqual([]);
    const intents = apiKeysRevokedIntents({ ...base, owners: [COACH, OWNER], revoked: 3 });
    expect(intents.map((i) => i.recipientUserId)).toEqual([OWNER]);
  });
});

describe("causes", () => {
  it("maps each cause to its status and audit action", () => {
    expect(END_CAUSES.map((c) => [c, endedStatusOf(c), auditActionOf(c)])).toEqual([
      ["removed", "removed", "academy_member.removed"],
      ["left", "left", "academy_member.left"],
      ["deprovisioned", "removed", "academy_member.deprovisioned"],
      ["account_deleted", "left", "academy_member.account_deleted"],
    ]);
  });
});

/** The same id with its body upper-cased: it decodes to the same row (public ids ignore case). */
const upper = (id: string) => `usr_${id.slice("usr_".length).toUpperCase()}`;

describe("canonicalUserId (D1)", () => {
  const owner = toPublicId("user", uuidv7());

  it("puts an upper-cased or mixed-case spelling back into the one spelling", () => {
    expect(upper(owner)).not.toBe(owner);
    expect(canonicalUserId(upper(owner))).toBe(owner);
    const mixed = `${owner.slice(0, 12)}${owner.slice(12).toUpperCase()}`;
    expect(canonicalUserId(mixed)).toBe(owner);
    expect(canonicalUserId(owner)).toBe(owner);
  });

  it("answers null for anything that is not a user id", () => {
    expect(canonicalUserId("")).toBeNull();
    expect(canonicalUserId("usr_short")).toBeNull();
    expect(canonicalUserId(`ten_${owner.slice(4)}`)).toBeNull();
    expect(canonicalUserId(`USR_${owner.slice(4)}`)).toBeNull();
  });

  it("closes the owner bypass: an admin naming the owner in capitals is refused", () => {
    const admin = toPublicId("user", uuidv7());
    // The defect: the raw spelling slipped past both rules.
    expect(
      removalRefusal({ actorUserId: admin, targetUserId: upper(owner), owners: [owner] }),
    ).toBeNull();
    const target = canonicalUserId(upper(owner));
    expect(target).not.toBeNull();
    expect(
      removalRefusal({ actorUserId: admin, targetUserId: target ?? "", owners: [owner] }),
    ).toMatchObject({ code: "identity_only_owner_removes_owner" });
    expect(
      removalRefusal({ actorUserId: owner, targetUserId: target ?? "", owners: [owner] }),
    ).toMatchObject({ code: "identity_remove_yourself_by_leaving" });
  });
});

describe("heldByAcademy (D2)", () => {
  it("holds a membership the academy ended: removed by it, or left", () => {
    expect(heldByAcademy({ status: "removed", endedVia: "academy" })).toBe(true);
    expect(heldByAcademy({ status: "left", endedVia: "academy" })).toBe(true);
  });

  it("lets the organization give back what the organization took away", () => {
    expect(heldByAcademy({ status: "removed", endedVia: "organization" })).toBe(false);
  });

  it("never holds an active, pending or suspended membership, or one with no end record", () => {
    expect(heldByAcademy({ status: "active", endedVia: null })).toBe(false);
    expect(heldByAcademy({ status: "pending", endedVia: null })).toBe(false);
    expect(heldByAcademy({ status: "suspended", endedVia: "academy" })).toBe(false);
    expect(heldByAcademy({ status: "removed", endedVia: null })).toBe(false);
  });

  it("knows the two ways, in the migration's order", () => {
    expect(END_VIAS).toEqual(["academy", "organization"]);
  });
});

describe("familyReturnHeld (ACA-2769 b1)", () => {
  const endedAt = new Date("2026-11-20T10:00:00Z");
  const before = new Date("2026-11-19T10:00:00Z");
  const after = new Date("2026-11-21T10:00:00Z");
  const ended = [
    { status: "removed", endedVia: "academy", endedAt },
    { status: "left", endedVia: "academy", endedAt },
    { status: "removed", endedVia: "organization", endedAt },
    { status: "removed", endedVia: null, endedAt },
  ];

  it("keeps any ended membership ended for a family-only return staff did not confirm", () => {
    for (const m of ended) expect(familyReturnHeld(m, ["family"], null)).toBe(true);
  });

  it("lets the return through once staff confirmed it after the end", () => {
    for (const m of ended) expect(familyReturnHeld(m, ["family"], after)).toBe(false);
  });

  it("never lets a readmission from before the end cover it", () => {
    for (const m of ended) expect(familyReturnHeld(m, ["family"], before)).toBe(true);
    expect(familyReturnHeld(ended[0]!, ["family"], endedAt)).toBe(true);
  });

  it("holds an end with no recorded time unless confirmed", () => {
    const m = { status: "removed", endedVia: null, endedAt: null };
    expect(familyReturnHeld(m, ["family"], null)).toBe(true);
  });

  it("never holds a membership that did not end", () => {
    for (const status of ["active", "pending", "suspended"])
      expect(familyReturnHeld({ status, endedVia: null, endedAt: null }, ["family"], null)).toBe(
        false,
      );
  });

  it("judges any other caller as before: a staff invite, an own login, a mixed ask", () => {
    const m = ended[0]!;
    expect(familyReturnHeld(m, [], null)).toBe(false);
    expect(familyReturnHeld(m, ["athlete"], null)).toBe(false);
    expect(familyReturnHeld(m, ["family", "coach"], null)).toBe(false);
  });
});

describe("endSteps: every step of an access end runs, the first failure is the answer (ACA-2769 cv)", () => {
  it("runs the steps after a failed one and answers `none` for it", async () => {
    const heard: string[] = [];
    const steps = endSteps((step) => heard.push(step));
    const ran: string[] = [];
    const links = await steps.run(
      "guardian_links",
      async () => {
        ran.push("guardian_links");
        throw new Error("people is down");
      },
      { linksEnded: 0 },
    );
    const codes = await steps.run(
      "pickup_codes",
      async () => {
        ran.push("pickup_codes");
        return { codesCancelled: 2 };
      },
      { codesCancelled: 0 },
    );
    expect(links).toEqual({ linksEnded: 0 });
    expect(codes).toEqual({ codesCancelled: 2 });
    expect(ran).toEqual(["guardian_links", "pickup_codes"]);
    expect(steps.failed).toEqual(["guardian_links"]);
    expect(heard).toEqual(["guardian_links"]);
    expect(() => steps.rethrow()).toThrow("people is down");
  });

  it("throws the first failure, not a later one", async () => {
    const steps = endSteps();
    await steps.run("grants", () => Promise.reject(new Error("first")), null);
    await steps.run("sessions", () => Promise.reject(new Error("second")), null);
    expect(steps.failed).toEqual(["grants", "sessions"]);
    expect(() => steps.rethrow()).toThrow("first");
  });

  it("throws nothing when every step ran", async () => {
    const steps = endSteps();
    expect(await steps.run("audit", async () => 1, 0)).toBe(1);
    expect(steps.failed).toEqual([]);
    expect(() => steps.rethrow()).not.toThrow();
  });
});
