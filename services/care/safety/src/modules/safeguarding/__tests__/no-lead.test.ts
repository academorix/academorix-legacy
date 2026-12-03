import { consoleRolesWith } from "@academorix/iam";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { iam, safety, tenancy } from "~encore/clients";

import { newPublicId } from "@academorix/db";

import type { AuthData } from "#lib/auth-data";
import { authAs, grant, idem } from "#lib/testing";
import { writeDslGrantAt } from "../../../../../../platform/iam/src/modules/grants/actions/dsl-lead-testing";
import * as core from "../../read_model/services/core.service";
import * as internal from "../../read_model/actions/internal.action";
import * as auditPublish from "../../safety/functions/audit-publish.function";
import {
  CASES_WITHOUT_LEAD,
  LEADLESS_BATCH,
  NO_LEAD_RECIPIENT_PERMISSION,
  NO_LEAD_REMINDER_CHECK,
  NO_LEAD_ROUTED_TO,
  REMINDER_CHECK_FAILED,
  remindNoLead,
  remindNoLeadSafely,
  retryNoLeadChecks,
  tellOwnersNoLead,
} from "../actions/no-lead.action";
import { noLeadRetries } from "../../../infra/cache";
import { careWorld, code, type CareWorld } from "../../../__tests__/test-world";
import { seedDslRota } from "../../../__tests__/dsl-rota-seed";

/*
 * "No safeguarding lead" (owner review 2026-11-15, B1). A concern raised while the rota is empty
 * reaches nobody, so the academy's owners and admins are told, without any detail, and the
 * receipt says so truthfully. Owners and admins still cannot read the case.
 */

let w: CareWorld;
let adam: string;

const rota = (members: { userId: string; name: string }[]) => seedDslRota(w.tenantId, members);

const raise = (who = w.headCoach) =>
  safety.raiseConcern(
    {
      idempotencyKey: idem(),
      athleteId: adam,
      category: "welfare",
      severity: "high",
      summary: "Arrived hungry three sessions in a row and very tired.",
    },
    { authData: who },
  );

/** The rota as IAM answers it: the test world's grants are not stored in IAM. */
const iamHolders = () =>
  vi.spyOn(iam, "permissionHolders").mockImplementation(async () => ({
    holders: [
      { userId: w.owner.userID, role: "owner" },
      { userId: w.admin.userID, role: "admin" },
    ],
  }));

const spyEmit = () => vi.spyOn(core, "emitIntentsOrThrow");
const noLeadIntents = (spy: ReturnType<typeof spyEmit>) =>
  spy.mock.calls.flatMap(([i]) => i).filter((i) => i.kind === "no_safeguarding_lead");

beforeAll(async () => {
  w = await careWorld("nolead");
  adam = w.u10.athletes[0]!;
});

afterEach(() => vi.restoreAllMocks());

describe("who is told", () => {
  it("owners and admins are exactly the holders of the permission the notice asks for", () => {
    expect(NO_LEAD_RECIPIENT_PERMISSION).toBe("settings.tenant.edit");
    expect([...consoleRolesWith("settings.tenant.edit")].sort()).toEqual(["admin", "owner"]);
  });
});

describe("a concern raised with an empty rota", () => {
  it("tells owners and admins without any detail, and the receipt says so", async () => {
    await rota([]);
    const holders = iamHolders();
    const emit = spyEmit();
    const r = await raise();
    expect(r).toMatchObject({
      routedTo: NO_LEAD_ROUTED_TO,
      noLead: true,
      ownerTold: true,
    });
    expect(r.reference).toMatch(/^SG-\d{4}-\d{3}$/);
    expect(holders).toHaveBeenCalledWith({ permission: "settings.tenant.edit" }, expect.anything());
    const told = noLeadIntents(emit);
    expect(told.map((i) => i.recipientUserId).sort()).toEqual(
      [w.owner.userID, w.admin.userID].sort(),
    );
    for (const i of told) {
      expect(i.category).toBe("account");
      expect(i.title).toBe("A safeguarding case has no lead who covers it");
      expect(i.body).toBe("A safeguarding case has no lead who covers it. Name a lead now.");
      // No child, no case, no summary text anywhere in what was sent.
      expect(JSON.stringify(i)).not.toMatch(/hungry|tired|Adam|SG-\d{4}/);
      expect(i.athleteId).toBeNull();
    }
  });

  it("owners and admins still cannot read the case or the log", async () => {
    for (const who of [w.owner, w.admin]) {
      expect(await code(safety.safeguardingCases({ authData: who }))).toBe("permission_denied");
      const cases = await code(safety.safeguardingCase({ id: "sgc_unknown" }, { authData: who }));
      expect(["not_found", "invalid_argument"]).toContain(cases);
    }
  });

  it("says the owner was not reached when nobody could be found, instead of claiming it", async () => {
    await rota([]);
    vi.spyOn(iam, "permissionHolders").mockResolvedValue({ holders: [] });
    const r = await raise();
    expect(r).toMatchObject({ noLead: true, ownerTold: false });
  });
});

