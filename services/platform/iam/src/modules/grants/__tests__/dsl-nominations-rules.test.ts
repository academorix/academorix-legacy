/**
 * @file dsl-nominations-rules.test.ts
 * @description Pure tests of the safeguarding-lead naming rules (ACA-2881): self refused, the
 * round trip refused in every shape (direct, through a chain, through a pending nominator, after a
 * decline), one open offer at a time, expiry at 7 days, and who counts as active staff or as a
 * lead already. ACA-2885: the lineage through direct `dsl` grants, the 90-day confirmation (who
 * needs one, who may confirm, which confirmation a grant may spend), candidates from active
 * membership, and notices to academy-wide owners and admins only. ACA-2886: one open request per
 * position (lead and deputy side by side, never two for one person), who holds each position now,
 * which grant a Change takes back, and the training filter. ACA-2885 B2: what counts as giving a
 * grant more time (an ended grant brought back, a later or open end; never an earlier one).
 * ACA-2894: an owner made in the last 90 days by someone in the grant is not a different owner
 * (`selfMadeOwners`), through a chain too, with a mutation per fact. ACA-2910: only an academy-wide,
 * unconditioned `dsl` grant in force is a lead (`holdsDslRole`, `isDslHolderGrant`, candidates),
 * and a restricted grant's conditions change only with the right to give it, never to widen it
 * (`conditionChangeRefusal`). Runs without Encore (no database, no clients).
 *
 * Purpose: pin each rule of dsl-nominations-rules.ts on its own, including mutation-style cases
 * that flip a single fact and expect the opposite answer.
 * Boundary: imports only the pure rules file; never a service, a client or the database.
 * Runtime: vitest (node).
 * Governing contract: Linear ACA-2881 (CTO ruling 30 Nov, option c); ACA-2885; ACA-2886; ACA-2894;
 * ACA-2910.
 */
import { describe, expect, it } from "vitest";

import {
  academyWide,
  CONFIRM_WINDOW_DAYS,
  CONFIRMATION_DAYS,
  conditionChangeRefusal,
  confirmationExpiresAt,
  confirmerRefusal,
  confirmRefusal,
  currentHolder,
  dslGrantCheck,
  effectiveStatus,
  eligibleCandidates,
  extendsInTime,
  excludedConfirmers,
  expiresAtFrom,
  holdsDslRole,
  isActiveStaff,
  isDslHolderGrant,
  isRotaLeadGrant,
  isOpen,
  isRoundTrip,
  isUpstream,
  LINEAGE_MAX_DEPTH,
  lineageLinks,
  nominationRefusal,
  NOMINATION_DAYS,
  recentlyNominatedOrCancelled,
  replacedGrant,
  splitByTraining,
  trainingExclusion,
  usableConfirmation,
  waitingRequest,
  type ConfirmationFact,
  type DslGrantEdge,
  type DslPosition,
  type GrantFact,
  type HeldGrantFact,
  type NominationFact,
  type NominationStatus,
  type OwnerGrantFact,
  type TrainingFact,
  partyConfirmers,
  selfMadeOwners,
} from "../actions/dsl-nominations-rules";

const NOW = new Date("2026-11-30T10:00:00.000Z");
const LATER = new Date(NOW.getTime() + 86_400_000);
const EARLIER = new Date(NOW.getTime() - 86_400_000);

let seq = 0;
/** One offer `by` → `to`, open for a day unless told otherwise. */
const offer = (
  by: string,
  to: string,
  status: NominationStatus = "pending",
  expiresAt: Date = LATER,
  position: DslPosition = "lead",
): NominationFact => ({
  id: `dsn_${++seq}`,
  nominatedBy: by,
  nomineeUserId: to,
  position,
  grantId: null,
  status,
  createdAt: new Date(expiresAt.getTime() - 7 * 86_400_000),
  expiresAt,
  decidedBy: null,
  decidedAt: null,
});

/** The academy root the lead checks read (ACA-2910: a holder's `dsl` grant sits on it). */
const ROOT_PATH = "t_root";

/** A grant of role `r` on the academy root, in force and unconditioned unless told otherwise. */
const role = (r: string | null, over: Partial<GrantFact> = {}): GrantFact => ({
  role: r,
  startsAt: null,
  expiresAt: null,
  revokedAt: null,
  scopePath: ROOT_PATH,
  conditions: [],
  ...over,
});

describe("expiry", () => {
  it("an offer runs for exactly 7 days", () => {
    expect(NOMINATION_DAYS).toBe(7);
    expect(expiresAtFrom(NOW).getTime() - NOW.getTime()).toBe(7 * 86_400_000);
  });

  it("a pending offer past its end reads as expired; at the instant it ends it is closed", () => {
    expect(effectiveStatus(offer("usr_a", "usr_b"), NOW)).toBe("pending");
    expect(effectiveStatus(offer("usr_a", "usr_b", "pending", EARLIER), NOW)).toBe("expired");
    expect(effectiveStatus(offer("usr_a", "usr_b", "pending", NOW), NOW)).toBe("expired");
    expect(isOpen(offer("usr_a", "usr_b", "pending", NOW), NOW)).toBe(false);
  });

  it("an answered offer keeps its status, whatever its end", () => {
    for (const s of ["accepted", "declined", "cancelled"] as const)
      expect(effectiveStatus(offer("usr_a", "usr_b", s, EARLIER), NOW)).toBe(s);
  });
});

describe("self", () => {
  it("nobody can name themself", () => {
    expect(
      nominationRefusal({
        nominator: "usr_a",
        nominee: "usr_a",
        nominations: [],
        dslGrants: [],
        now: NOW,
      }),
    ).toBe("self");
  });

  it("self wins over every other refusal", () => {
    const busy = [offer("usr_a", "usr_b"), offer("usr_a", "usr_c", "accepted")];
    expect(
      nominationRefusal({
        nominator: "usr_a",
        nominee: "usr_a",
        nominations: busy,
        dslGrants: [],
        now: NOW,
      }),
    ).toBe("self");
  });
});

