/**
 * @file pickup-blocked.test.ts
 * @description The blocked-pickup notice (ACA-3101 s7, CTO ruling 2 Dec), pure, cross-BRANCH
 * (security-tenancy-isolation-test: a scope-restricted grant sees only its subtree):
 *
 *   a north child's blocked pickup: the north lead and the root lead are told, the south lead (a
 *   branch lead of another branch) gets nothing, neither a notice nor the alert · a code that
 *   matched nobody: the leads of the session's node · a child with no node: the root's leads only ·
 *   the pickup alert person, when set, is the only lead told · no child's name for anyone (leads or
 *   guardians) in the title, the body or the data; the data carries ids and the time only.
 *
 * Purpose: pin `blockedPickupLeads` / `blockedPickupNotices`, which `verifyPickup` applies after its
 * transaction with `noticeLeads` (the shared lead rule over iam's resolve).
 * Boundary: test-only; made-up ids, paths and a made-up child, no I/O.
 * Runtime: vitest (plain).
 * Governing contract: Linear ACA-3101 (s7).
 */
import type { SafeguardingLeadGrant } from "@academorix/iam";
import { describe, expect, it } from "vitest";

import { leadsOfNodes } from "../../safeguarding/functions/lead-scope.function";
import {
  blockedPickupLeads,
  blockedPickupNotices,
  type BlockedPickup,
} from "../functions/pickup-blocked.function";

const ROOT = "t_root";
const NORTH = `${ROOT}.north`;
const SOUTH = `${ROOT}.south`;
const NORTH_U12 = `${NORTH}.u12`;
const SOUTH_U10 = `${SOUTH}.u10`;
const NOW = new Date("2026-12-02T17:05:00.000Z");

/** The made-up child: the name must never reach a notice. */
const CHILD = { id: "ath_layla", firstName: "Layla", lastName: "Mansoori" };
const NAME = /Layla|Mansoori/;

const dsl = (scopePath: string): SafeguardingLeadGrant => ({
  role: "dsl",
  scopePath,
  conditions: [],
  startsAt: null,
  expiresAt: null,
});

const ROTA = new Map<string, SafeguardingLeadGrant[]>([
  ["usr_root", [dsl(ROOT)]],
  ["usr_north", [dsl(NORTH)]],
  ["usr_south", [dsl(SOUTH)]],
]);

/** `noticeLeads`' answer over the made-up rota: a missing node asks about the root. */
const leadsFor = (paths: readonly (string | null | undefined)[]) =>
  leadsOfNodes(
    ROTA,
    paths.map((p) => p || ROOT),
    NOW,
  );

const pickup = (more: Partial<BlockedPickup> = {}): BlockedPickup => ({
  athleteId: CHILD.id,
  eventId: "evt_1",
  nodePath: NORTH_U12,
  guardianUserIds: ["usr_guardian"],
  at: NOW.toISOString(),
  pickupEventId: "pke_1",
  localTime: "21:05",
  ...more,
});

const notices = (p: BlockedPickup, alertUserId: string | null = null) =>
  blockedPickupNotices(p, blockedPickupLeads(alertUserId, leadsFor, p.nodePath));

describe("a blocked pickup tells the leads who cover the child's branch (ACA-3101 s7)", () => {
  it("a branch lead of another branch gets nothing: no notice, not on the alert", () => {
    const { intents, alert } = notices(pickup());
    expect(intents.map((i) => i.recipientUserId)).not.toContain("usr_south");
    expect(alert.recipientUserIds).not.toContain("usr_south");
  });

  it("the covering branch lead and the root lead get the notice; the guardian too", () => {
    const { intents, alert } = notices(pickup());
    expect(intents.map((i) => i.recipientUserId)).toEqual([
      "usr_north",
      "usr_root",
      "usr_guardian",
    ]);
    expect(intents.every((i) => i.kind === "pickup_blocked")).toBe(true);
    expect(alert).toMatchObject({
      kind: "pickup_blocked",
      refId: "pke_1",
      athleteId: CHILD.id,
      eventId: "evt_1",
      recipientUserIds: ["usr_north", "usr_root", "usr_guardian"],
    });
  });

  it("a south child: the south lead and the root lead, never the north lead", () => {
    const { intents } = notices(pickup({ nodePath: SOUTH_U10 }));
    expect(intents.map((i) => i.recipientUserId)).toEqual([
      "usr_root",
      "usr_south",
      "usr_guardian",
    ]);
  });

  it("a code that matched nobody: the leads of the session's node, no child, no guardian", () => {
    const { intents, alert } = notices(
      pickup({ athleteId: null, nodePath: SOUTH, guardianUserIds: [] }),
    );
    expect(intents.map((i) => i.recipientUserId)).toEqual(["usr_root", "usr_south"]);
    expect(alert).toMatchObject({ athleteId: null, recipientUserIds: ["usr_root", "usr_south"] });
  });

  it("a child with no node: the root's leads only, never a branch lead", () => {
    const { intents } = notices(pickup({ nodePath: null }));
    expect(intents.map((i) => i.recipientUserId)).toEqual(["usr_root", "usr_guardian"]);
  });

  it("the academy's pickup alert person, when set, is the only lead told", () => {
    const { intents } = notices(pickup(), "usr_desk");
    expect(intents.map((i) => i.recipientUserId)).toEqual(["usr_desk", "usr_guardian"]);
  });
});

describe("a blocked-pickup notice names no child, for anyone (ACA-3101 s7)", () => {
  it("no child's name in any title, body or data, for the leads and the guardians", () => {
    const { intents, alert } = notices(pickup());
    expect(intents.length).toBe(3);
    for (const i of intents) {
      expect(i.title, i.recipientUserId).not.toMatch(NAME);
      expect(i.body, i.recipientUserId).not.toMatch(NAME);
      expect(JSON.stringify(i.data), i.recipientUserId).not.toMatch(NAME);
      expect(JSON.stringify(i), i.recipientUserId).not.toMatch(NAME);
    }
    expect(JSON.stringify(alert)).not.toMatch(NAME);
  });

  it("the data carries ids and the time only", () => {
    for (const i of notices(pickup()).intents)
      expect(Object.keys(i.data as object).sort()).toEqual([
        "at",
        "athleteId",
        "eventId",
        "pickupEventId",
      ]);
  });
});