describe("with a lead on the rota, nothing changes", () => {
  it("routes to the lead by name and tells nobody about a missing lead", async () => {
    await rota([{ userId: w.dsl.userID, name: "Dana DSL" }]);
    iamHolders();
    const emit = spyEmit();
    const r = await raise();
    expect(r).toMatchObject({ routedTo: "Dana DSL", noLead: false, ownerTold: false });
    expect(noLeadIntents(emit)).toEqual([]);
  });
});

describe("the daily reminder and the rota emptying later", () => {
  it("while a case is open and the rota is empty it repeats each day, the same notice within a day", async () => {
    await rota([]);
    iamHolders();
    const day1 = new Date("2030-01-01T07:00:00.000Z");
    const day2 = new Date("2030-01-02T07:00:00.000Z");
    const emit = spyEmit();
    expect(await tellOwnersNoLead(w.tenantId, day1)).toBe(2);
    expect(await tellOwnersNoLead(w.tenantId, day2)).toBe(2);
    const keys = noLeadIntents(emit).map((i) => i.dedupeKey);
    expect(keys).toHaveLength(4);
    expect(new Set(keys).size).toBe(4); // one per recipient per day
    expect(keys.filter((k) => k.includes("2030-01-01"))).toHaveLength(2);
    // The count only: never a case.
    expect(noLeadIntents(emit)[0]!.data).toMatchObject({ day: "2030-01-01" });
    expect(Number((noLeadIntents(emit)[0]!.data as { cases: number }).cases)).toBeGreaterThan(0);
  });

  it("stays quiet once there is a lead (the rota became non-empty again)", async () => {
    await rota([{ userId: w.dsl.userID, name: "Dana DSL" }]);
    iamHolders();
    const emit = spyEmit();
    expect(await tellOwnersNoLead(w.tenantId)).toBe(0);
    expect(noLeadIntents(emit)).toEqual([]);
  });

  it("lists the academy among those with open cases and no lead, ids only", async () => {
    await rota([]);
    expect((await safety.leadlessTenants({ ids: [w.tenantId] })).ids).toEqual([w.tenantId]);
    await rota([{ userId: w.dsl.userID, name: "Dana DSL" }]);
    expect((await safety.leadlessTenants({ ids: [w.tenantId] })).ids).toEqual([]);
  });

  it("an academy that never had a case is never reported", async () => {
    const other = await careWorld("noleadb");
    await seedDslRota(other.tenantId, []);
    expect((await safety.leadlessTenants({ ids: [other.tenantId] })).ids).toEqual([]);
  });
});

describe("a child-safety concern from the community with an empty rota (L4)", () => {
  const community = () =>
    safety.raiseCommunityConcern(
      {
        idempotencyKey: idem(),
        athleteId: null,
        raisedBy: w.headCoach.userID,
        summary: "A live stream was reported.",
      },
      { authData: w.headCoach },
    );

  it("tells owners and admins like an ordinary concern, without detail", async () => {
    await rota([]);
    iamHolders();
    const emit = spyEmit();
    const r = await community();
    expect(r.reference).toMatch(/^SG-\d{4}-\d{3}$/);
    const told = noLeadIntents(emit);
    expect(told.map((i) => i.recipientUserId).sort()).toEqual(
      [w.owner.userID, w.admin.userID].sort(),
    );
    expect(JSON.stringify(told)).not.toMatch(/stream|reported|SG-\d{4}/);
  });

  it("tells nobody about a missing lead when there is one", async () => {
    await rota([{ userId: w.dsl.userID, name: "Dana DSL" }]);
    iamHolders();
    const emit = spyEmit();
    await community();
    expect(noLeadIntents(emit)).toEqual([]);
  });
});