describe("round trip", () => {
  it("A asks B and B accepts: B can't ask A", () => {
    const n = [offer("usr_a", "usr_b", "accepted")];
    expect(
      nominationRefusal({
        nominator: "usr_b",
        nominee: "usr_a",
        nominations: n,
        dslGrants: [],
        now: NOW,
      }),
    ).toBe("round_trip");
  });

  it("A asks B and it is still open: B can't ask A (A is a pending nominator)", () => {
    const n = [offer("usr_a", "usr_b")];
    expect(
      nominationRefusal({
        nominator: "usr_b",
        nominee: "usr_a",
        nominations: n,
        dslGrants: [],
        now: NOW,
      }),
    ).toBe("round_trip");
  });

  it("A asked B and B declined or it was cancelled or ran out: B still can't ask A", () => {
    for (const status of ["declined", "cancelled", "expired"] as const) {
      const n = [offer("usr_a", "usr_b", status, EARLIER)];
      expect(
        nominationRefusal({
          nominator: "usr_b",
          nominee: "usr_a",
          nominations: n,
          dslGrants: [],
          now: NOW,
        }),
        status,
      ).toBe("round_trip");
    }
  });

  it("through a chain: A asks B, B asks C, then C can't ask A or B", () => {
    const n = [offer("usr_a", "usr_b", "accepted"), offer("usr_b", "usr_c", "accepted")];
    for (const back of ["usr_a", "usr_b"])
      expect(
        nominationRefusal({
          nominator: "usr_c",
          nominee: back,
          nominations: n,
          dslGrants: [],
          now: NOW,
        }),
        back,
      ).toBe("round_trip");
  });

  it("someone with an open offer of their own out can't be asked, whoever asked them", () => {
    const n = [offer("usr_a", "usr_b")];
    expect(
      isRoundTrip({ giver: "usr_c", subject: "usr_a", nominations: n, dslGrants: [], now: NOW }),
    ).toBe(true);
  });

  it("an open offer that ran out no longer makes its sender a pending nominator", () => {
    const n = [offer("usr_a", "usr_b", "pending", EARLIER)];
    expect(
      isRoundTrip({ giver: "usr_c", subject: "usr_a", nominations: n, dslGrants: [], now: NOW }),
    ).toBe(false);
  });

  it("downstream is fine: A asked B, and A may ask C; C, unrelated, may ask A", () => {
    const n = [offer("usr_a", "usr_b", "accepted")];
    expect(
      nominationRefusal({
        nominator: "usr_a",
        nominee: "usr_c",
        nominations: n,
        dslGrants: [],
        now: NOW,
      }),
    ).toBeNull();
    expect(
      nominationRefusal({
        nominator: "usr_c",
        nominee: "usr_a",
        nominations: n,
        dslGrants: [],
        now: NOW,
      }),
    ).toBeNull();
  });

  it("mutation: the same chain with one link pointing elsewhere is no round trip", () => {
    const linked = [offer("usr_a", "usr_b", "accepted"), offer("usr_b", "usr_c", "accepted")];
    const broken = [offer("usr_a", "usr_b", "accepted"), offer("usr_x", "usr_c", "accepted")];
    expect(isUpstream("usr_a", "usr_c", linked)).toBe(true);
    expect(isUpstream("usr_a", "usr_c", broken)).toBe(false);
  });

  it("a cycle in the history never loops, and the walk is bounded", () => {
    const n = [offer("usr_a", "usr_b", "accepted"), offer("usr_b", "usr_a", "accepted")];
    expect(isUpstream("usr_z", "usr_a", n)).toBe(false);
    const chain: NominationFact[] = [];
    for (let i = 0; i < LINEAGE_MAX_DEPTH + 5; i++)
      chain.push(offer(`usr_${i + 1}`, `usr_${i}`, "accepted"));
    expect(isUpstream("usr_3", "usr_0", chain)).toBe(true);
    expect(isUpstream(`usr_${LINEAGE_MAX_DEPTH + 4}`, "usr_0", chain)).toBe(false);
  });
});

describe("one open offer at a time", () => {
  it("an open offer elsewhere in the academy refuses a new one", () => {
    const n = [offer("usr_a", "usr_b")];
    expect(
      nominationRefusal({
        nominator: "usr_a",
        nominee: "usr_c",
        nominations: n,
        dslGrants: [],
        now: NOW,
      }),
    ).toBe("pending_exists");
  });

  it("once it is answered, cancelled or run out, a new one may go", () => {
    for (const [status, end] of [
      ["accepted", LATER],
      ["declined", LATER],
      ["cancelled", LATER],
      ["pending", EARLIER],
    ] as const) {
      const n = [offer("usr_a", "usr_b", status, end)];
      expect(
        nominationRefusal({
          nominator: "usr_a",
          nominee: "usr_c",
          nominations: n,
          dslGrants: [],
          now: NOW,
        }),
        status,
      ).toBeNull();
    }
  });

  it("no history at all: allowed", () => {
    expect(
      nominationRefusal({
        nominator: "usr_a",
        nominee: "usr_b",
        nominations: [],
        dslGrants: [],
        now: NOW,
      }),
    ).toBeNull();
  });
});

