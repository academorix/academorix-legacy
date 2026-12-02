import { consoleRolesWith } from "@academorix/iam";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { iam, safety } from "~encore/clients";

import { newPublicId } from "@academorix/db";

import { idem } from "#lib/testing";
import * as core from "../../read_model/services/core.service";
import * as internal from "../../read_model/actions/internal.action";
import {
  LEADLESS_BATCH,
  NO_LEAD_RECIPIENT_PERMISSION,
  NO_LEAD_ROUTED_TO,
  tellOwnersNoLead,
} from "../actions/no-lead.action";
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
      expect(i.title).toBe("No safeguarding lead is set");
      expect(i.body).toBe(
        "A safeguarding concern was raised and no safeguarding lead is set. Name a lead now.",
      );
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
