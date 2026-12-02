/**
 * @file dsl-rota-race.test.ts
 * @description Pins the given / revoked race on safety's safeguarding lead rota (ACA-2929, CTO
 * ~05:10Z), pure: the real `onGrantChanged` (wiring.ts) and `syncRotaMember` (dsl-rota-check.ts)
 * run against a fake iam (`iam.resolve`) and an in-memory rota; everything else they import is a
 * stub.
 *
 *   a stale "given" after a "revoked" never re-adds the lead (iam says not a lead) · a duplicate
 *   "given" is a no-op (one rota row, no second write, no owner alert) · ACA-3088 (rework, grants ∩
 *   scope): a `dsl` grant on a branch joins the rota (a lead of its branch), a conditioned one never
 *   does (no case to hold its conditions), and a rota member left holding only a conditioned or
 *   ended grant is taken off.
 *
 * Purpose: the handler trusts iam's answer now, never the message, so Pub/Sub's lack of order and
 * its redeliveries can't put a replaced lead back or double anything.
 * Boundary: test-only; no Encore runtime, database or client; made-up ids.
 * Runtime: vitest (plain).
 * Governing contract: Linear ACA-2929; ACA-3088 (one lead rule, grants ∩ scope).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const fake = vi.hoisted(() => {
  /** The academy's rota rows, as the fake entity manager holds them. */
  const rota: { tenantId: string; userId: string; name: string; updatedAt: Date }[] = [];
  /** Who iam says holds `dsl` on the academy root now, as "tenant:user". */
  const leads = new Set<string>();
  /** Other grants iam holds for a person ("tenant:user" → grants), e.g. a branch `dsl` grant. */
  const extra = new Map<string, { role: string; scopePath: string; conditions: string[] }[]>();
  const counts = { creates: 0, removes: 0, flushes: 0, resolves: 0, roots: 0 };
  const DslRow = class DslRow {
    readonly stub = "DslRow";
  };
  const DirectoryRow = class DirectoryRow {
    readonly stub = "DirectoryRow";
  };
  /** Any Encore primitive or entity the handler path never touches. */
  const Stub = class Stub {
    readonly stub = true;
  };
  const em = (tenantId: string) => ({
    findOne: async (entity: unknown, where: { userId: string }) =>
      entity === DslRow
        ? (rota.find((r) => r.tenantId === tenantId && r.userId === where.userId) ?? null)
        : null,
    create: (entity: unknown, data: (typeof rota)[number]) => {
      if (entity !== DslRow) throw new Error("unexpected entity");
      counts.creates += 1;
      rota.push(data);
      return data;
    },
    remove: (row: (typeof rota)[number]) => {
      counts.removes += 1;
      rota.splice(rota.indexOf(row), 1);
    },
    flush: async () => {
      counts.flushes += 1;
    },
  });
  return {
    rota,
    leads,
    extra,
    counts,
    DslRow,
    DirectoryRow,
    Stub,
    em,
    tellOwnersNoLead: vi.fn(async () => 0),
  };
});

vi.mock("~encore/clients", () => ({
  iam: {
    resolve: async (req: { userID: string; tenantID: string }) => {
      fake.counts.resolves += 1;
      const key = `${req.tenantID}:${req.userID}`;
      return {
        grants: [
          ...(fake.leads.has(key)
            ? [{ role: "dsl", scopePath: "root", conditions: [], startsAt: null, expiresAt: null }]
            : []),
          ...(fake.extra.get(key) ?? []).map((g) => ({ ...g, startsAt: null, expiresAt: null })),
        ],
      };
    },
    safeguardingLeadHolders: async () => ({ userIds: [] }),
  },
  // The academy root, as tenancy names it (ACA-3088: the lead rule reads grants on it).
  tenancy: {
    rootScope: async () => {
      fake.counts.roots += 1;
      return { id: "scp_root", type: "academy", path: "root", status: "active" };
    },
  },
}));
vi.mock("@academorix/db", () => ({
  withTenant: async (_orm: unknown, ctx: { tenantID: string }, fn: (em: unknown) => unknown) =>
    fn(fake.em(ctx.tenantID)),
}));
vi.mock("@academorix/backend-kit/retry", () => ({
  retryOnConflict: async (fn: () => unknown) => fn(),
}));
vi.mock("encore.dev/api", () => ({ api: (_o: unknown, h: unknown) => h }));
vi.mock("encore.dev/cron", () => ({ CronJob: fake.Stub }));
vi.mock("encore.dev/log", () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() }));
vi.mock("encore.dev/pubsub", () => ({ Topic: fake.Stub, Subscription: fake.Stub }));
vi.mock("../../../../platform/iam/src/modules/grants/events/events.event", () => ({
  grantChanged: {},
}));
vi.mock("../../../../academorix/people/src/infra/topics", () => ({ athleteUpdated: {} }));
vi.mock("../../../../academorix/scheduling/src/infra/topics", () => ({ rosterChanged: {} }));
vi.mock("../../../../platform/tenancy/src/infra/topics", () => ({
  staffChanged: {},
  teamChanged: {},
}));
vi.mock("../../../../platform/service-kit/errors", () => ({ guard: (fn: () => unknown) => fn() }));
vi.mock("../../../../platform/service-kit/synthetic-auth", () => ({ authAs: (x: unknown) => x }));
vi.mock("../modules/safety/functions/audit-publish.function", () => ({
  recordSystemAudit: vi.fn(),
}));
vi.mock("../modules/read_model/services/core.service", () => ({ rememberTenant: async () => {} }));
vi.mock("../database/entities/entities", () => ({
  DslRow: fake.DslRow,
  DirectoryRow: fake.DirectoryRow,
  AthleteRow: fake.Stub,
  AthleteTeamRow: fake.Stub,
}));
vi.mock("../modules/read_model/actions/internal.action", () => ({
  knownTenants: async () => [],
  applyStaff: vi.fn(),
  upsertAthlete: vi.fn(),
  upsertTeam: vi.fn(),
}));
vi.mock("../modules/safeguarding/actions/no-lead.action", () => ({
  tellOwnersNoLead: fake.tellOwnersNoLead,
}));
vi.mock("../database/orm", () => ({ getOrm: async () => ({}) }));