describe("active staff and leads", () => {
  it("a staff role in force is active staff; a family role or none is not", () => {
    expect(isActiveStaff([role("coach")], NOW)).toBe(true);
    expect(isActiveStaff([role("front_desk")], NOW)).toBe(true);
    expect(isActiveStaff([role("custom:rol_1")], NOW)).toBe(true);
    for (const family of ["guardian", "parent_guardian", "athlete"])
      expect(isActiveStaff([role(family)], NOW), family).toBe(false);
    expect(isActiveStaff([role(null)], NOW)).toBe(false);
    expect(isActiveStaff([], NOW)).toBe(false);
  });

  it("a revoked, ended or not yet started staff grant does not count", () => {
    expect(isActiveStaff([role("coach", { revokedAt: EARLIER })], NOW)).toBe(false);
    expect(isActiveStaff([role("coach", { expiresAt: NOW })], NOW)).toBe(false);
    expect(isActiveStaff([role("coach", { startsAt: LATER })], NOW)).toBe(false);
    expect(isActiveStaff([role("coach", { expiresAt: LATER, startsAt: EARLIER })], NOW)).toBe(true);
  });

  it("a dsl grant in force makes a lead; a revoked one does not", () => {
    expect(holdsDslRole([role("dsl")], ROOT_PATH, NOW)).toBe(true);
    expect(holdsDslRole([role("dsl", { revokedAt: EARLIER })], ROOT_PATH, NOW)).toBe(false);
    expect(holdsDslRole([role("coach")], ROOT_PATH, NOW)).toBe(false);
  });

  it("ACA-2910: a conditioned dsl grant never makes a lead (mutation: drop the condition)", () => {
    for (const c of ["own-records", "own-teams", "own-children"])
      expect(holdsDslRole([role("dsl", { conditions: [c] })], ROOT_PATH, NOW), c).toBe(false);
    expect(
      holdsDslRole([role("dsl", { conditions: ["own-records", "own-teams"] })], ROOT_PATH, NOW),
    ).toBe(false);
    expect(holdsDslRole([role("dsl", { conditions: [] })], ROOT_PATH, NOW)).toBe(true);
    // The same person counts once they also hold it without a condition.
    expect(
      holdsDslRole([role("dsl", { conditions: ["own-records"] }), role("dsl")], ROOT_PATH, NOW),
    ).toBe(true);
  });

  it("ACA-2910: only a dsl grant on the academy root is in reach; a branch one is not", () => {
    expect(holdsDslRole([role("dsl", { scopePath: `${ROOT_PATH}.north` })], ROOT_PATH, NOW)).toBe(
      false,
    );
    // Mutation: a path that merely starts with the root's is still not the root.
    expect(holdsDslRole([role("dsl", { scopePath: `${ROOT_PATH}x` })], ROOT_PATH, NOW)).toBe(false);
    // Another academy's root is never this one's.
    expect(holdsDslRole([role("dsl", { scopePath: "t_other" })], ROOT_PATH, NOW)).toBe(false);
  });

  it("ACA-2910: an ended or not yet started dsl grant is not a lead either", () => {
    expect(holdsDslRole([role("dsl", { expiresAt: NOW })], ROOT_PATH, NOW)).toBe(false);
    expect(holdsDslRole([role("dsl", { startsAt: LATER })], ROOT_PATH, NOW)).toBe(false);
    expect(
      holdsDslRole([role("dsl", { startsAt: EARLIER, expiresAt: LATER })], ROOT_PATH, NOW),
    ).toBe(true);
  });

  it("ACA-2910: isDslHolderGrant reads the role, the node, the conditions and the dates", () => {
    // The drawer and the accept path ask on the academy root (ACA-3088: pass the root).
    const root = { scopePath: ROOT_PATH };
    expect(isDslHolderGrant(role("dsl"), root, NOW)).toBe(true);
    expect(isDslHolderGrant(role("admin"), root, NOW)).toBe(false);
    expect(isDslHolderGrant(role("dsl", { conditions: ["own-records"] }), root, NOW)).toBe(false);
    expect(isDslHolderGrant(role("dsl", { scopePath: `${ROOT_PATH}.a` }), root, NOW)).toBe(false);
    expect(isDslHolderGrant(role("dsl", { revokedAt: EARLIER }), root, NOW)).toBe(false);
  });

  it("ACA-3088: a branch dsl grant leads its own branch's nodes, never the root's", () => {
    const branch = role("dsl", { scopePath: `${ROOT_PATH}.a` });
    expect(isDslHolderGrant(branch, { scopePath: `${ROOT_PATH}.a.u12` }, NOW)).toBe(true);
    expect(isDslHolderGrant(branch, { scopePath: `${ROOT_PATH}.b` }, NOW)).toBe(false);
    expect(isRotaLeadGrant(branch, NOW)).toBe(true);
    expect(isRotaLeadGrant(role("dsl", { conditions: ["own-records"] }), NOW)).toBe(false);
    expect(isRotaLeadGrant(role("dsl", { revokedAt: EARLIER }), NOW)).toBe(false);
    expect(holdsDslRole([branch], ROOT_PATH, NOW)).toBe(false);
  });
});

// ─────────────────────────────── ACA-2885 hardening ───────────────────────────────

const DAY = 86_400_000;
const daysAgo = (d: number) => new Date(NOW.getTime() - d * DAY);

/** An offer `by` → `to` made `d` days ago, with its outcome. */
const made = (
  by: string,
  to: string,
  d: number,
  status: NominationStatus = "declined",
  decided: { by: string; daysAgo: number } | null = null,
): NominationFact => ({
  id: `dsn_${++seq}`,
  nominatedBy: by,
  nomineeUserId: to,
  position: "lead",
  grantId: null,
  status,
  createdAt: daysAgo(d),
  expiresAt: new Date(daysAgo(d).getTime() + 7 * DAY),
  decidedBy: decided?.by ?? null,
  decidedAt: decided ? daysAgo(decided.daysAgo) : null,
});

const gave = (givenBy: string, subject: string): DslGrantEdge => ({ givenBy, subject });

describe("lineage through direct dsl grants (chains)", () => {
  it("three admins: A asks B, B gives C dsl directly, then C can't give it to A", () => {
    const n = [offer("usr_a", "usr_b", "accepted")];
    const g = [gave("usr_b", "usr_c")];
    expect(
      isRoundTrip({ giver: "usr_c", subject: "usr_a", nominations: n, dslGrants: g, now: NOW }),
    ).toBe(true);
    // Mutation: without the direct grant the chain is cut and C may give it to A.
    expect(
      isRoundTrip({ giver: "usr_c", subject: "usr_a", nominations: n, dslGrants: [], now: NOW }),
    ).toBe(false);
  });

  it("direct grants alone form a chain: X gives Y, Y gives Z, then Z can't give X or Y", () => {
    const g = [gave("usr_x", "usr_y"), gave("usr_y", "usr_z")];
    for (const back of ["usr_x", "usr_y"])
      expect(
        isRoundTrip({ giver: "usr_z", subject: back, nominations: [], dslGrants: g, now: NOW }),
        back,
      ).toBe(true);
    // Downstream stays fine: X may give it to someone new.
    expect(
      isRoundTrip({ giver: "usr_x", subject: "usr_w", nominations: [], dslGrants: g, now: NOW }),
    ).toBe(false);
  });

  it("the nomination refusal reads direct grants too", () => {
    expect(
      nominationRefusal({
        nominator: "usr_y",
        nominee: "usr_x",
        nominations: [],
        dslGrants: [gave("usr_x", "usr_y")],
        now: NOW,
      }),
    ).toBe("round_trip");
  });

  it("a grant someone gave themself is no link (it never makes anyone upstream)", () => {
    expect(lineageLinks([], [gave("usr_f", "usr_f")])).toEqual([]);
    expect(
      isRoundTrip({
        giver: "usr_f",
        subject: "usr_b",
        nominations: [],
        dslGrants: [gave("usr_f", "usr_f")],
        now: NOW,
      }),
    ).toBe(false);
  });
});