describe("the notice never fails the request that saved the concern (L5)", () => {
  it("a failed open-case count after the commit is logged and the receipt still answers", async () => {
    await rota([]);
    iamHolders();
    const real = core.dslRota;
    let calls = 0;
    // The first read is the raise's own transaction; the second is the count after the commit.
    vi.spyOn(core, "dslRota").mockImplementation(async (em) => {
      calls += 1;
      if (calls >= 2) throw new Error("database went away");
      return real(em);
    });
    const r = await raise();
    expect(r.reference).toMatch(/^SG-\d{4}-\d{3}$/);
    expect(r).toMatchObject({ noLead: true, ownerTold: false });
    expect(calls).toBeGreaterThanOrEqual(2);
  });
});

describe("leadlessTenants checks academies in batches (L8)", () => {
  it(`never runs more than ${LEADLESS_BATCH} checks at once`, async () => {
    const ids = Array.from({ length: 35 }, () => newPublicId("tenant"));
    vi.spyOn(internal, "knownTenants").mockResolvedValue(ids);
    let inflight = 0;
    let peak = 0;
    vi.spyOn(core, "dslRota").mockImplementation(async () => {
      inflight += 1;
      peak = Math.max(peak, inflight);
      await new Promise((r) => setTimeout(r, 15));
      inflight -= 1;
      return [{ userId: w.dsl.userID, name: "Dana DSL" }] as never;
    });
    const out = await safety.leadlessTenants({ ids });
    expect(out.ids).toEqual([]);
    expect(peak).toBeGreaterThan(1);
    expect(peak).toBeLessThanOrEqual(LEADLESS_BATCH);
  });
});

/*
 * ACA-3088 s4 (CTO ruling 2 Dec): the daily reminder asks PER OPEN CASE whether a lead in force
 * covers the case's node (a root case needs a root lead; a branch case its branch's lead or a root
 * lead). Any uncovered open case: owners and admins are told and Ops is alerted, counts only. The
 * leads' grants are real iam rows (the count asks iam's resolve); the rota is seeded.
 */
