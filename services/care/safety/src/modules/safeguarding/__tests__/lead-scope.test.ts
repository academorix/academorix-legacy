/**
 * @file lead-scope.test.ts
 * @description The node-scoped safeguarding lead reads (ACA-3101, CTO ruling 2 Dec), pure,
 * cross-BRANCH (security-tenancy-isolation-test: a scope-restricted grant sees only its subtree):
 *
 *   notices (late pickup, incident): a north child's notice goes to the north lead and the root
 *   lead, never the south lead; a child with no node and no child at all go to the root lead only ·
 *   athlete basics / the access log: a north lead leads north children only, a root lead every
 *   child, an empty node nobody · the access log hides a south child's case read from the north
 *   lead and shows it to the root lead; other reads are untouched · lead names: a north view names
 *   the north lead and the root lead, never the south lead; a root view names everyone · a lead
 *   outside its window, revoked, conditioned or not a `dsl` grant (owner / admin) leads nothing ·
 *   (s6) the whole-rota Ops alert names the late-pickup cron or the incident notice as its check and
 *   dedupes per academy, notice type and UTC hour · (go-live, CTO ruling 2 Dec) the academy's lead
 *   counts: branch leads only count anywhere but not academy-wide; no lead counts nothing; a root
 *   lead counts both.
 *
 * Purpose: pin the rules lead-scope.action.ts, late-pickup, incidents, athleteBasics, the access
 * log, dslNames and the requirement facts apply.
 * Boundary: test-only; made-up ids and paths, no I/O.
 * Runtime: vitest (plain).
 * Governing contract: Linear ACA-3101.
 */
import type { SafeguardingLeadGrant } from "@academorix/iam";
import { describe, expect, it } from "vitest";

import {
  SAFEGUARDING_CASE_READ,
  WHOLE_ROTA_NOTICE_CHECK,
  academyLeadCounts,
  leadsNode,
  leadsOfNodes,
  leadsWithin,
  ownLeadNodes,
  visibleAccessRows,
  wholeRotaDedupeKey,
} from "../functions/lead-scope.function";

const ROOT = "t_root";
const NORTH = `${ROOT}.north`;
const SOUTH = `${ROOT}.south`;
const NORTH_U12 = `${NORTH}.u12`;
const SOUTH_U10 = `${SOUTH}.u10`;
const NOW = new Date("2026-12-02T07:00:00.000Z");
const HOUR = 3_600_000;

const g = (
  role: string,
  scopePath: string,
  more: Partial<SafeguardingLeadGrant> = {},
): SafeguardingLeadGrant => ({
  role,
  scopePath,
  conditions: [],
  startsAt: null,
  expiresAt: null,
  ...more,
});
const dsl = (scopePath: string, more: Partial<SafeguardingLeadGrant> = {}) =>
  g("dsl", scopePath, more);

const ROTA = new Map<string, SafeguardingLeadGrant[]>([
  ["usr_root", [dsl(ROOT)]],
  ["usr_north", [dsl(NORTH)]],
  ["usr_south", [dsl(SOUTH)]],
]);

describe("notices go to the leads of the child's node plus the root's (ACA-3101)", () => {
  it("a north child: the north lead and the root lead, never the south lead", () => {
    expect(leadsOfNodes(ROTA, [NORTH_U12], NOW)).toEqual(["usr_north", "usr_root"]);
  });

  it("a south child: the south lead and the root lead, never the north lead", () => {
    expect(leadsOfNodes(ROTA, [SOUTH_U10], NOW)).toEqual(["usr_root", "usr_south"]);
  });

  it("a session with children of both branches: both branches' leads and the root's", () => {
    expect(leadsOfNodes(ROTA, [NORTH_U12, SOUTH_U10, NORTH_U12], NOW)).toEqual([
      "usr_north",
      "usr_root",
      "usr_south",
    ]);
  });

  it("the root node (a child with no node): the root lead only", () => {
    expect(leadsOfNodes(ROTA, [ROOT], NOW)).toEqual(["usr_root"]);
  });

  it("no node at all: nobody (the action asks about the root instead)", () => {
    expect(leadsOfNodes(ROTA, [], NOW)).toEqual([]);
    expect(leadsOfNodes(ROTA, [null, undefined, ""], NOW)).toEqual([]);
  });

  it("only branch leads and a child of a branch with no lead: nobody of the rota", () => {
    const branchOnly = new Map([["usr_south", [dsl(SOUTH)]]]);
    expect(leadsOfNodes(branchOnly, [NORTH_U12], NOW)).toEqual([]);
  });

  it("owner / admin grants, a lead out of its window, revoked or conditioned: never told", () => {
    const rota = new Map<string, SafeguardingLeadGrant[]>([
      ["usr_owner", [g("owner", ROOT)]],
      ["usr_admin", [g("admin", ROOT)]],
      ["usr_later", [dsl(ROOT, { startsAt: new Date(NOW.getTime() + HOUR) })]],
      ["usr_over", [dsl(ROOT, { expiresAt: new Date(NOW.getTime() - HOUR) })]],
      ["usr_revoked", [dsl(ROOT, { revokedAt: new Date(NOW.getTime() - HOUR) })]],
      ["usr_cond", [dsl(ROOT, { conditions: ["own-records"] })]],
    ]);
    expect(leadsOfNodes(rota, [NORTH_U12, ROOT], NOW)).toEqual([]);
  });
});