describe("the 90-day window", () => {
  it("is 90 days, and a confirmation request lasts 7", () => {
    expect(CONFIRM_WINDOW_DAYS).toBe(90);
    expect(CONFIRMATION_DAYS).toBe(7);
    expect(confirmationExpiresAt(NOW).getTime() - NOW.getTime()).toBe(7 * DAY);
  });

  it("asking anyone inside the window counts, whatever became of the request", () => {
    for (const status of ["pending", "accepted", "declined", "cancelled", "expired"] as const)
      expect(
        recentlyNominatedOrCancelled("usr_a", [made("usr_a", "usr_b", 89, status)], NOW),
        status,
      ).toBe(true);
  });

  it("boundary: 89.9 days ago counts; exactly 90 days or more does not", () => {
    expect(recentlyNominatedOrCancelled("usr_a", [made("usr_a", "usr_b", 89.9)], NOW)).toBe(true);
    expect(recentlyNominatedOrCancelled("usr_a", [made("usr_a", "usr_b", 90)], NOW)).toBe(false);
    expect(recentlyNominatedOrCancelled("usr_a", [made("usr_a", "usr_b", 91)], NOW)).toBe(false);
  });

  it("cancelling someone else's request inside the window counts, by who cancelled it", () => {
    const old = made("usr_o", "usr_b", 200, "cancelled", { by: "usr_c", daysAgo: 10 });
    expect(recentlyNominatedOrCancelled("usr_c", [old], NOW)).toBe(true);
    // Mutation: the same cancel 95 days ago no longer counts.
    const older = made("usr_o", "usr_b", 200, "cancelled", { by: "usr_c", daysAgo: 95 });
    expect(recentlyNominatedOrCancelled("usr_c", [older], NOW)).toBe(false);
  });

  it("a cancel by someone else does not count for a person who only asked or was asked (ACA-2911 mutant: cancel by anyone)", () => {
    // usr_x cancelled usr_o's request to usr_b 10 days ago: it counts for usr_x only, never for
    // the person who asked (usr_o, who asked 200 days ago) or the person asked (usr_b).
    const n = [made("usr_o", "usr_b", 200, "cancelled", { by: "usr_x", daysAgo: 10 })];
    expect(recentlyNominatedOrCancelled("usr_x", n, NOW)).toBe(true);
    expect(recentlyNominatedOrCancelled("usr_o", n, NOW)).toBe(false);
    expect(recentlyNominatedOrCancelled("usr_b", n, NOW)).toBe(false);
    // And an open or answered (not cancelled) request carries no canceller at all.
    const answered = [made("usr_o", "usr_b", 200, "declined", { by: "usr_x", daysAgo: 10 })];
    expect(recentlyNominatedOrCancelled("usr_x", answered, NOW)).toBe(false);
  });

  it("being asked, declining or accepting is not asking or cancelling", () => {
    const n = [
      made("usr_o", "usr_c", 5, "declined", { by: "usr_c", daysAgo: 4 }),
      made("usr_o", "usr_c", 3, "accepted", { by: "usr_c", daysAgo: 2 }),
    ];
    expect(recentlyNominatedOrCancelled("usr_c", n, NOW)).toBe(false);
  });
});

/** A confirmation for `subject` given by `grantor` through `via`. */
const conf = (over: Partial<ConfirmationFact> = {}): ConfirmationFact => ({
  id: `dgc_${++seq}`,
  subject: "usr_a",
  grantor: "usr_g",
  via: "grant",
  nominationId: null,
  status: "confirmed",
  expiresAt: LATER,
  confirmedBy: "usr_o2",
  ...over,
});

describe("who may confirm", () => {
  const n = [made("usr_a", "usr_b", 10), made("usr_n", "usr_a", 20), made("usr_q", "usr_a", 120)];

  it("never the grantee, the giver, the person who asked them, or anyone who asked them lately", () => {
    const ex = excludedConfirmers({
      subject: "usr_a",
      grantor: "usr_g",
      nominator: "usr_k",
      nominations: n,
      ownerGrants: [],
      rootPath: "t_abc",
      now: NOW,
    });
    for (const id of ["usr_a", "usr_g", "usr_k", "usr_n"]) expect(ex.has(id), id).toBe(true);
    // Someone who asked them 120 days ago, or an unrelated owner, is not excluded.
    expect(ex.has("usr_q")).toBe(false);
    expect(ex.has("usr_o2")).toBe(false);
  });

  it("the same owner (the giver) is refused; a different academy-wide owner passes", () => {
    const owners = new Set(["usr_g", "usr_o2"]);
    const excluded = excludedConfirmers({
      subject: "usr_a",
      grantor: "usr_g",
      nominator: null,
      nominations: n,
      ownerGrants: [],
      rootPath: "t_abc",
      now: NOW,
    });
    const waiting = conf({ status: "requested", confirmedBy: null });
    expect(
      confirmRefusal({ confirmer: "usr_g", confirmation: waiting, owners, excluded, now: NOW }),
    ).toBe("excluded");
    expect(
      confirmRefusal({ confirmer: "usr_a", confirmation: waiting, owners, excluded, now: NOW }),
    ).toBe("not_owner");
    expect(
      confirmRefusal({ confirmer: "usr_o2", confirmation: waiting, owners, excluded, now: NOW }),
    ).toBeNull();
    // Mutation: an admin who is not an owner can't confirm.
    expect(
      confirmRefusal({
        confirmer: "usr_o2",
        confirmation: waiting,
        owners: new Set(["usr_g"]),
        excluded,
        now: NOW,
      }),
    ).toBe("not_owner");
  });

  it("who may confirm at all does not depend on the request's state", () => {
    const owners = new Set(["usr_o2", "usr_g"]);
    const excluded = new Set(["usr_g"]);
    expect(confirmerRefusal({ confirmer: "usr_o2", owners, excluded })).toBeNull();
    expect(confirmerRefusal({ confirmer: "usr_g", owners, excluded })).toBe("excluded");
    expect(confirmerRefusal({ confirmer: "usr_x", owners, excluded })).toBe("not_owner");
  });

  it("only a waiting request can be confirmed: not one confirmed, used or run out", () => {
    const owners = new Set(["usr_o2"]);
    const excluded = new Set<string>();
    for (const c of [
      conf({ status: "confirmed" }),
      conf({ status: "used" }),
      conf({ status: "requested", confirmedBy: null, expiresAt: NOW }),
    ])
      expect(
        confirmRefusal({ confirmer: "usr_o2", confirmation: c, owners, excluded, now: NOW }),
      ).toBe("closed");
  });
});

