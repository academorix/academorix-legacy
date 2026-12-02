/**
 * @file dsl-drawer.test.ts
 * @description Encore suite for the safeguarding lead drawer's section C items (ACA-2886). Written
 * for ci-box; not run on box 1 (no Encore suites there). It drives the real endpoints with real
 * grants and real safety credentials:
 *
 *   deputy: a lead and a deputy asked side by side, each accepting into the same `dsl` grant, the
 *   drawer naming who holds each seat; never two open requests for one seat or one person ·
 *   training: only staff with in-date safeguarding training are offered or may be asked, the rest
 *   are listed with why (none recorded, ran out) · Change: a new request for a held seat leaves the
 *   holder in place until the new person accepts; the acceptance takes back only the holder's own
 *   grant (audited, the rota follows), a decline changes nothing, and the other seat is untouched ·
 *   safety's training read answers words and dates only, never another academy's facts · tenant
 *   isolation of the new columns (B sees none of A's seats or requests).
 *
 * Purpose: prove the ACA-2886 changes in dsl-nominations.ts, dsl-store.ts, migration 11 and
 * safety's safeguarding-training.ts end to end.
 * Boundary: test-only; provisions its own academies and members, never touches real data.
 * Runtime: `encore test` (vitest inside Encore: Postgres, pub/sub, cache).
 * Governing contract: Linear ACA-2886; skill security-tenancy-isolation-test.
 */
import { fromPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { iam, safety, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../service-kit/auth-data";
import { authAs, grant, idem, refusalCode, testSlug } from "../../../../../service-kit/testing";
import {
  newMember,
  recordSafeguardingTraining,
  recordStaffWithoutTraining,
} from "../actions/dsl-testing";
import { loadGrantChangedSubscribers } from "../actions/grant-changed-testing";
import { getOrm } from "../../../database/orm";

async function provision(label: string) {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${label} group`,
    slug: testSlug(label),
    name: `${label} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "team"] },
  });
  return { ...t, owner: authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] }) };
}

type Academy = Awaited<ReturnType<typeof provision>>;
type Person = { userId: string; auth: AuthData };

/** How a member's safeguarding training is recorded: in date, ran out, or not at all. */
type Training = "in_date" | "ran_out" | "none";

/** A real member holding `role` on the root, with their safeguarding training as asked. */
async function staff(A: Academy, role: string, training: Training = "in_date"): Promise<Person> {
  const userId = await newMember(A.tenantId);
  await iam.createGrant(
    { idempotencyKey: idem(), subjectUserId: userId, role, scopeId: A.rootScopeId },
    { authData: A.owner },
  );
  if (training === "in_date") await recordSafeguardingTraining(A.owner, userId);
  else if (training === "ran_out") await recordSafeguardingTraining(A.owner, userId, "2020-06-30");
  else await recordStaffWithoutTraining(A.owner, userId);
  return {
    userId,
    auth: authAs({ tenantID: A.tenantId, userID: userId, grants: [grant(role, A.rootPath)] }),
  };
}

/** The same member having proved a second factor a minute ago (lib/step-up.ts). */
const fresh = (a: AuthData): AuthData => ({
  ...a,
  secondFactor: "totp",
  secondFactorAt: new Date(Date.now() - 60_000).toISOString(),
});

/** The member's `dsl` grants in force (iam's own resolve path). */
async function dslGrants(tenantId: string, userId: string): Promise<string[]> {
  const r = await iam.resolve({ userID: userId, tenantID: tenantId });
  return r.grants.filter((g) => g.role === "dsl").map((g) => g.id);
}

async function ask(owner: Person, nominee: Person, position: "lead" | "deputy") {
  return iam.nominateSafeguardingLead(
    { idempotencyKey: idem(), nomineeUserId: nominee.userId, position },
    { authData: owner.auth },
  );
}

async function accept(person: Person, nominationId: string) {
  return iam.acceptSafeguardingLead(
    { idempotencyKey: idem(), nominationId },
    { authData: fresh(person.auth) },
  );
}

