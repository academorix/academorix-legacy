import { describe, expect, it } from "vitest";

import { AUDIT_ACTIONS } from "@academorix/audit";

import {
  BREAK_GLASS_AUDIT_ACTION,
  breakGlassAuditMessages,
  breakGlassNotices,
  domainLapsedNotices,
} from "../actions/org-break-glass";

/* Who hears about a break-glass sign-in, and where (org-break-glass.ts). */

const AT = "2026-11-28T08:42:00.000Z";
const base = {
  accountId: "acc_elite",
  actorUserId: "usr_khalid",
  academyIds: ["ten_riyadh", "ten_dubai", "ten_abudhabi"],
  at: AT,
};

describe("break-glass notices", () => {
  it("tells the other owners and admins, never the owner who signed in nor a viewer", () => {
    const notices = breakGlassNotices({
      ...base,
      members: [
        { userId: "usr_khalid", role: "owner", academyIds: null },
        { userId: "usr_mariam", role: "admin", academyIds: null },
        { userId: "usr_omar", role: "owner", academyIds: null },
        { userId: "usr_noor", role: "viewer", academyIds: null },
      ],
    });
    expect(notices.map((n) => n.intent.recipientUserId)).toEqual(["usr_mariam", "usr_omar"]);
    for (const n of notices) {
      expect(n.tenantId).toBe("ten_abudhabi");
      expect(n.intent).toMatchObject({
        category: "account",
        kind: "organization_break_glass",
        data: { via: "passkey" },
        dedupeKey: `organization-break-glass:acc_elite:usr_khalid:${AT}`,
      });
      // Ids only: no name, address or device in what is shown.
      expect(`${n.intent.title} ${n.intent.body}`).not.toMatch(/khalid|@|Dubai/i);
    }
  });

  it("delivers in the first academy of the recipient's reach, and skips one with none", () => {
    const notices = breakGlassNotices({
      ...base,
      members: [
        { userId: "usr_mariam", role: "admin", academyIds: ["ten_riyadh", "ten_dubai"] },
        { userId: "usr_sara", role: "admin", academyIds: [] },
        { userId: "usr_yusuf", role: "admin", academyIds: ["ten_gone"] },
      ],
    });
    expect(notices).toHaveLength(1);
    expect(notices[0]).toMatchObject({ tenantId: "ten_dubai" });
  });

  it("an organization with no academy has nowhere to deliver", () => {
    expect(
      breakGlassNotices({
        ...base,
        academyIds: [],
        members: [{ userId: "usr_mariam", role: "admin", academyIds: null }],
      }),
    ).toEqual([]);
  });
});

describe("break-glass audit lines", () => {
  const roots = new Map([
    ["ten_riyadh", "root.riyadh"],
    ["ten_dubai", "root.dubai"],
  ]);

  it("writes one line per academy of the organization: actor, organization, time, ids only", () => {
    const lines = breakGlassAuditMessages({
      accountId: "acc_elite",
      actorUserId: "usr_khalid",
      roots,
      at: AT,
      requestId: "evt_1",
    });
    expect(lines.map((l) => [l.tenantId, l.scopePath])).toEqual([
      ["ten_dubai", "root.dubai"],
      ["ten_riyadh", "root.riyadh"],
    ]);
    for (const l of lines) {
      expect(l).toMatchObject({
        version: 1,
        action: "organization.break_glass_sign_in",
        actor: { userId: "usr_khalid", personId: null, role: "owner", onBehalfOf: null },
        target: {
          type: "user",
          id: "usr_khalid",
          label: null,
          parent: { type: "organization", id: "acc_elite" },
        },
        changes: [],
        reason: null,
        ipHash: null,
        uaHash: null,
        occurredAt: AT,
        dedupeKey: `organization-break-glass:acc_elite:usr_khalid:${AT}`,
      });
      // No name, address or device: the actor reads by role.
      expect(JSON.stringify(l)).not.toMatch(/khalid haddad|@|Dubai Sports/i);
    }
  });

  it("uses an action the audit catalogue knows (the subscriber refuses unknown ones)", () => {
    expect(Object.keys(AUDIT_ACTIONS)).toContain(BREAK_GLASS_AUDIT_ACTION);
  });

  it("writes nothing for an organization with no academy, and skips one with no root", () => {
    const none = { accountId: "acc_elite", actorUserId: "usr_khalid", at: AT, requestId: "evt_1" };
    expect(breakGlassAuditMessages({ ...none, roots: new Map() })).toEqual([]);
    expect(
      breakGlassAuditMessages({ ...none, roots: new Map([["ten_dubai", ""]]) }).map(
        (l) => l.tenantId,
      ),
    ).toEqual([]);
  });
});

describe("lapsed-domain notices (auth realm r3)", () => {
  it("tells every owner and admin, never a viewer, with the domain and the count only", () => {
    const notices = domainLapsedNotices({
      accountId: "acc_elite",
      domain: "elitegroup.ae",
      people: 2,
      academyIds: base.academyIds,
      at: AT,
      members: [
        { userId: "usr_khalid", role: "owner", academyIds: null },
        { userId: "usr_mariam", role: "admin", academyIds: ["ten_riyadh"] },
        { userId: "usr_noor", role: "viewer", academyIds: null },
        { userId: "usr_sara", role: "admin", academyIds: [] },
      ],
    });
    expect(notices.map((n) => [n.intent.recipientUserId, n.tenantId])).toEqual([
      ["usr_khalid", "ten_abudhabi"],
      ["usr_mariam", "ten_riyadh"],
    ]);
    for (const n of notices) {
      expect(n.intent).toMatchObject({
        category: "account",
        kind: "organization_domain_lapsed",
        data: { domain: "elitegroup.ae", people: 2 },
        dedupeKey: "organization-domain-lapsed:acc_elite:elitegroup.ae:2026-11-28",
      });
      expect(n.intent.body.length).toBeLessThanOrEqual(90);
      expect(`${n.intent.title} ${n.intent.body}`).not.toMatch(/khalid|mariam|@/i);
    }
  });
});