describe("which confirmation a grant may spend", () => {
  const base = {
    subject: "usr_a",
    grantor: "usr_g",
    via: "grant" as const,
    nominationId: null,
    owners: new Set(["usr_o2"]),
    excluded: new Set(["usr_a", "usr_g"]),
    now: NOW,
  };

  it("a confirmed one for this grantee, giver and path, by an owner still in office", () => {
    const c = conf();
    expect(usableConfirmation({ ...base, confirmations: [c] })?.id).toBe(c.id);
  });

  it("mutations: each fact flipped makes it unusable", () => {
    for (const [label, c] of [
      ["another giver", conf({ grantor: "usr_x" })],
      ["another grantee", conf({ subject: "usr_x" })],
      ["another path", conf({ via: "nomination", nominationId: "dsn_x" })],
      ["still waiting", conf({ status: "requested", confirmedBy: null })],
      ["already used", conf({ status: "used" })],
      ["run out", conf({ expiresAt: NOW })],
      ["confirmer no longer an owner", conf({ confirmedBy: "usr_gone" })],
      ["confirmer excluded", conf({ confirmedBy: "usr_g" })],
    ] as const)
      expect(usableConfirmation({ ...base, confirmations: [c] }), label).toBeNull();
  });

  it("an acceptance spends only the confirmation of the same request", () => {
    const c = conf({ via: "nomination", nominationId: "dsn_1" });
    const accept = { ...base, via: "nomination" as const };
    expect(usableConfirmation({ ...accept, nominationId: "dsn_1", confirmations: [c] })).not.toBe(
      null,
    );
    expect(usableConfirmation({ ...accept, nominationId: "dsn_2", confirmations: [c] })).toBeNull();
  });

  it("a waiting request is found again rather than doubled", () => {
    const w = conf({ status: "requested", confirmedBy: null });
    expect(waitingRequest({ ...base, confirmations: [w] })?.id).toBe(w.id);
    expect(waitingRequest({ ...base, confirmations: [conf()] })).toBeNull();
  });

  it("a waiting request is reused only for the same nomination (ACA-2911 mutant: waiting drops nominationId)", () => {
    const w = conf({
      status: "requested",
      confirmedBy: null,
      via: "nomination",
      nominationId: "dsn_1",
    });
    const accept = { ...base, via: "nomination" as const };
    expect(waitingRequest({ ...accept, nominationId: "dsn_1", confirmations: [w] })?.id).toBe(w.id);
    expect(waitingRequest({ ...accept, nominationId: "dsn_2", confirmations: [w] })).toBeNull();
    expect(waitingRequest({ ...accept, nominationId: null, confirmations: [w] })).toBeNull();
  });
});

describe("the 90-day check on one dsl grant", () => {
  const owners = new Set(["usr_o1", "usr_o2"]);
  const input = {
    subject: "usr_a",
    grantor: "usr_g",
    nominator: null,
    via: "grant" as const,
    nominationId: null,
    owners,
    ownerGrants: [],
    rootPath: "t_abc",
    now: NOW,
  };

  it("an ordinary rota addition (no asking or cancelling in 90 days) is clear", () => {
    expect(
      dslGrantCheck({ ...input, nominations: [made("usr_a", "usr_b", 100)], confirmations: [] }),
    ).toEqual({ kind: "clear" });
    expect(dslGrantCheck({ ...input, nominations: [], confirmations: [] })).toEqual({
      kind: "clear",
    });
  });

  it("a recent nominator needs a confirmation; with a usable one it goes ahead", () => {
    const n = [made("usr_a", "usr_b", 10)];
    expect(dslGrantCheck({ ...input, nominations: n, confirmations: [] })).toEqual({
      kind: "confirm_required",
      waitingId: null,
    });
    const c = conf({ confirmedBy: "usr_o1" });
    expect(dslGrantCheck({ ...input, nominations: n, confirmations: [c] })).toEqual({
      kind: "confirmed",
      confirmationId: c.id,
    });
  });

  it("a confirmation by the person who asked the grantee does not count", () => {
    const n = [made("usr_a", "usr_b", 10), made("usr_o1", "usr_a", 5)];
    const c = conf({ confirmedBy: "usr_o1" });
    expect(dslGrantCheck({ ...input, nominations: n, confirmations: [c] }).kind).toBe(
      "confirm_required",
    );
  });

  it("a recent canceller needs one too, and a waiting request is reused", () => {
    const n = [made("usr_x", "usr_b", 3, "cancelled", { by: "usr_a", daysAgo: 2 })];
    const w = conf({ status: "requested", confirmedBy: null });
    expect(dslGrantCheck({ ...input, nominations: n, confirmations: [w] })).toEqual({
      kind: "confirm_required",
      waitingId: w.id,
    });
  });
});

describe("ACA-2885 B2: more time on a grant", () => {
  const ENDED = new Date("2026-01-01T00:00:00.000Z");

  it("an ended grant brought back gets more time: an open end, or any later end", () => {
    expect(extendsInTime(ENDED, null)).toBe(true);
    expect(extendsInTime(ENDED, LATER)).toBe(true);
    // Still in the past, but later than it was: more time all the same.
    expect(extendsInTime(ENDED, new Date(ENDED.getTime() + 1))).toBe(true);
  });

  it("a time-boxed grant moved later, or made open, gets more time", () => {
    expect(extendsInTime(NOW, LATER)).toBe(true);
    expect(extendsInTime(NOW, null)).toBe(true);
  });

  it("ending sooner, keeping the end, or a grant with no end is never more time", () => {
    expect(extendsInTime(LATER, NOW)).toBe(false);
    expect(extendsInTime(LATER, EARLIER)).toBe(false);
    expect(extendsInTime(NOW, new Date(NOW.getTime()))).toBe(false);
    expect(extendsInTime(null, null)).toBe(false);
    expect(extendsInTime(null, LATER)).toBe(false);
    expect(extendsInTime(null, ENDED)).toBe(false);
  });

  it("mutation: one millisecond either side flips the answer", () => {
    expect(extendsInTime(NOW, new Date(NOW.getTime() + 1))).toBe(true);
    expect(extendsInTime(NOW, new Date(NOW.getTime() - 1))).toBe(false);
  });
});

/** A held grant for the recipient checks. */
const held = (
  userId: string,
  r: string,
  scopePath: string,
  over: Partial<GrantFact> = {},
  conditions: readonly string[] = [],
) => ({ ...role(r, over), userId, scopePath, conditions }) satisfies HeldGrantFact;