describe("the daily reminder checks each open case (ACA-3088 s4)", () => {
  const day = new Date("2030-02-01T07:00:00.000Z");

  /** A lead with a real iam `dsl` grant on `node` (the count asks iam, not the rota). */
  const leadAt = async (
    world: CareWorld,
    node: { scopeId: string; path: string },
    name: string,
  ) => {
    const who = authAs({ tenantID: world.tenantId, grants: [grant("dsl", node.path)], name });
    await writeDslGrantAt(world.tenantId, who.userID, {
      scopeId: node.scopeId,
      scopePath: node.path,
    });
    return who;
  };
  const ownersOf = (world: CareWorld) =>
    vi.spyOn(iam, "permissionHolders").mockImplementation(async () => ({
      holders: [
        { userId: world.owner.userID, role: "owner" },
        { userId: world.admin.userID, role: "admin" },
      ],
    }));
  const concern = (world: CareWorld, athleteId: string | null) =>
    safety.raiseCommunityConcern(
      {
        idempotencyKey: idem(),
        athleteId,
        raisedBy: world.headCoach.userID,
        summary: "A community report about an item.",
      },
      { authData: world.headCoach },
    );
  const opsAlerts = (spy: { mock: { calls: unknown[][] } }) =>
    spy.mock.calls
      .map((c) => c[2] as { action: string })
      .filter((i) => i.action === CASES_WITHOUT_LEAD);
  /** Run the day's reminder for one academy with fresh spies; what it sent and alerted. */
  const runDay = async (world: CareWorld) => {
    ownersOf(world);
    const emit = spyEmit();
    const audit = vi.spyOn(auditPublish, "recordSystemAudit");
    const r = await remindNoLead(world.tenantId, day);
    const out = { r, told: noLeadIntents(emit), alerts: opsAlerts(audit) };
    vi.restoreAllMocks();
    return out;
  };

  it("only branch leads on the rota and an open ROOT case: the reminder goes and Ops is alerted", async () => {
    const x = await careWorld("noleadroot");
    const north = await leadAt(x, x.u12, "Uma Branch");
    await seedDslRota(x.tenantId, [{ userId: north.userID, name: "Uma Branch" }]);
    await concern(x, null); // names no child: the case sits on the academy root
    const { r, told, alerts } = await runDay(x);
    expect(r).toEqual({ cases: 1, told: 2 });
    expect(told.map((i) => i.recipientUserId).sort()).toEqual(
      [x.owner.userID, x.admin.userID].sort(),
    );
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({
      action: CASES_WITHOUT_LEAD,
      target: { type: "consistency_check", id: NO_LEAD_REMINDER_CHECK },
      changes: [{ field: "uncovered", after: 1, class: "internal" }],
    });
    // Counts only: no child, no case, no name, no summary anywhere in the notice or the alert.
    expect(JSON.stringify({ told, alerts })).not.toMatch(/sgc_|ath_|Uma|community report/);
    expect((await safety.leadlessTenants({ ids: [x.tenantId] })).ids).toEqual([x.tenantId]);
  });

  describe("a branch case", () => {
    let y: CareWorld;
    let u12Lead: AuthData;

    beforeAll(async () => {
      y = await careWorld("noleadbranch");
      u12Lead = await leadAt(y, y.u12, "Uma Branch");
      await seedDslRota(y.tenantId, [{ userId: u12Lead.userID, name: "Uma Branch" }]);
      await concern(y, y.u12.athletes[0]!);
    });

    it("covered by its branch lead: no reminder, no Ops alert", async () => {
      const { r, told, alerts } = await runDay(y);
      expect(r).toEqual({ cases: 0, told: 0 });
      expect(told).toEqual([]);
      expect(alerts).toEqual([]);
      expect((await safety.leadlessTenants({ ids: [y.tenantId] })).ids).toEqual([]);
    });

    it("with no branch lead but a root lead: no reminder, no Ops alert", async () => {
      await seedDslRota(y.tenantId, [{ userId: y.dsl.userID, name: "Dana DSL" }]);
      const { r, told, alerts } = await runDay(y);
      expect(r).toEqual({ cases: 0, told: 0 });
      expect(told).toEqual([]);
      expect(alerts).toEqual([]);
    });

    it("uncovered (its branch has no lead, no root lead on the rota): the reminder and the Ops alert", async () => {
      await seedDslRota(y.tenantId, [{ userId: u12Lead.userID, name: "Uma Branch" }]);
      await concern(y, y.u10.athletes[0]!); // U10 has no lead of its own
      const { r, told, alerts } = await runDay(y);
      expect(r).toEqual({ cases: 1, told: 2 }); // the U12 case stays covered
      expect(told).toHaveLength(2);
      expect(alerts).toHaveLength(1);
      expect(alerts[0]).toMatchObject({ changes: [{ field: "uncovered", after: 1 }] });
      expect((await safety.leadlessTenants({ ids: [y.tenantId] })).ids).toEqual([y.tenantId]);
    });
  });
});

/*
 * ACA-3101 s6 (CTO ruling 2 Dec): the reminder run fails safe. When iam or tenancy (or the database,
 * or telling the owners) fails for an academy, Ops gets `safeguarding_reminder.check_failed` (the
 * attempt number, the uncovered count when known; counts only) and the academy carries a retry mark
 * the hourly cron reruns; a finished run clears it.
 */