describe("one person leads a child's node (athleteBasics, the access log)", () => {
  it("a north lead leads north children only; a root lead every child", () => {
    expect(leadsNode([dsl(NORTH)], "usr_north", NORTH_U12, NOW)).toBe(true);
    expect(leadsNode([dsl(NORTH)], "usr_north", SOUTH_U10, NOW)).toBe(false);
    expect(leadsNode([dsl(NORTH)], "usr_north", ROOT, NOW)).toBe(false);
    for (const p of [NORTH_U12, SOUTH_U10, ROOT])
      expect(leadsNode([dsl(ROOT)], "usr_root", p, NOW)).toBe(true);
  });

  it("an empty or unknown node is led by nobody (fails closed)", () => {
    for (const p of [null, undefined, ""])
      expect(leadsNode([dsl(ROOT)], "usr_root", p, NOW)).toBe(false);
  });

  it("owner and admin never lead a child's node", () => {
    expect(leadsNode([g("owner", ROOT), g("admin", ROOT)], "usr_o", NORTH_U12, NOW)).toBe(false);
  });
});

describe("the admin access log shows a case read only to a lead of the child's node", () => {
  const rows = [
    { id: "acc_1", athleteId: "ath_north", resource: SAFEGUARDING_CASE_READ },
    { id: "acc_2", athleteId: "ath_south", resource: SAFEGUARDING_CASE_READ },
    { id: "acc_3", athleteId: "ath_south", resource: "medical_card" },
    { id: "acc_4", athleteId: "ath_north", resource: "pickup_photo" },
  ];
  const paths = new Map([
    ["ath_north", NORTH_U12],
    ["ath_south", SOUTH_U10],
  ]);
  const viewer = (grants: SafeguardingLeadGrant[], id: string) => (athleteId: string) =>
    leadsNode(grants, id, paths.get(athleteId) ?? ROOT, NOW);

  it("a north lead: the north case read, not the south one; other reads untouched", () => {
    expect(visibleAccessRows(rows, viewer([dsl(NORTH)], "usr_north")).map((r) => r.id)).toEqual([
      "acc_1",
      "acc_3",
      "acc_4",
    ]);
  });

  it("a root lead: every case read", () => {
    expect(visibleAccessRows(rows, viewer([dsl(ROOT)], "usr_root")).map((r) => r.id)).toEqual([
      "acc_1",
      "acc_2",
      "acc_3",
      "acc_4",
    ]);
  });

  it("a child the log can't place counts as the root's (a branch lead doesn't see it)", () => {
    const unplaced = [{ id: "acc_5", athleteId: "ath_gone", resource: SAFEGUARDING_CASE_READ }];
    expect(visibleAccessRows(unplaced, viewer([dsl(NORTH)], "usr_north"))).toEqual([]);
    expect(visibleAccessRows(unplaced, viewer([dsl(ROOT)], "usr_root"))).toEqual(unplaced);
  });

  it("an admin (no lead grant): no case read at all", () => {
    expect(
      visibleAccessRows(rows, viewer([g("admin", ROOT)], "usr_admin")).map((r) => r.id),
    ).toEqual(["acc_3", "acc_4"]);
  });
});

