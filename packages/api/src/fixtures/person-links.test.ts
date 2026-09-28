import { describe, expect, it } from "vitest";

import type { Id } from "@academorix/domain";
import { isApiError } from "../errors";
import { createFixtureClient } from "./client";

const NOW = new Date("2026-09-23T13:00:00Z");
const failure = async (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: unknown) => (isApiError(e) ? `${e.code}: ${e.message}` : String(e)),
  );
let n = 0;
const key = () => `pk${++n}`;

/** One world, several people — switching the session keeps the shared state. */
async function world() {
  const c = createFixtureClient({ latencyMs: 0, now: NOW });
  const as = async (email: string) => {
    await c.signIn({ email });
    return c;
  };
  return { c, as };
}

const HAWKS_RAMI = "01JR-AMI9-HAWK";
const RAMI_DOB = `${NOW.getUTCFullYear() - 12}-03-17`;

describe("lookup", () => {
  it("answers exactly { found } — id AND date of birth", async () => {
    const { as } = await world();
    const c = await as("reem@elite.academy");
    expect(await c.lookupAcademorixId({ personId: HAWKS_RAMI, dateOfBirth: RAMI_DOB })).toEqual({
      found: true,
    });
    const misses = [
      await c.lookupAcademorixId({ personId: HAWKS_RAMI, dateOfBirth: "2000-01-01" }),
      await c.lookupAcademorixId({ personId: "0000-0000-0000", dateOfBirth: RAMI_DOB }),
      await c.lookupAcademorixId({ personId: "nonsense", dateOfBirth: RAMI_DOB }),
    ];
    for (const m of misses) expect(m).toStrictEqual({ found: false });
  });

  it("is rate limited per caller, logged and audited", async () => {
    const { c, as } = await world();
    await as("reem@elite.academy");
    const before = (await c.personLinks()).limit.remaining;
    for (let i = 0; i < before; i++)
      await c.lookupAcademorixId({ personId: HAWKS_RAMI, dateOfBirth: "2000-01-01" });
    expect(
      await failure(c.lookupAcademorixId({ personId: HAWKS_RAMI, dateOfBirth: RAMI_DOB })),
    ).toMatch(/^resource_exhausted: Too many lookups/);
    const overview = await c.personLinks();
    expect(overview.limit.remaining).toBe(0);
    expect(overview.lookups[0]).toMatchObject({
      limited: true,
      queriedHint: "…HAWK",
      byName: "Reem Aziz",
    });
    // another staff member at the same academy has their own budget
    await as("hessa@elite.academy");
    expect(await c.lookupAcademorixId({ personId: HAWKS_RAMI, dateOfBirth: RAMI_DOB })).toEqual({
      found: true,
    });
    await as("reem@elite.academy");
    const log = await c.auditLog({ action: "person.looked_up" });
    expect(log.items.length).toBeGreaterThan(before);
  });

  it("coaches and families can't look people up", async () => {
    const { as } = await world();
    expect(
      await failure(
        (await as("omar@elite.academy")).lookupAcademorixId({
          personId: HAWKS_RAMI,
          dateOfBirth: RAMI_DOB,
        }),
      ),
    ).toMatch(/^permission_denied/);
  });
});