describe("notices: academy-wide owners and admins only", () => {
  const ROOT = "t_abc";
  it("owners and admins on the root, in force; never a branch admin", () => {
    const grants = [
      held("usr_owner", "owner", ROOT),
      held("usr_admin", "admin", ROOT),
      held("usr_branch", "admin", `${ROOT}.north`),
      held("usr_gone", "admin", ROOT, { revokedAt: EARLIER }),
      held("usr_ended", "owner", ROOT, { expiresAt: NOW }),
      held("usr_coach", "coach", ROOT),
      held("usr_owner", "admin", ROOT),
    ];
    expect(academyWide(grants, ["owner", "admin"], ROOT, NOW).sort()).toEqual([
      "usr_admin",
      "usr_owner",
    ]);
    // Owners only (who may confirm): the admin is left out.
    expect(academyWide(grants, ["owner"], ROOT, NOW)).toEqual(["usr_owner"]);
  });

  it("ACA-2885 B1: a conditioned owner or admin grant is never academy-wide", () => {
    const grants = [
      held("usr_narrow", "owner", ROOT, {}, ["own-records"]),
      held("usr_narrow_admin", "admin", ROOT, {}, ["own-teams"]),
      held("usr_owner", "owner", ROOT),
    ];
    // Only the unconditioned owner may confirm a dsl grant or hear about the lead.
    expect(academyWide(grants, ["owner"], ROOT, NOW)).toEqual(["usr_owner"]);
    expect(academyWide(grants, ["owner", "admin"], ROOT, NOW)).toEqual(["usr_owner"]);
    // The same person counts once they also hold the role without a condition.
    expect(
      academyWide(
        [held("usr_x", "owner", ROOT, {}, ["own-records"]), held("usr_x", "owner", ROOT)],
        ["owner"],
        ROOT,
        NOW,
      ),
    ).toEqual(["usr_x"]);
  });

  it("mutation: a branch path that merely starts with the root's is still a branch", () => {
    expect(academyWide([held("usr_b", "admin", `${ROOT}x`)], ["admin"], ROOT, NOW)).toEqual([]);
    expect(academyWide([held("usr_b", "admin", `${ROOT}.x`)], ["admin"], ROOT, NOW)).toEqual([]);
  });
});

describe("candidates: active members holding a staff role", () => {
  const staff = new Map<string, GrantFact[]>([
    ["usr_me", [role("admin")]],
    ["usr_coach", [role("coach")]],
    ["usr_removed", [role("coach")]],
    ["usr_lead", [role("coach"), role("dsl")]],
    ["usr_parent", [role("guardian")]],
    ["usr_upstream", [role("admin")]],
  ]);
  const members = new Set(["usr_me", "usr_coach", "usr_lead", "usr_parent", "usr_upstream"]);

  it("a removed member whose grant is still in force is never listed", () => {
    const ids = eligibleCandidates({
      caller: "usr_me",
      grantsByUser: staff,
      activeMembers: members,
      nominations: [offer("usr_upstream", "usr_me", "accepted")],
      dslGrants: [],
      rootPath: ROOT_PATH,
      now: NOW,
    });
    expect(ids).toEqual(["usr_coach"]);
    // Mutation: once identity says they are a member again, they are offered.
    const back = eligibleCandidates({
      caller: "usr_me",
      grantsByUser: staff,
      activeMembers: new Set([...members, "usr_removed"]),
      nominations: [offer("usr_upstream", "usr_me", "accepted")],
      dslGrants: [],
      rootPath: ROOT_PATH,
      now: NOW,
    });
    expect(back.sort()).toEqual(["usr_coach", "usr_removed"]);
  });

  it("never the caller, a lead, a family member or someone upstream", () => {
    const ids = eligibleCandidates({
      caller: "usr_me",
      grantsByUser: staff,
      activeMembers: new Set([...members, "usr_removed"]),
      nominations: [],
      dslGrants: [gave("usr_upstream", "usr_me")],
      rootPath: ROOT_PATH,
      now: NOW,
    });
    for (const id of ["usr_me", "usr_lead", "usr_parent", "usr_upstream"])
      expect(ids, id).not.toContain(id);
  });

  it("ACA-2910: a conditioned or branch dsl grant is not a lead, so its holder is offered", () => {
    const ids = eligibleCandidates({
      caller: "usr_me",
      grantsByUser: new Map([
        ["usr_narrow", [role("coach"), role("dsl", { conditions: ["own-records"] })]],
        ["usr_branch", [role("coach"), role("dsl", { scopePath: `${ROOT_PATH}.north` })]],
        ["usr_lead", [role("coach"), role("dsl")]],
      ]),
      activeMembers: new Set(["usr_narrow", "usr_branch", "usr_lead"]),
      nominations: [],
      dslGrants: [],
      rootPath: ROOT_PATH,
      now: NOW,
    });
    expect(ids.sort()).toEqual(["usr_branch", "usr_narrow"]);
  });
});

// --- ACA-2886: the deputy, Change and the training filter ---------------------------------------

describe("one open request per position (ACA-2886)", () => {
  const ask = (nominee: string, position: DslPosition, n: NominationFact[]) =>
    nominationRefusal({
      nominator: "usr_a",
      nominee,
      position,
      nominations: n,
      dslGrants: [],
      now: NOW,
    });

  it("a deputy may be asked while the lead's request waits, and the other way round", () => {
    expect(ask("usr_c", "deputy", [offer("usr_a", "usr_b")])).toBeNull();
    expect(ask("usr_c", "lead", [offer("usr_a", "usr_b", "pending", LATER, "deputy")])).toBeNull();
  });

  it("never two open requests for one seat (mutation: same position refuses)", () => {
    expect(ask("usr_c", "lead", [offer("usr_a", "usr_b")])).toBe("pending_exists");
    expect(ask("usr_c", "deputy", [offer("usr_a", "usr_b", "pending", LATER, "deputy")])).toBe(
      "pending_exists",
    );
  });

  it("never one person asked for both seats at once", () => {
    expect(ask("usr_b", "deputy", [offer("usr_a", "usr_b")])).toBe("pending_exists");
    // Mutation: once that request is answered, they may be asked again.
    expect(ask("usr_b", "deputy", [offer("usr_a", "usr_b", "declined")])).toBeNull();
  });

  it("someone already asked is not offered again", () => {
    const ids = eligibleCandidates({
      caller: "usr_me",
      grantsByUser: new Map([
        ["usr_b", [role("coach")]],
        ["usr_c", [role("coach")]],
      ]),
      activeMembers: new Set(["usr_b", "usr_c"]),
      nominations: [offer("usr_x", "usr_b")],
      dslGrants: [],
      rootPath: ROOT_PATH,
      now: NOW,
    });
    expect(ids).toEqual(["usr_c"]);
  });
});