describe("lead names and counts are scoped to the node asked about (dslNames, leadCount)", () => {
  it("a north view names the north lead and the root lead, never the south lead", () => {
    expect(leadsWithin(ROTA, [NORTH], NOW)).toEqual(["usr_north", "usr_root"]);
    expect(leadsWithin(ROTA, [NORTH_U12], NOW)).toEqual(["usr_north", "usr_root"]);
  });

  it("a root view names every lead (a branch lead is inside the root)", () => {
    expect(leadsWithin(ROTA, [ROOT], NOW)).toEqual(["usr_north", "usr_root", "usr_south"]);
  });

  it("no node asked: no names", () => {
    expect(leadsWithin(ROTA, [], NOW)).toEqual([]);
    expect(leadsWithin(ROTA, [null, ""], NOW)).toEqual([]);
  });

  it("a branch lead out of its window is not named, even from the root", () => {
    const rota = new Map([
      ["usr_north", [dsl(NORTH, { expiresAt: new Date(NOW.getTime() - HOUR) })]],
    ]);
    expect(leadsWithin(rota, [ROOT], NOW)).toEqual([]);
  });

  it("leadCount asks about the root: only root leads count, a branch lead doesn't", () => {
    expect(leadsOfNodes(ROTA, [ROOT], NOW)).toHaveLength(1);
    expect(leadsOfNodes(new Map([["usr_north", [dsl(NORTH)]]]), [ROOT], NOW)).toHaveLength(0);
  });

  it("the nodes a lead's own view is about: their lead grants in force only", () => {
    expect(
      ownLeadNodes(
        [dsl(NORTH), g("coach", SOUTH), dsl(SOUTH, { expiresAt: new Date(NOW.getTime() - HOUR) })],
        "usr_north",
        NOW,
      ),
    ).toEqual([NORTH]);
    expect(ownLeadNodes([g("admin", ROOT)], "usr_admin", NOW)).toEqual([]);
  });
});

describe("the academy's lead counts for go-live (ACA-3101, CTO ruling 2 Dec)", () => {
  it("branch leads only: two leads anywhere, none academy-wide", () => {
    const rota = new Map([
      ["usr_north", [dsl(NORTH)]],
      ["usr_south", [dsl(SOUTH)]],
    ]);
    expect(academyLeadCounts(rota, ROOT, NOW)).toEqual({ root: 0, any: 2 });
  });

  it("no lead (an admin, a coach, an expired or revoked lead grant): nothing counts", () => {
    const rota = new Map([
      ["usr_admin", [g("admin", ROOT)]],
      ["usr_coach", [g("coach", NORTH)]],
      ["usr_old", [dsl(NORTH, { expiresAt: new Date(NOW.getTime() - HOUR) })]],
    ]);
    expect(academyLeadCounts(rota, ROOT, NOW)).toEqual({ root: 0, any: 0 });
    expect(academyLeadCounts(new Map(), ROOT, NOW)).toEqual({ root: 0, any: 0 });
  });

  it("a root lead counts academy-wide and anywhere; branch leads add to anywhere only", () => {
    expect(academyLeadCounts(new Map([["usr_root", [dsl(ROOT)]]]), ROOT, NOW)).toEqual({
      root: 1,
      any: 1,
    });
    expect(academyLeadCounts(ROTA, ROOT, NOW)).toEqual({ root: 1, any: 3 });
  });

  it("a lead of another academy's tree counts nowhere here; no root asks about nothing", () => {
    const rota = new Map([["usr_other", [dsl("t_other"), dsl("t_other.east")]]]);
    expect(academyLeadCounts(rota, ROOT, NOW)).toEqual({ root: 0, any: 0 });
    expect(academyLeadCounts(ROTA, "", NOW)).toEqual({ root: 0, any: 0 });
    expect(academyLeadCounts(ROTA, null, NOW)).toEqual({ root: 0, any: 0 });
  });
});

describe("the whole-rota Ops alert (ACA-3101 s6)", () => {
  it("names the notice's check, never a case or a person", () => {
    expect(WHOLE_ROTA_NOTICE_CHECK).toEqual({
      late_pickup: "safety-late-pickups",
      incident: "safety-incident-notice",
      pickup_blocked: "safety-pickup-blocked-notice",
    });
  });

  it("dedupes once per academy, notice type and UTC hour", () => {
    const at = (iso: string) => new Date(iso);
    const k = wholeRotaDedupeKey("t_1", "late_pickup", at("2026-12-02T07:05:00.000Z"));
    expect(k).toBe("safety.notice-whole-rota:t_1:late_pickup:2026-12-02T07");
    expect(wholeRotaDedupeKey("t_1", "late_pickup", at("2026-12-02T07:55:00.000Z"))).toBe(k);
    expect(wholeRotaDedupeKey("t_1", "late_pickup", at("2026-12-02T08:00:00.000Z"))).not.toBe(k);
    expect(wholeRotaDedupeKey("t_1", "incident", at("2026-12-02T07:05:00.000Z"))).not.toBe(k);
    expect(wholeRotaDedupeKey("t_2", "late_pickup", at("2026-12-02T07:05:00.000Z"))).not.toBe(k);
  });
});