describe("requests and consent", () => {
  it("an academy requests; a miss looks the same as a wrong DOB", async () => {
    const { as } = await world();
    const c = await as("reem@elite.academy");
    const miss = await failure(
      c.requestPersonLink({
        idempotencyKey: key(),
        personId: HAWKS_RAMI,
        dateOfBirth: "2000-01-01",
        fields: ["name"],
        purpose: "Trial for the U12 squad",
      }),
    );
    expect(miss).toBe("not_found: No match for that Academorix ID and date of birth");
    // Rami already has an approved link from Elite
    expect(
      await failure(
        c.requestPersonLink({
          idempotencyKey: key(),
          personId: HAWKS_RAMI,
          dateOfBirth: RAMI_DOB,
          fields: ["name"],
          purpose: "Trial for the U12 squad",
        }),
      ),
    ).toMatch(/already has an open request/);
    expect(
      await failure(
        c.requestPersonLink({
          idempotencyKey: key(),
          personId: HAWKS_RAMI,
          dateOfBirth: RAMI_DOB,
          fields: ["name", "medical"],
          purpose: "Trial for the U12 squad",
        }),
      ),
    ).toMatch(/lookups|Medical|open request/);
  });

  it("the family approves only some fields; the academy then reads exactly those", async () => {
    const { c, as } = await world();
    // Reem is also owner at Ace Tennis Club: switch there and ask about Adam (Elite's athlete).
    await as("reem@elite.academy");
    await c.switchTenant({ idempotencyKey: key(), tenantId: "ten_ace" as Id<"tenant"> });
    const adam = {
      personId: "01JA-DAM0-K2P7",
      dateOfBirth: c.world.athletes.find((a) => a.id === "ath_adam")!.dateOfBirth,
    };
    const sent = await c.requestPersonLink({
      idempotencyKey: key(),
      ...adam,
      fields: ["name", "dateOfBirth", "sportHistory", "certificates"],
      purpose: "Adam is joining our Saturday juniors programme.",
    });
    expect(sent).toMatchObject({
      status: "pending",
      direction: "sent",
      personName: null,
      canReadShared: false,
    });
    expect(await failure(c.sharedPersonRecord(sent.id))).toMatch(/^not_found/);

    // Elite sees it as received (on its athlete)
    await c.switchTenant({ idempotencyKey: key(), tenantId: "ten_elite" as Id<"tenant"> });
    const elite = await c.personLinks();
    expect(elite.received.find((l) => l.id === sent.id)).toMatchObject({
      personName: "Adam Al Mansoori",
      athleteId: "ath_adam",
    });

    // Sara (mother) decides in the app — can't grant more than asked, or medical
    await as("sara@elite.academy");
    const mine = await c.myAcademorixIds();
    expect(mine.people.map((p) => p.athleteId).sort()).toEqual(["ath_adam", "ath_layla"]);
    const req = mine.requests.find((r) => r.id === sent.id)!;
    expect(req).toMatchObject({
      canDecide: true,
      decidedBy: "guardians",
      requesterTenantName: "Ace Tennis Club",
    });
    expect(
      await failure(
        c.decidePersonLink({
          idempotencyKey: key(),
          linkId: sent.id,
          approve: true,
          fields: ["name", "medical"],
        }),
      ),
    ).toMatch(/Medical information can never be shared/);
    expect(
      await failure(
        c.decidePersonLink({
          idempotencyKey: key(),
          linkId: sent.id,
          approve: true,
          fields: ["photo"],
        }),
      ),
    ).toMatch(/only share what the academy asked/);
    const approved = await c.decidePersonLink({
      idempotencyKey: key(),
      linkId: sent.id,
      approve: true,
      fields: ["name", "sportHistory"],
    });
    expect(approved).toMatchObject({
      status: "approved",
      grantedFields: ["name", "sportHistory"],
      canRevoke: true,
    });

    // Ace reads exactly those fields — never DOB, never medical
    await as("reem@elite.academy");
    await c.switchTenant({ idempotencyKey: key(), tenantId: "ten_ace" as Id<"tenant"> });
    const shared = await c.sharedPersonRecord(sent.id);
    expect(Object.keys(shared).sort()).toEqual(["fields", "name", "personId", "sportHistory"]);
    expect(JSON.stringify(shared)).not.toMatch(/medical|dateOfBirth/i);
    expect((await c.personLinks()).sent.find((l) => l.id === sent.id)?.personName).toBe(
      "Adam Al Mansoori",
    );

    // Sara revokes → nothing readable
    await as("sara@elite.academy");
    expect((await c.revokePersonLink({ idempotencyKey: key(), linkId: sent.id })).status).toBe(
      "revoked",
    );
    await as("reem@elite.academy");
    await c.switchTenant({ idempotencyKey: key(), tenantId: "ten_ace" as Id<"tenant"> });
    expect(await failure(c.sharedPersonRecord(sent.id))).toMatch(/^not_found/);
    await c.switchTenant({ idempotencyKey: key(), tenantId: "ten_elite" as Id<"tenant"> });
    const audit = await c.auditLog({ targetType: "person_link", targetId: sent.id });
    expect(audit.items.map((e) => e.action)).toEqual(
      expect.arrayContaining(["person_link.decided", "person_link.ended"]),
    );
  });

  it("only the child's guardians decide; others get not_found", async () => {
    const { c, as } = await world();
    await as("omar@elite.academy"); // Yousef's father, not Layla's
    const layla = (await c.myAcademorixIds()).requests;
    expect(layla.some((r) => r.athleteName.startsWith("Layla"))).toBe(false);
    await as("sara@elite.academy");
    const pending = (await c.myAcademorixIds()).requests.find((r) => r.status === "pending")!;
    await as("omar@elite.academy");
    expect(
      await failure(
        c.decidePersonLink({ idempotencyKey: key(), linkId: pending.id, approve: false }),
      ),
    ).toMatch(/^not_found/);
  });

  it("the requester can withdraw a pending request", async () => {
    const { c, as } = await world();
    await as("reem@elite.academy");
    const pending = (await c.personLinks()).sent.find((l) => l.status === "pending")!;
    expect(pending.canWithdraw).toBe(true);
    expect((await c.withdrawPersonLink({ idempotencyKey: key(), linkId: pending.id })).status).toBe(
      "withdrawn",
    );
    // Elite can read the approved Hawks link, which carries no date of birth
    const hawks = (await c.personLinks()).sent.find((l) => l.status === "approved")!;
    const rec = await c.sharedPersonRecord(hawks.id);
    expect(rec.name?.firstName).toBe("Rami");
    expect(rec.dateOfBirth).toBeUndefined();
  });
});