describe("the reminder run fails safe (ACA-3101 s6)", () => {
  let z: CareWorld;
  const at = new Date("2030-03-01T07:00:00.000Z");
  const key = () => ({ tenant: z.tenantId });
  const failedAlerts = (spy: { mock: { calls: unknown[][] } }) =>
    spy.mock.calls
      .map((c) => c[2] as { action: string })
      .filter((a) => a.action === REMINDER_CHECK_FAILED);
  const owners = () =>
    vi.spyOn(iam, "permissionHolders").mockImplementation(async () => ({
      holders: [
        { userId: z.owner.userID, role: "owner" },
        { userId: z.admin.userID, role: "admin" },
      ],
    }));

  beforeAll(async () => {
    z = await careWorld("noleadfail");
    // A lead on the rota and an open case: the count asks tenancy and iam.
    await seedDslRota(z.tenantId, [{ userId: z.dsl.userID, name: "Dana DSL" }]);
    await safety.raiseCommunityConcern(
      {
        idempotencyKey: idem(),
        athleteId: null,
        raisedBy: z.headCoach.userID,
        summary: "A community report about an item.",
      },
      { authData: z.headCoach },
    );
  });

  afterEach(async () => {
    await noLeadRetries.delete(key());
  });

  it("iam throws: the Ops alert goes and a retry is marked", async () => {
    vi.spyOn(iam, "resolve").mockRejectedValue(new Error("iam unavailable"));
    const audit = vi.spyOn(auditPublish, "recordSystemAudit");
    const r = await remindNoLeadSafely(z.tenantId, at);
    expect(r).toMatchObject({ ok: false, stage: "count", attempt: 1, uncovered: null });
    const alerts = failedAlerts(audit);
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({
      action: REMINDER_CHECK_FAILED,
      target: { type: "consistency_check", id: NO_LEAD_REMINDER_CHECK },
      changes: [{ field: "attempt", after: 1, class: "internal" }],
    });
    expect(await noLeadRetries.get(key())).toMatchObject({ attempt: 1 });
    // Counts only: no case, child or person in the alert.
    expect(JSON.stringify(alerts)).not.toMatch(/sgc_|ath_|Dana|community report/);
  });

  it("tenancy throws: the same", async () => {
    vi.spyOn(tenancy, "rootScope").mockRejectedValue(new Error("tenancy unavailable"));
    const audit = vi.spyOn(auditPublish, "recordSystemAudit");
    const r = await remindNoLeadSafely(z.tenantId, at);
    expect(r).toMatchObject({ ok: false, stage: "count", attempt: 1 });
    expect(failedAlerts(audit)).toHaveLength(1);
    expect(await noLeadRetries.get(key())).toMatchObject({ attempt: 1 });
  });

  it("success: no alert, and the retry mark is cleared", async () => {
    vi.spyOn(iam, "resolve").mockRejectedValue(new Error("iam unavailable"));
    await remindNoLeadSafely(z.tenantId, at);
    expect(await noLeadRetries.get(key())).toBeDefined();
    vi.restoreAllMocks();
    owners();
    const audit = vi.spyOn(auditPublish, "recordSystemAudit");
    const r = await remindNoLeadSafely(z.tenantId, new Date("2030-03-01T08:00:00.000Z"));
    expect(r.ok).toBe(true);
    expect(failedAlerts(audit)).toEqual([]);
    expect(await noLeadRetries.get(key())).toBeUndefined();
  });

  it("the hourly retry reruns a marked academy and clears its mark once it finishes", async () => {
    vi.spyOn(iam, "resolve").mockRejectedValue(new Error("iam unavailable"));
    await remindNoLeadSafely(z.tenantId, at);
    vi.restoreAllMocks();
    owners();
    vi.spyOn(internal, "knownTenants").mockResolvedValue([z.tenantId]);
    await retryNoLeadChecks(new Date("2030-03-01T09:00:00.000Z"));
    expect(await noLeadRetries.get(key())).toBeUndefined();
  });

  it("telling the owners fails: the alert carries the uncovered count", async () => {
    // Only someone who leads nothing on the rota: the open root case is uncovered (1).
    await seedDslRota(z.tenantId, [{ userId: z.headCoach.userID, name: "Hal Coach" }]);
    try {
      vi.spyOn(iam, "permissionHolders").mockRejectedValue(new Error("iam unavailable"));
      const audit = vi.spyOn(auditPublish, "recordSystemAudit");
      const r = await remindNoLeadSafely(z.tenantId, at);
      expect(r).toMatchObject({ ok: false, stage: "tell", attempt: 1, uncovered: 1 });
      expect(failedAlerts(audit)).toHaveLength(1);
      expect(failedAlerts(audit)[0]).toMatchObject({
        changes: [
          { field: "attempt", after: 1, class: "internal" },
          { field: "uncovered", after: 1, class: "internal" },
        ],
      });
      // The daily no-lead Ops alert still went.
      expect(
        audit.mock.calls.filter((c) => (c[2] as { action: string }).action === CASES_WITHOUT_LEAD),
      ).toHaveLength(1);
    } finally {
      await seedDslRota(z.tenantId, [{ userId: z.dsl.userID, name: "Dana DSL" }]);
    }
  });
});