/** The stored replaced grant of a request (null when its acceptance replaced nobody). */
async function replacedGrantOf(tenantId: string, nominationId: string): Promise<string | null> {
  const rows = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.execute<{ replaced: string | null }[]>(
      `SELECT replaced_grant_id::text AS replaced FROM dsl_nominations WHERE id = ?::uuid`,
      [fromPublicId("dslNomination", nominationId)],
    ),
  );
  return rows[0]?.replaced ?? null;
}

describe("safeguarding lead drawer (ACA-2886)", () => {
  let A: Academy;
  let B: Academy;
  let owner: Person;

  beforeAll(async () => {
    // ACA-2929: `encore test` registers a subscription only once its module is imported; without
    // this, grant-changed reached nobody and the rota wait below timed out. Throws, naming the
    // subscription, when one is missing.
    await loadGrantChangedSubscribers();
    A = await provision("dsldra");
    B = await provision("dsldrb");
    owner = await staff(A, "owner");
  });

  describe("deputy", () => {
    it("a lead and a deputy are asked side by side and each accepts into the dsl grant", async () => {
      const lead = await staff(A, "coach");
      const deputy = await staff(A, "coach");
      const nl = await ask(owner, lead, "lead");
      const nd = await ask(owner, deputy, "deputy");
      expect(nl.position).toBe("lead");
      expect(nd.position).toBe("deputy");
      const waiting = await iam.safeguardingLead({ authData: owner.auth });
      expect(waiting.open?.id).toBe(nl.id);
      expect(waiting.openDeputy?.id).toBe(nd.id);
      // The person asked sees which seat they were asked for.
      expect((await iam.mySafeguardingLeadOffer({ authData: deputy.auth })).offer?.position).toBe(
        "deputy",
      );
      await accept(deputy, nd.id);
      await accept(lead, nl.id);
      expect(await dslGrants(A.tenantId, lead.userId)).toHaveLength(1);
      expect(await dslGrants(A.tenantId, deputy.userId)).toHaveLength(1);
      const s = await iam.safeguardingLead({ authData: owner.auth });
      expect(s.current.lead?.userId).toBe(lead.userId);
      expect(s.current.deputy?.userId).toBe(deputy.userId);
      expect(s.holderCount).toBeGreaterThanOrEqual(2);
      expect(s.open).toBeNull();
      expect(s.openDeputy).toBeNull();
    });

    it("never two open requests for one seat, nor one person asked for both", async () => {
      const a = await staff(A, "coach");
      const b = await staff(A, "coach");
      const n = await ask(owner, a, "deputy");
      expect(refusalCode(await ask(owner, b, "deputy").catch((e: unknown) => e))).toBe(
        "iam_dsl_nomination_pending",
      );
      expect(refusalCode(await ask(owner, a, "lead").catch((e: unknown) => e))).toBe(
        "iam_dsl_nomination_pending",
      );
      // Someone already asked is not offered again.
      const s = await iam.safeguardingLead({ authData: owner.auth });
      expect(s.candidates.map((c) => c.userId)).not.toContain(a.userId);
      await iam.cancelSafeguardingLeadNomination(
        { idempotencyKey: idem(), nominationId: n.id },
        { authData: owner.auth },
      );
    });

    it("a position other than lead or deputy is refused", async () => {
      const a = await staff(A, "coach");
      const e = await iam
        .nominateSafeguardingLead(
          JSON.parse(
            JSON.stringify({ idempotencyKey: idem(), nomineeUserId: a.userId, position: "chief" }),
          ),
          { authData: owner.auth },
        )
        .catch((x: unknown) => x);
      // Encore's own validation (a literal union) or the handler's check: either way refused.
      expect(["invalid_argument", "invalid_input"]).toContain(refusalCode(e));
      expect((await iam.safeguardingLead({ authData: owner.auth })).openDeputy).toBeNull();
    });
  });

  describe("training filter", () => {
    it("offers only in-date training and lists the rest with why", async () => {
      const trained = await staff(A, "coach");
      const lapsed = await staff(A, "coach", "ran_out");
      const untrained = await staff(A, "coach", "none");
      const s = await iam.safeguardingLead({ authData: owner.auth });
      const offered = s.candidates.find((c) => c.userId === trained.userId);
      expect(offered?.trainingValidTo).toBe("2099-01-01");
      const ids = s.candidates.map((c) => c.userId);
      expect(ids).not.toContain(lapsed.userId);
      expect(ids).not.toContain(untrained.userId);
      const why = new Map(s.excluded.map((x) => [x.userId, x.reason]));
      expect(why.get(lapsed.userId)).toBe("training_expired");
      expect(why.get(untrained.userId)).toBe("training_missing");
      // Words only: no issuer or reference reaches the drawer.
      expect(JSON.stringify(s)).not.toMatch(/Test issuer|1234/);
    });

    it("someone without in-date training can't be asked, for either seat", async () => {
      for (const t of ["ran_out", "none"] as const) {
        const p = await staff(A, "coach", t);
        for (const position of ["lead", "deputy"] as const)
          expect(refusalCode(await ask(owner, p, position).catch((e: unknown) => e)), t).toBe(
            "iam_dsl_training_required",
          );
      }
      const s = await iam.safeguardingLead({ authData: owner.auth });
      expect(s.open).toBeNull();
      expect(s.openDeputy).toBeNull();
    });

    it("mutation: once their training is recorded in date, they are offered and may be asked", async () => {
      const p = await staff(A, "coach", "none");
      expect(
        (await iam.safeguardingLead({ authData: owner.auth })).candidates.map((c) => c.userId),
      ).not.toContain(p.userId);
      await recordSafeguardingTraining(A.owner, p.userId);
      expect(
        (await iam.safeguardingLead({ authData: owner.auth })).candidates.map((c) => c.userId),
      ).toContain(p.userId);
      const n = await ask(owner, p, "deputy");
      await iam.cancelSafeguardingLeadNomination(
        { idempotencyKey: idem(), nominationId: n.id },
        { authData: owner.auth },
      );
    });
  });

  describe("Change on a finished row", () => {
    it("the lead stays until the new one accepts; then only their own grant is taken back", async () => {
      const C = await provision("dsldrc");
      const o = await staff(C, "owner");
      const first = await staff(C, "coach");
      const second = await staff(C, "coach");
      const dep = await staff(C, "coach");
      const n1 = await ask(o, first, "lead");
      await accept(first, n1.id);
      const nd = await ask(o, dep, "deputy");
      await accept(dep, nd.id);
      const firstGrant = (await dslGrants(C.tenantId, first.userId))[0] ?? "";
      // Change: ask the second person; the first is still the lead meanwhile.
      const n2 = await ask(o, second, "lead");
      let s = await iam.safeguardingLead({ authData: o.auth });
      expect(s.current.lead?.userId).toBe(first.userId);
      expect(s.open?.id).toBe(n2.id);
      expect(await dslGrants(C.tenantId, first.userId)).toEqual([firstGrant]);
      await accept(second, n2.id);
      // Now the second is the lead; the first lost the grant their own request gave.
      s = await iam.safeguardingLead({ authData: o.auth });
      expect(s.current.lead?.userId).toBe(second.userId);
      expect(await dslGrants(C.tenantId, first.userId)).toEqual([]);
      expect(await dslGrants(C.tenantId, second.userId)).toHaveLength(1);
      expect(await replacedGrantOf(C.tenantId, n2.id)).toBe(fromPublicId("grant", firstGrant));
      // The deputy is untouched by a change of lead.
      expect(s.current.deputy?.userId).toBe(dep.userId);
      expect(await dslGrants(C.tenantId, dep.userId)).toHaveLength(1);
      // The rota follows the grants (safety's read of the role). Safety learns the change from
      // iam's grant-changed (staged with the grants, ACA-2929), which encore test delivers
      // asynchronously, and only to subscriptions whose module is loaded (the beforeAll above),
      // so the read waits for it with the same timeout and interval as consent-ruling.test.ts's
      // hand-over waits. The expected value is unchanged; the replaced lead's absence is added.
      await vi.waitFor(
        async () => {
          const cover = await safety.staffCover(
            { userIds: [first.userId, second.userId] },
            { authData: C.owner },
          );
          const onRota = new Map(cover.staff.map((x) => [x.userId, x.safeguardingLead]));
          expect(onRota.get(second.userId)).toBe(true);
          // ACA-2929: the replaced lead is off the rota (their own grant was taken back).
          expect(onRota.get(first.userId)).not.toBe(true);
        },
        { timeout: 30_000, interval: 500 },
      );
    });

    it("a declined or cancelled change leaves the lead exactly as they were", async () => {
      const D = await provision("dsldrd");
      const o = await staff(D, "owner");
      const lead = await staff(D, "coach");
      const other = await staff(D, "coach");
      await accept(lead, (await ask(o, lead, "lead")).id);
      const before = await dslGrants(D.tenantId, lead.userId);
      const n = await ask(o, other, "lead");
      await iam.declineSafeguardingLead(
        { idempotencyKey: idem(), nominationId: n.id },
        { authData: other.auth },
      );
      const n2 = await ask(o, other, "lead");
      await iam.cancelSafeguardingLeadNomination(
        { idempotencyKey: idem(), nominationId: n2.id },
        { authData: o.auth },
      );
      expect(await dslGrants(D.tenantId, lead.userId)).toEqual(before);
      expect((await iam.safeguardingLead({ authData: o.auth })).current.lead?.userId).toBe(
        lead.userId,
      );
      expect(await dslGrants(D.tenantId, other.userId)).toEqual([]);
    });

    it("a first deputy replaces nobody", async () => {
      const E = await provision("dsldre");
      const o = await staff(E, "owner");
      const lead = await staff(E, "coach");
      const dep = await staff(E, "coach");
      await accept(lead, (await ask(o, lead, "lead")).id);
      const nd = await ask(o, dep, "deputy");
      await accept(dep, nd.id);
      expect(await replacedGrantOf(E.tenantId, nd.id)).toBeNull();
      expect(await dslGrants(E.tenantId, lead.userId)).toHaveLength(1);
    });
  });

  describe("safety's training read", () => {
    it("answers a status word and a date per user, and missing for another academy's people", async () => {
      const inA = await staff(A, "coach");
      const lapsedA = await staff(A, "coach", "ran_out");
      const inB = await staff(B, "coach");
      const r = await safety.safeguardingTraining(
        { userIds: [inA.userId, lapsedA.userId, inB.userId] },
        { authData: A.owner },
      );
      const by = new Map(r.staff.map((x) => [x.userId, x]));
      expect(by.get(inA.userId)).toEqual({
        userId: inA.userId,
        status: "valid",
        expiresOn: "2099-01-01",
      });
      expect(by.get(lapsedA.userId)?.status).toBe("expired");
      expect(by.get(inB.userId)).toEqual({
        userId: inB.userId,
        status: "missing",
        expiresOn: null,
      });
      for (const x of r.staff)
        expect(Object.keys(x).sort()).toEqual(["expiresOn", "status", "userId"]);
    });
  });

  describe("tenant isolation", () => {
    it("academy B sees none of A's seats, requests or candidates", async () => {
      const lead = await staff(A, "coach");
      const n = await ask(owner, lead, "deputy");
      const ownerB = await staff(B, "owner");
      const sB = await iam.safeguardingLead({ authData: ownerB.auth });
      expect(sB.openDeputy).toBeNull();
      expect(sB.current.lead).toBeNull();
      expect(sB.current.deputy).toBeNull();
      expect(sB.candidates.map((c) => c.userId)).not.toContain(lead.userId);
      expect(sB.excluded.map((c) => c.userId)).not.toContain(lead.userId);
      await iam.cancelSafeguardingLeadNomination(
        { idempotencyKey: idem(), nominationId: n.id },
        { authData: owner.auth },
      );
    });

    it("RLS fail-closed: the new columns are read through the tenant policy only", async () => {
      const orm = await getOrm();
      const rows = await orm.em
        .fork()
        .getConnection()
        .execute("SELECT count(*)::int AS n FROM dsl_nominations WHERE position = 'deputy'");
      expect(rows[0]?.n).toBe(0);
    });
  });
});