import type { GrantChangedV1 } from "../../../../platform/iam/src/modules/grants/events/events.event";
import { onGrantChanged } from "../modules/read_model/listeners/wiring.listener";

const TENANT = "ten_race";
const LEAD = "usr_lead";
const GRANT = "grt_dsl";

const msg = (kind: GrantChangedV1["kind"], dedupeKey: string): GrantChangedV1 => ({
  version: 1,
  dedupeKey,
  tenantId: TENANT,
  kind,
  grantId: GRANT,
  userId: LEAD,
  role: "dsl",
  permission: null,
  scopePath: "root",
  occurredAt: new Date().toISOString(),
});

const onRota = () => fake.rota.filter((r) => r.tenantId === TENANT).map((r) => r.userId);

beforeEach(() => {
  fake.rota.length = 0;
  fake.leads.clear();
  fake.extra.clear();
  Object.assign(fake.counts, { creates: 0, removes: 0, flushes: 0, resolves: 0, roots: 0 });
  fake.tellOwnersNoLead.mockClear();
});

describe("safety-dsl-rota: the given / revoked race (pure, fake iam)", () => {
  it("a stale given after revoked never re-adds the lead", async () => {
    // They were the lead (on the rota); iam has since taken the grant back.
    fake.rota.push({ tenantId: TENANT, userId: LEAD, name: "Lead", updatedAt: new Date(0) });
    await onGrantChanged(msg("revoked", "g2"));
    expect(onRota()).toEqual([]);
    // Pub/Sub has no order: the old "given" arrives after the revoke. iam says NOT a lead.
    await onGrantChanged(msg("given", "g1"));
    expect(onRota()).not.toContain(LEAD);
    expect(onRota()).toEqual([]);
    expect(fake.counts.creates).toBe(0);
    // The handler asked iam each time instead of trusting the message.
    expect(fake.counts.resolves).toBe(2);
  });

  it("a duplicate given is a no-op", async () => {
    fake.leads.add(`${TENANT}:${LEAD}`);
    await onGrantChanged(msg("given", "g1"));
    expect(onRota()).toEqual([LEAD]);
    const after = { ...fake.counts };
    // At-least-once delivery: the same "given" again.
    await onGrantChanged(msg("given", "g1"));
    expect(onRota()).toEqual([LEAD]);
    expect(fake.counts.creates).toBe(1);
    expect(fake.counts.removes).toBe(0);
    // No second write of any kind, and the owners are never told there is no lead.
    expect(fake.counts.flushes).toBe(after.flushes);
    expect(fake.tellOwnersNoLead).not.toHaveBeenCalled();
  });
});

describe("safety-dsl-rota: one lead rule with iam (ACA-3088, pure, fake iam)", () => {
  it("a dsl grant on a branch joins the rota: a real lead for its branch", async () => {
    fake.extra.set(`${TENANT}:${LEAD}`, [
      { role: "dsl", scopePath: "root.branch", conditions: [] },
    ]);
    await onGrantChanged(msg("given", "g1"));
    expect(onRota()).toEqual([LEAD]);
    expect(fake.counts.creates).toBe(1);
  });

  it("a dsl grant with a condition never joins the rota", async () => {
    fake.extra.set(`${TENANT}:${LEAD}`, [
      { role: "dsl", scopePath: "root", conditions: ["own-records"] },
      { role: "dsl", scopePath: "root.branch", conditions: ["own-teams"] },
    ]);
    await onGrantChanged(msg("given", "g1"));
    expect(onRota()).toEqual([]);
    expect(fake.counts.creates).toBe(0);
  });

  it("a rota member left holding only a conditioned dsl grant is taken off", async () => {
    // On the rota from before; iam now holds only a conditioned grant for them (a lead nowhere).
    fake.rota.push({ tenantId: TENANT, userId: LEAD, name: "Lead", updatedAt: new Date(0) });
    fake.extra.set(`${TENANT}:${LEAD}`, [
      { role: "dsl", scopePath: "root.branch", conditions: ["own-records"] },
    ]);
    await onGrantChanged(msg("given", "g1"));
    expect(onRota()).toEqual([]);
    expect(fake.counts.removes).toBe(1);
  });

  it("a dsl grant on the root, unconditioned, joins the rota", async () => {
    fake.leads.add(`${TENANT}:${LEAD}`);
    await onGrantChanged(msg("given", "g1"));
    expect(onRota()).toEqual([LEAD]);
  });
});
