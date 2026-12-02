/**
 * @file grant-changed-delivery.test.ts
 * @description Encore suite for ACA-2929: a newly accepted safeguarding lead reaches safety's rota,
 * and the rota can't fail silently. Written for ci-box; not run on box 1 (no Encore suites there).
 *
 *   registration: all four grant-changed subscriptions load, or the suite fails loudly naming the
 *   missing one · accept: the new lead is on the rota within the wait · replace: the old lead is
 *   off and the new lead is on · durable publish: an event staged with its grant but never
 *   published (a crash after the commit) reaches the rota once the relay runs, and is marked
 *   published · consistency check: a lead missing from the rota is put back and a rota member with
 *   no dsl grant is removed, from iam, with the counts; a rota that agrees is left alone.
 *
 * Purpose: prove the durable publish, the order-safe handler and the rota check end to end.
 * Boundary: test-only; provisions its own academies and members; reads safety's rota table
 * directly for the check cases (ids only).
 * Runtime: `encore test` (iam, safety, identity, tenancy; Pub/Sub delivers asynchronously).
 * Governing contract: Linear ACA-2929.
 */
import { newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { iam, safety, tenancy } from "~encore/clients";

import { DslRow } from "../../../../../../care/safety/src/database/entities/entities";
import { getOrm as safetyOrm } from "../../../../../../care/safety/src/database/orm";
import type { AuthData } from "../../../../../service-kit/auth-data";
import { authAs, grant, idem, testSlug } from "../../../../../service-kit/testing";
import { newMember, recordSafeguardingTraining } from "../actions/dsl-testing";
import { GRANT_CHANGED_SUBSCRIBERS } from "../actions/grant-changed-subscribers";
import {
  loadGrantChangedSubscribers,
  revokeGrantRow,
  writeDslGrantRow,
} from "../actions/grant-changed-testing";
import { stageGrantChange } from "../actions/grant-outbox";
import { getOrm } from "../../../database/orm";

/** The same wait as consent-ruling.test.ts's hand-over waits (Pub/Sub is asynchronous). */
const WAIT = { timeout: 30_000, interval: 500 };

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

/** A real member holding `role` on the root, with in-date safeguarding training. */
async function staff(A: Academy, role: string): Promise<Person> {
  const userId = await newMember(A.tenantId);
  await iam.createGrant(
    { idempotencyKey: idem(), subjectUserId: userId, role, scopeId: A.rootScopeId },
    { authData: A.owner },
  );
  await recordSafeguardingTraining(A.owner, userId);
  return {
    userId,
    auth: authAs({ tenantID: A.tenantId, userID: userId, grants: [grant(role, A.rootPath)] }),
  };
}

const fresh = (a: AuthData): AuthData => ({
  ...a,
  secondFactor: "totp",
  secondFactorAt: new Date(Date.now() - 60_000).toISOString(),
});

async function askAndAccept(o: Person, p: Person): Promise<void> {
  const n = await iam.nominateSafeguardingLead(
    { idempotencyKey: idem(), nomineeUserId: p.userId, position: "lead" },
    { authData: o.auth },
  );
  await iam.acceptSafeguardingLead(
    { idempotencyKey: idem(), nominationId: n.id },
    { authData: fresh(p.auth) },
  );
}

/** Safety's rota read for these people (the drawer's own read). */
async function onRota(A: Academy, userIds: string[]): Promise<Map<string, boolean>> {
  const cover = await safety.staffCover({ userIds }, { authData: A.owner });
  return new Map(cover.staff.map((x) => [x.userId, x.safeguardingLead]));
}

/** The user ids on safety's rota table for the academy. */
async function rotaRows(tenantId: string): Promise<string[]> {
  return withTenant(await safetyOrm(), { tenantID: tenantId }, async (em) =>
    (await em.find(DslRow, {})).map((r) => r.userId as string).sort(),
  );
}

describe("grant-changed reaches its subscribers (ACA-2929)", () => {
  beforeAll(async () => {
    await loadGrantChangedSubscribers();
  });

  it("registration: all seven subscriptions load, in the list's order (fails loudly otherwise)", async () => {
    expect(await loadGrantChangedSubscribers()).toEqual([
      "safety-dsl-rota",
      "community-leavers",
      "marketing-site-coach-role",
      "tenancy-staff-photo-leavers",
      "assistant-channel-leavers",
      "identity-oauth-leavers",
      "identity-session-rotate-on-grant",
    ]);
    expect(GRANT_CHANGED_SUBSCRIBERS).toHaveLength(7);
  });

  it("accept: the new lead is on the rota within the wait", async () => {
    const A = await provision("gcda");
    const o = await staff(A, "owner");
    const lead = await staff(A, "coach");
    await askAndAccept(o, lead);
    await vi.waitFor(async () => {
      expect((await onRota(A, [lead.userId])).get(lead.userId)).toBe(true);
    }, WAIT);
  });

  it("replace: the old lead is off the rota and the new lead is on", async () => {
    const A = await provision("gcdr");
    const o = await staff(A, "owner");
    const first = await staff(A, "coach");
    const second = await staff(A, "coach");
    await askAndAccept(o, first);
    await vi.waitFor(async () => {
      expect((await onRota(A, [first.userId])).get(first.userId)).toBe(true);
    }, WAIT);
    await askAndAccept(o, second);
    await vi.waitFor(async () => {
      const r = await onRota(A, [first.userId, second.userId]);
      expect(r.get(second.userId)).toBe(true);
      expect(r.get(first.userId)).not.toBe(true);
    }, WAIT);
  });

  it("durable publish: an event staged with its grant but never published reaches the rota once the relay runs", async () => {
    // A provisioned academy: the rota check reads its holders on the academy root, which iam takes
    // from tenancy (ACA-2910); an id with no academy behind it has no root to read.
    const A = await provision("gcdo");
    const tenantId = A.tenantId;
    const root = { id: A.rootScopeId, path: A.rootPath };
    const userId = newPublicId("user");
    // The grant and its staged event commit together; nothing publishes it (a crash after commit).
    const grantId = await writeDslGrantRow(tenantId, userId, { root });
    await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
      stageGrantChange(em, tenantId, "given", {
        id: grantId,
        subjectUserId: userId,
        role: "dsl",
        scopePath: root.path,
      }),
    );
    expect(await rotaRows(tenantId)).toEqual([]);
    const pending = async () =>
      withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
        em.execute<{ n: number }[]>(
          "SELECT count(*)::int AS n FROM event_outbox WHERE published_at IS NULL",
        ),
      );
    expect((await pending())[0]?.n).toBe(1);
    // The relay cron's body publishes what was left; the subscription then sets the rota.
    expect((await iam.relayGrantOutbox()).published).toBeGreaterThanOrEqual(1);
    expect((await pending())[0]?.n).toBe(0);
    await vi.waitFor(async () => {
      expect(await rotaRows(tenantId)).toEqual([userId]);
    }, WAIT);
    // Mutation: revoked with no event at all, the rota check (not an event) takes them off.
    await revokeGrantRow(tenantId, grantId);
    const r = await safety.dslRotaCheck({ tenantIds: [tenantId] });
    expect(r).toMatchObject({ academies: 1, repaired: 1, added: 0, removed: 1, failed: 0 });
    expect(await rotaRows(tenantId)).toEqual([]);
  });

  it("consistency check: repairs a missing lead and a stray member from iam; leaves a right rota alone", async () => {
    const A = await provision("gcdc");
    const tenantId = A.tenantId;
    const lead = newPublicId("user");
    const stray = newPublicId("user");
    // iam: the lead holds dsl (no event); safety: a stray member with no dsl grant, the lead missing.
    await writeDslGrantRow(tenantId, lead, { root: { id: A.rootScopeId, path: A.rootPath } });
    await withTenant(await safetyOrm(), { tenantID: tenantId }, async (em) => {
      em.create(DslRow, {
        tenantId: tenantId as never,
        userId: stray as never,
        name: "Former lead",
        updatedAt: new Date(),
      });
      await em.flush();
    });
    const first = await safety.dslRotaCheck({ tenantIds: [tenantId] });
    expect(first).toMatchObject({ academies: 1, repaired: 1, added: 1, removed: 1, failed: 0 });
    expect(await rotaRows(tenantId)).toEqual([lead]);
    // Run again: nothing to repair, nothing alerted.
    const second = await safety.dslRotaCheck({ tenantIds: [tenantId] });
    expect(second).toMatchObject({ academies: 1, repaired: 0, added: 0, removed: 0, failed: 0 });
    expect(await rotaRows(tenantId)).toEqual([lead]);
  });
});