describe("who holds each position now (ACA-2886)", () => {
  const accepted = (to: string, position: DslPosition, at: Date, grantId: string | null) => ({
    ...offer("usr_owner", to, "accepted", LATER, position),
    decidedBy: to,
    decidedAt: at,
    grantId,
  });
  const holds =
    (...ids: string[]) =>
    (u: string) =>
      ids.includes(u);

  it("the latest accepted request of that position, while its person holds the role", () => {
    const n = [
      accepted("usr_old", "lead", EARLIER, "grant_old"),
      accepted("usr_new", "lead", NOW, "grant_new"),
      accepted("usr_dep", "deputy", NOW, "grant_dep"),
    ];
    expect(currentHolder("lead", n, holds("usr_old", "usr_new", "usr_dep"))?.nomineeUserId).toBe(
      "usr_new",
    );
    expect(currentHolder("deputy", n, holds("usr_new", "usr_dep"))?.nomineeUserId).toBe("usr_dep");
  });

  it("nobody once that person's role was taken back; never an older holder instead", () => {
    const n = [
      accepted("usr_old", "lead", EARLIER, "grant_old"),
      accepted("usr_new", "lead", NOW, "grant_new"),
    ];
    expect(currentHolder("lead", n, holds("usr_old"))).toBeNull();
  });

  it("open, declined or cancelled requests hold nothing", () => {
    const n = [offer("usr_owner", "usr_b"), offer("usr_owner", "usr_c", "declined")];
    expect(currentHolder("lead", n, holds("usr_b", "usr_c"))).toBeNull();
  });
});

describe("Change: which grant the new holder's acceptance takes back (ACA-2886)", () => {
  const holder: NominationFact = {
    ...offer("usr_owner", "usr_old", "accepted"),
    decidedAt: EARLIER,
    grantId: "grant_old",
  };

  it("the current holder's own request's grant, once someone else accepts", () => {
    expect(replacedGrant(holder, "usr_new")).toBe("grant_old");
  });

  it("nothing for an empty seat, the same person, or a holder whose acceptance gave no grant", () => {
    expect(replacedGrant(null, "usr_new")).toBeNull();
    expect(replacedGrant(holder, "usr_old")).toBeNull();
    expect(replacedGrant({ ...holder, grantId: null }, "usr_new")).toBeNull();
  });
});

describe("the training filter (ACA-2886)", () => {
  it("in date means verified and valid or expiring; anything else says why", () => {
    expect(trainingExclusion("valid")).toBeNull();
    expect(trainingExclusion("expiring")).toBeNull();
    expect(trainingExclusion("expired")).toBe("training_expired");
    expect(trainingExclusion("unverified")).toBe("training_unverified");
    expect(trainingExclusion("missing")).toBe("training_missing");
  });

  it("offers in-date people with their end date and leaves the rest out with why, in order", () => {
    const t = new Map<string, TrainingFact>([
      ["usr_sara", { status: "valid", expiresOn: "2027-08-31" }],
      ["usr_old", { status: "expired", expiresOn: "2026-01-31" }],
      ["usr_soon", { status: "expiring", expiresOn: "2026-12-15" }],
      ["usr_new", { status: "unverified", expiresOn: "2027-05-01" }],
    ]);
    expect(splitByTraining(["usr_sara", "usr_old", "usr_soon", "usr_new", "usr_none"], t)).toEqual({
      offered: [
        { userId: "usr_sara", validTo: "2027-08-31" },
        { userId: "usr_soon", validTo: "2026-12-15" },
      ],
      excluded: [
        { userId: "usr_old", reason: "training_expired" },
        { userId: "usr_new", reason: "training_unverified" },
        { userId: "usr_none", reason: "training_missing" },
      ],
    });
  });

  it("mutation: the same person flips once their record is in date", () => {
    const before = splitByTraining(
      ["usr_x"],
      new Map([["usr_x", { status: "expired", expiresOn: "2026-01-01" }]]),
    );
    const after = splitByTraining(
      ["usr_x"],
      new Map([["usr_x", { status: "valid", expiresOn: "2027-01-01" }]]),
    );
    expect(before.offered).toEqual([]);
    expect(after.offered).toEqual([{ userId: "usr_x", validTo: "2027-01-01" }]);
  });
});

