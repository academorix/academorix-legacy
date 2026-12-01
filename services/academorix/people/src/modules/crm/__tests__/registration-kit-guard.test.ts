/**
 * Kit handed out at registration (ACA-1912 follow-ups, CTO rulings 30 Nov), Encore suite written for
 * ci-box (not run on box 1):
 *
 * - The early path. A hand-out arms a guard row and marks the kit attempted BEFORE commerce takes
 *   stock. The race the ruling names: the hand-out's commerce step commits, the hand-out dies
 *   before recording its put-back, and a decline relayed in between found nothing to return. The
 *   guard stays, the relay runs it after its hold and puts the kit back; at no point is kit out on
 *   a closed request without an open row. A guard of a request still open is finished without
 *   asking commerce; a closed request arms nothing; a hand-out that settles removes its guard.
 * - Outbox noise. A decline stages no put-back row when people knows no kit was handed out
 *   (`kit_state` none), and still stages one when kit is known (issued or attempted) or unknown (a
 *   registration from before migration 26: NULL, the column's default; every create sets none).
 */
import { fromPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { commerce, people } from "~encore/clients";

import { getOrm } from "../../../database/orm";
import { buildTestWorld, draft, idem, letters, type TestWorld } from "../../../__tests__/testing";
import {
  armKitHandOut,
  liveKitReversalPorts,
  relayTenantKitReversals,
  type KitReversalPorts,
} from "../actions/registration-kit-outbox";

let W: TestWorld;
let shirt: string;

interface OutboxRow {
  phase: string;
  attempts: number;
  reversed_lines: number | null;
  done: boolean;
  dead: boolean;
  due_now: boolean;
}

/** This registration's outbox rows, oldest first (RLS: W's academy). */
const outboxRows = async (registrationId: string) =>
  withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
    em.execute<OutboxRow[]>(
      `SELECT phase, attempts, reversed_lines, done_at IS NOT NULL AS done,
              dead_lettered_at IS NOT NULL AS dead, next_attempt_at <= now() AS due_now
         FROM registration_kit_outbox WHERE registration_id = ?::uuid ORDER BY created_at`,
      [fromPublicId("registration", registrationId)],
    ),
  );

/** Rows still to run (queued or retrying): the "a row exists for this kit" invariant. */
const openRows = async (registrationId: string) =>
  (await outboxRows(registrationId)).filter((r) => !r.done && !r.dead);

const kitStateOfReg = async (registrationId: string) =>
  (
    await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
      em.execute<{ kit_state: string | null }[]>(
        `SELECT kit_state FROM registrations WHERE id = ?::uuid`,
        [fromPublicId("registration", registrationId)],
      ),
    )
  )[0]?.kit_state;

/** Simulates the hold elapsing: this registration's open rows become due now. */
const holdElapsed = async (registrationId: string) =>
  withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
    em.execute(
      `UPDATE registration_kit_outbox SET next_attempt_at = now() - interval '1 second'
        WHERE registration_id = ?::uuid AND done_at IS NULL AND dead_lettered_at IS NULL`,
      [fromPublicId("registration", registrationId)],
    ),
  );

const shelf = async () =>
  (
    await commerce.adminShopStock({ scopeId: W.branch.id, productId: shirt }, { authData: W.owner })
  ).levels.find((l) => l.variant === "M")?.onHand ?? 0;

/** Ports that record every commerce call and pass it on to the live reversal. */
function spyPorts() {
  const calls: string[] = [];
  const ports: KitReversalPorts = {
    reverse: async (tenantId, actorUserId, req) => {
      calls.push(req.registrationId);
      return liveKitReversalPorts.reverse(tenantId, actorUserId, req);
    },
    alert: () => undefined,
  };
  return { ports, calls };
}

/** A family's open request. */
async function openRequest() {
  const made = await people.createAthlete(draft(W.teams.u10.id), { authData: W.frontDesk });
  const userId = made.guardians[0]?.userId ?? "";
  await W.claim(userId);
  const family = W.guardianAuth(userId, "Mona Nasser");
  return people.submitRegistration(
    {
      idempotencyKey: idem(),
      child: {
        firstName: "Lina",
        lastName: `Guard${letters(4)}`,
        dateOfBirth: "2017-02-02",
        gender: "female",
      },
      guardian: {
        firstName: "Mona",
        lastName: "Nasser",
        email: `mona.${letters(6)}@example.com`,
        phone: null,
      },
      sportKey: "football",
      preferredTeamId: W.teams.u10.id,
      marketingConsent: false,
    },
    { authData: family },
  );
}

/** The hand-out's commerce step on its own (what the hand-out sends, with its client key). */
const commerceStep = (registrationId: string, clientKey: string) =>
  commerce.issueRegistrationKit(
    {
      idempotencyKey: clientKey,
      registrationId,
      athleteId: null,
      scopeId: W.branch.id,
      items: [{ productId: shirt, variant: "M", quantity: 1 }],
    },
    { authData: W.frontDesk },
  );

/** The hand-out's early path on its own, as the front desk (what `handOutRegistrationKit` runs first). */
const arm = async (registrationId: string, clientKey: string) =>
  withTenant(await getOrm(), W.frontDesk, (em) =>
    armKitHandOut(em, W.frontDesk, registrationId, clientKey),
  );

const decline = (id: string) =>
  people.decideRegistration(
    { idempotencyKey: idem(), id, decision: "decline", reason: "No places this term" },
    { authData: W.frontDesk },
  );

beforeAll(async () => {
  W = await buildTestWorld("kitguard");
  shirt = (
    await commerce.upsertProduct(
      {
        idempotencyKey: idem(),
        kind: "kit",
        name: "Guard shirt",
        description: "",
        priceMinor: 3_000,
        currency: "AED",
        returnWindowDays: 30,
        variants: ["M"],
        sessions: null,
        active: true,
      },
      { authData: W.owner },
    )
  ).id;
  await commerce.moveShopStock(
    {
      idempotencyKey: idem(),
      productId: shirt,
      variant: "M",
      scopeId: W.branch.id,
      reason: "received",
      quantity: 40,
    },
    { authData: W.owner },
  );
});

describe("the hand-out's early path (the race)", () => {
  it("a hand-out that dies after commerce committed, with a decline relayed in between, still gets its kit put back", async () => {
    const reg = await openRequest();
    const before = await shelf();
    const clientKey = idem();
    // 1. The hand-out's early path: guard armed, kit attempted, before commerce is asked.
    expect(await arm(reg.id, clientKey)).toBe(true);
    expect(await kitStateOfReg(reg.id)).toBe("attempted");
    expect(await outboxRows(reg.id)).toEqual([
      expect.objectContaining({ phase: "hand_out_guard", done: false, due_now: false }),
    ]);
    // 2. A decline commits while the hand-out's commerce step is in flight: it stages its row
    //    (the kit is attempted, not known to be none) ...
    expect((await decline(reg.id)).status).toBe("declined");
    // 3. ... and the relay runs that row before commerce commits: nothing to return yet.
    const spy = spyPorts();
    expect(await relayTenantKitReversals(W.tenantId, spy.ports)).toEqual({
      done: 1,
      retrying: 0,
      deadLettered: 0,
    });
    expect(spy.calls).toEqual([reg.id]);
    expect(await shelf()).toBe(before);
    // 4. The hand-out's commerce step commits; the hand-out then dies before its settle.
    expect((await commerceStep(reg.id, clientKey)).kit).toHaveLength(1);
    expect(await shelf()).toBe(before - 1);
    // The kit is out on a closed request, and a row still stands for it: the guard.
    expect(await openRows(reg.id)).toEqual([
      expect.objectContaining({ phase: "hand_out_guard", due_now: false }),
    ]);
    // Held back: a relay pass before the hold elapses leaves it alone.
    expect((await relayTenantKitReversals(W.tenantId, spy.ports)).done).toBe(0);
    expect(await shelf()).toBe(before - 1);
    // 5. The hold elapses: the relay runs the guard, finds the request closed, puts the kit back.
    await holdElapsed(reg.id);
    expect(await relayTenantKitReversals(W.tenantId, spy.ports)).toEqual({
      done: 1,
      retrying: 0,
      deadLettered: 0,
    });
    expect(spy.calls).toEqual([reg.id, reg.id]);
    expect(await shelf()).toBe(before);
    expect(await openRows(reg.id)).toEqual([]);
    expect((await outboxRows(reg.id)).find((r) => r.phase === "hand_out_guard")).toMatchObject({
      done: true,
      reversed_lines: 1,
    });
  });

  it("a guard whose request is still open finishes without asking commerce; a later decline puts the kit back", async () => {
    const reg = await openRequest();
    const before = await shelf();
    const clientKey = idem();
    expect(await arm(reg.id, clientKey)).toBe(true);
    await commerceStep(reg.id, clientKey);
    // The hand-out died before its settle; the request is still open when the hold elapses.
    await holdElapsed(reg.id);
    const spy = spyPorts();
    expect((await relayTenantKitReversals(W.tenantId, spy.ports)).done).toBe(1);
    expect(spy.calls).toEqual([]);
    expect(await shelf()).toBe(before - 1);
    expect(await outboxRows(reg.id)).toEqual([
      expect.objectContaining({ phase: "hand_out_guard", done: true, reversed_lines: null }),
    ]);
    // The kit stays attempted, so the decline stages its own row and the relay puts it back.
    expect(await kitStateOfReg(reg.id)).toBe("attempted");
    await decline(reg.id);
    expect((await relayTenantKitReversals(W.tenantId)).done).toBe(1);
    expect(await shelf()).toBe(before);
  });

  it("a closed request arms nothing and gets no kit", async () => {
    const reg = await openRequest();
    await decline(reg.id);
    const before = await shelf();
    expect(await arm(reg.id, idem())).toBe(false);
    expect(await kitStateOfReg(reg.id)).toBe("none");
    expect(await outboxRows(reg.id)).toEqual([]);
    const refused = await people
      .handOutRegistrationKit(
        {
          idempotencyKey: idem(),
          id: reg.id,
          scopeId: W.branch.id,
          items: [{ productId: shirt, variant: "M", quantity: 1 }],
        },
        { authData: W.frontDesk },
      )
      .then(
        () => "ok",
        (e: { code?: string }) => e.code ?? "unknown",
      );
    expect(refused).toBe("failed_precondition");
    expect(await shelf()).toBe(before);
  });

  it("a hand-out that settles removes its guard and records the kit as issued", async () => {
    const reg = await openRequest();
    await people.handOutRegistrationKit(
      {
        idempotencyKey: idem(),
        id: reg.id,
        scopeId: W.branch.id,
        items: [{ productId: shirt, variant: "M", quantity: 1 }],
      },
      { authData: W.frontDesk },
    );
    expect(await outboxRows(reg.id)).toEqual([]);
    expect(await kitStateOfReg(reg.id)).toBe("issued");
  });

  it("a hand-out commerce refuses removes its guard and leaves the kit attempted (unknown)", async () => {
    const reg = await openRequest();
    const refused = await people
      .handOutRegistrationKit(
        {
          idempotencyKey: idem(),
          id: reg.id,
          scopeId: W.branch.id,
          items: [{ productId: shirt, variant: "M", quantity: 10_000 }],
        },
        { authData: W.frontDesk },
      )
      .then(
        () => "ok",
        (e: { code?: string }) => e.code ?? "unknown",
      );
    expect(refused).not.toBe("ok");
    expect(await outboxRows(reg.id)).toEqual([]);
    expect(await kitStateOfReg(reg.id)).toBe("attempted");
  });
});