describe("ACA-2894: an owner made lately by someone in the grant is not a different owner", () => {
  const ROOT = "t_abc";
  /** An academy-wide owner grant to `userId`, given by `by` `ago` days ago. */
  const ownerGrant = (
    userId: string,
    by: string | null,
    ago: number,
    over: Partial<OwnerGrantFact> = {},
  ): OwnerGrantFact => ({
    role: "owner",
    startsAt: null,
    expiresAt: null,
    revokedAt: null,
    userId,
    scopePath: ROOT,
    conditions: [],
    createdBy: by,
    createdAt: daysAgo(ago),
    ...over,
  });
  // usr_g gives the role (and asked the grantee); usr_a receives it.
  const grantInput = (ownerGrants: OwnerGrantFact[]) => ({
    subject: "usr_a",
    grantor: "usr_g",
    nominator: "usr_g",
    nominations: [made("usr_a", "usr_b", 10)],
    ownerGrants,
    rootPath: ROOT,
    now: NOW,
  });

  it("an owner the nominating owner made 10 days ago can't confirm; one made by someone else can", () => {
    const grants = [ownerGrant("usr_fresh", "usr_g", 10), ownerGrant("usr_o2", "usr_founder", 10)];
    const ex = excludedConfirmers(grantInput(grants));
    expect(ex.has("usr_fresh")).toBe(true);
    expect(ex.has("usr_o2")).toBe(false);
    // The people in the grant themselves are still excluded, as before.
    for (const id of ["usr_a", "usr_g"]) expect(ex.has(id)).toBe(true);
    // The party set alone does not name the self-made owner (the refusal says why).
    expect(partyConfirmers(grantInput(grants)).has("usr_fresh")).toBe(false);
  });

  it("a self-made confirmer is refused end to end: confirmRefusal and a spent confirmation", () => {
    const grants = [ownerGrant("usr_fresh", "usr_g", 10)];
    const owners = new Set(["usr_g", "usr_fresh"]);
    const excluded = excludedConfirmers(grantInput(grants));
    const waiting = conf({ status: "requested", confirmedBy: null });
    expect(
      confirmRefusal({ confirmer: "usr_fresh", confirmation: waiting, owners, excluded, now: NOW }),
    ).toBe("excluded");
    // A confirmation the self-made owner gave earlier is never usable.
    const byFresh = conf({ confirmedBy: "usr_fresh" });
    expect(
      dslGrantCheck({
        ...grantInput(grants),
        via: "grant",
        nominationId: null,
        confirmations: [byFresh],
        owners,
      }).kind,
    ).toBe("confirm_required");
    // Mutation: with the rule off (no owner grants read), the same confirmation goes through.
    expect(
      dslGrantCheck({
        ...grantInput([]),
        via: "grant",
        nominationId: null,
        confirmations: [byFresh],
        owners,
      }).kind,
    ).toBe("confirmed");
  });

  it("made by the grantee, or by someone who asked the grantee lately, counts too", () => {
    const grants = [ownerGrant("usr_x", "usr_a", 5), ownerGrant("usr_y", "usr_b", 5)];
    const ex = excludedConfirmers(grantInput(grants));
    // usr_b is not in the grant (usr_a asked usr_b, not the other way round).
    expect(ex.has("usr_x")).toBe(true);
    expect(ex.has("usr_y")).toBe(false);
    const asked = { ...grantInput(grants), nominations: [made("usr_b", "usr_a", 3)] };
    expect(excludedConfirmers(asked).has("usr_y")).toBe(true);
  });

  it("through a chain: an owner made by a self-made owner is not a different owner either", () => {
    const grants = [ownerGrant("usr_b1", "usr_g", 20), ownerGrant("usr_c1", "usr_b1", 5)];
    const out = selfMadeOwners({
      makers: new Set(["usr_g"]),
      ownerGrants: grants,
      rootPath: ROOT,
      now: NOW,
    });
    expect([...out].sort()).toEqual(["usr_b1", "usr_c1"]);
    // Mutation: break the first link (made by someone else) and the chain stops.
    const broken = [ownerGrant("usr_b1", "usr_z", 20), ownerGrant("usr_c1", "usr_b1", 5)];
    expect(
      selfMadeOwners({ makers: new Set(["usr_g"]), ownerGrants: broken, rootPath: ROOT, now: NOW })
        .size,
    ).toBe(0);
  });

  it("mutations: each fact flipped makes the owner count again", () => {
    const makers = new Set(["usr_g"]);
    const check = (grants: OwnerGrantFact[]) =>
      selfMadeOwners({ makers, ownerGrants: grants, rootPath: ROOT, now: NOW }).has("usr_o");
    expect(check([ownerGrant("usr_o", "usr_g", 89)])).toBe(true);
    for (const [label, grants] of [
      ["made exactly 90 days ago", [ownerGrant("usr_o", "usr_g", 90)]],
      ["made 120 days ago", [ownerGrant("usr_o", "usr_g", 120)]],
      ["made by someone else", [ownerGrant("usr_o", "usr_other", 5)]],
      ["made by no member (founder, organization)", [ownerGrant("usr_o", null, 5)]],
      [
        "also holds an owner grant from someone else",
        [ownerGrant("usr_o", "usr_g", 5), ownerGrant("usr_o", "usr_other", 200)],
      ],
    ] as const)
      expect(check([...grants]), label).toBe(false);
  });

  it("only academy-wide owner grants in force make an owner, and only those can taint one", () => {
    const makers = new Set(["usr_g"]);
    const run = (grants: OwnerGrantFact[]) =>
      selfMadeOwners({ makers, ownerGrants: grants, rootPath: ROOT, now: NOW });
    // A branch, conditioned, revoked or ended owner grant isn't read at all.
    for (const g of [
      ownerGrant("usr_o", "usr_g", 5, { scopePath: `${ROOT}.north` }),
      ownerGrant("usr_o", "usr_g", 5, { conditions: ["own-records"] }),
      ownerGrant("usr_o", "usr_g", 5, { revokedAt: EARLIER }),
      ownerGrant("usr_o", "usr_g", 5, { expiresAt: NOW }),
    ])
      expect(run([g]).size).toBe(0);
    // An independent owner grant that has ended no longer protects a self-made owner.
    expect(
      run([
        ownerGrant("usr_o", "usr_g", 5),
        ownerGrant("usr_o", "usr_other", 200, { expiresAt: EARLIER }),
      ]).has("usr_o"),
    ).toBe(true);
  });
});

// --- ACA-2910: changing the conditions of a restricted grant ------------------------------------

describe("changing a restricted grant's conditions (ACA-2910)", () => {
  const CASE_READ = "safeguarding.cases.read";
  const holds =
    (...perms: string[]) =>
    (p: string) =>
      perms.includes(p);
  const change = (
    before: readonly string[],
    after: readonly string[],
    giverHolds: (p: string) => boolean,
    conferred: readonly string[] = [CASE_READ],
  ) => conditionChangeRefusal({ conferred, before, after, giverHolds });

  it("a non-holder can't swap the condition (own-records to own-teams)", () => {
    expect(change(["own-records"], ["own-teams"], holds())).toEqual({
      kind: "unheld",
      permission: CASE_READ,
    });
  });

  it("a non-holder can't add, drop or reorder-and-add a condition either", () => {
    expect(change(["own-records"], ["own-records", "own-teams"], holds())?.kind).toBe("unheld");
    expect(change(["own-records"], [], holds())?.kind).toBe("unheld");
    expect(change([], ["own-records"], holds())?.kind).toBe("unheld");
  });

  it("the authority answers first: a non-holder widening is told they can't give it", () => {
    expect(change(["own-records", "own-teams"], ["own-teams"], holds())?.kind).toBe("unheld");
  });

  it("a holder can't widen it: a swap or a removal is refused", () => {
    expect(change(["own-records"], ["own-teams"], holds(CASE_READ))).toEqual({
      kind: "widened",
      permission: CASE_READ,
    });
    expect(change(["own-records", "own-teams"], ["own-teams"], holds(CASE_READ))?.kind).toBe(
      "widened",
    );
    expect(change(["own-records"], [], holds(CASE_READ))?.kind).toBe("widened");
  });

  it("a holder may narrow it (add a condition), and an unconditioned grant gain one", () => {
    expect(change(["own-records"], ["own-records", "own-teams"], holds(CASE_READ))).toBeNull();
    expect(change([], ["own-records"], holds(CASE_READ))).toBeNull();
  });

  it("unchanged conditions are never refused (order and repeats ignored)", () => {
    expect(change(["own-records", "own-teams"], ["own-teams", "own-records"], holds())).toBeNull();
    expect(change(["own-records"], ["own-records", "own-records"], holds())).toBeNull();
    expect(change([], [], holds())).toBeNull();
  });

  it("a grant conferring nothing restricted is never refused here", () => {
    expect(change(["own-teams"], [], holds(), [])).toBeNull();
    expect(change(["own-records"], ["own-teams"], holds(), [])).toBeNull();
  });

  it("names the first restricted permission the giver lacks, in the order conferred", () => {
    expect(change(["own-records"], ["own-teams"], holds("a"), ["a", "b", "c"])).toEqual({
      kind: "unheld",
      permission: "b",
    });
    // Mutation: holding every one turns the refusal into the widening one.
    expect(change(["own-records"], ["own-teams"], holds("a", "b", "c"), ["a", "b", "c"])).toEqual({
      kind: "widened",
      permission: "a",
    });
  });
});