describe("kit_state: default NULL, create sets none (CTO ruling, 30 Nov)", () => {
  it("the column defaults to NULL and a new request starts at none, set by its create", async () => {
    const defaults = await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
      em.execute<{ column_default: string | null; is_nullable: string }[]>(
        `SELECT column_default, is_nullable FROM information_schema.columns
          WHERE table_name = 'registrations' AND column_name = 'kit_state'`,
      ),
    );
    expect(defaults).toEqual([{ column_default: null, is_nullable: "YES" }]);
    const reg = await openRequest();
    expect(await kitStateOfReg(reg.id)).toBe("none");
  });
});

describe("outbox noise: the decision's row", () => {
  it("no row when people knows no kit was handed out", async () => {
    const reg = await openRequest();
    expect(await kitStateOfReg(reg.id)).toBe("none");
    expect((await decline(reg.id)).status).toBe("declined");
    expect(await outboxRows(reg.id)).toEqual([]);
  });

  it("a row when kit is known", async () => {
    const reg = await openRequest();
    await people.handOutRegistrationKit(
      {
        idempotencyKey: idem(),
        id: reg.id,
        scopeId: W.branch.id,
        items: [{ productId: shirt, variant: "M", quantity: 1 }],
      },
      { authData: W.frontDesk },
    );
    expect(await kitStateOfReg(reg.id)).toBe("issued");
    await decline(reg.id);
    expect(await outboxRows(reg.id)).toEqual([
      expect.objectContaining({ phase: "decision", done: false }),
    ]);
    expect((await relayTenantKitReversals(W.tenantId)).done).toBe(1);
  });

  it("a row when it is unknown (a registration from before migration 26)", async () => {
    const reg = await openRequest();
    await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
      em.execute(`UPDATE registrations SET kit_state = NULL WHERE id = ?::uuid`, [
        fromPublicId("registration", reg.id),
      ]),
    );
    await decline(reg.id);
    expect(await outboxRows(reg.id)).toEqual([
      expect.objectContaining({ phase: "decision", done: false }),
    ]);
    // Nothing was handed out, so the relay finds nothing and finishes the row.
    expect((await relayTenantKitReversals(W.tenantId)).done).toBe(1);
  });

  it("a row when a hand-out was started (attempted)", async () => {
    const reg = await openRequest();
    expect(await arm(reg.id, idem())).toBe(true);
    await decline(reg.id);
    expect((await outboxRows(reg.id)).map((r) => r.phase).sort()).toEqual([
      "decision",
      "hand_out_guard",
    ]);
  });
});
