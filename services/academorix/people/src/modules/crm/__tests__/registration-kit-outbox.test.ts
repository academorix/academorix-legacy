/**
 * Kit handed out at registration (ACA-1912): the put-back outbox (Encore suite, run on ci-box).
 * A decline or withdrawal is never refused because commerce is down: the decision commits an
 * outbox row and never calls commerce; the relay puts the kit back once commerce answers, retries
 * with backoff while it does not, never reverses twice on a replay, dead-letters after the tenth
 * failure (or the first refusal no retry can change) and raises the alert once, with ids only.
 * Outbox rows are tenant-owned: another academy neither sees nor relays them, and a query outside
 * `withTenant` sees none.
 */
import { fromPublicId, withTenant } from "@academorix/db";
import { APIError } from "encore.dev/api";
import { beforeAll, describe, expect, it } from "vitest";
import { commerce, people } from "~encore/clients";

import { getOrm } from "../../../database/orm";
import { buildTestWorld, draft, idem, letters, type TestWorld } from "../../../__tests__/testing";
import {
  liveKitReversalPorts,
  relayKitReversal,
  relayTenantKitReversals,
  stageKitReversal,
  type KitReversalDeadLetter,
  type KitReversalPorts,
} from "../actions/registration-kit-outbox";
import { KIT_REVERSAL_MAX_ATTEMPTS } from "../actions/registration-kit-rules";

let W: TestWorld;
let other: TestWorld;
let shirt: string;

interface OutboxRow {
  id: string;
  phase: string;
  key: string;
  actor_user_id: string;
  attempts: number;
  last_error_code: string | null;
  reversed_lines: number | null;
  done: boolean;
  dead: boolean;
  due_now: boolean;
}

/** This registration's outbox rows, read in `tenantId`'s academy (RLS). */
const outboxRows = async (tenantId: string, registrationId: string) =>
  withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.execute<OutboxRow[]>(
      `SELECT id::text AS id, phase, key, actor_user_id, attempts, last_error_code,
              reversed_lines, done_at IS NOT NULL AS done, dead_lettered_at IS NOT NULL AS dead,
              next_attempt_at <= now() AS due_now
         FROM registration_kit_outbox WHERE registration_id = ?::uuid ORDER BY created_at`,
      [fromPublicId("registration", registrationId)],
    ),
  );

/** Make this registration's open rows due now (skips the backoff wait in the test). */
const makeDue = async (registrationId: string) =>
  withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
    em.execute(
      `UPDATE registration_kit_outbox SET next_attempt_at = now() - interval '1 second'
        WHERE registration_id = ?::uuid AND done_at IS NULL AND dead_lettered_at IS NULL`,
      [fromPublicId("registration", registrationId)],
    ),
  );

/** Ports whose commerce call fails with `code` (commerce down), recording every alert. */
function failingPorts(code: "unavailable" | "invalid_argument" = "unavailable") {
  const calls: string[] = [];
  const alerts: KitReversalDeadLetter[] = [];
  const ports: KitReversalPorts = {
    reverse: async (_tenantId, _actor, req) => {
      calls.push(req.registrationId);
      throw code === "unavailable"
        ? APIError.unavailable("commerce is down")
        : APIError.invalidArgument("refused");
    },
    alert: (d) => {
      alerts.push(d);
    },
  };
  return { ports, calls, alerts };
}

const shelf = async () =>
  (
    await commerce.adminShopStock({ scopeId: W.branch.id, productId: shirt }, { authData: W.owner })
  ).levels.find((l) => l.variant === "M")?.onHand ?? 0;

/** An open request handed one shirt, then declined by the front desk. */
async function declinedWithKit() {
  const made = await people.createAthlete(draft(W.teams.u10.id), { authData: W.frontDesk });
  const userId = made.guardians[0]?.userId ?? "";
  await W.claim(userId);
  const family = W.guardianAuth(userId, "Mona Nasser");
  const reg = await people.submitRegistration(
    {
      idempotencyKey: idem(),
      child: {
        firstName: "Lina",
        lastName: `Box${letters(4)}`,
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
  await people.handOutRegistrationKit(
    {
      idempotencyKey: idem(),
      id: reg.id,
      scopeId: W.branch.id,
      items: [{ productId: shirt, variant: "M", quantity: 1 }],
    },
    { authData: W.frontDesk },
  );
  const decisionKey = idem();
  const declined = await people.decideRegistration(
    { idempotencyKey: decisionKey, id: reg.id, decision: "decline", reason: "No places" },
    { authData: W.frontDesk },
  );
  return { reg, declined, decisionKey };
}

/** The ledger's movements for this registration's shirts, newest first. */
const movements = async (registrationId: string) =>
  (
    await commerce.adminShopStockMovements(
      { productId: shirt, scopeId: W.branch.id },
      { authData: W.owner },
    )
  ).movements.filter((m) => m.registrationId === registrationId);

beforeAll(async () => {
  W = await buildTestWorld("kitbox");
  other = await buildTestWorld("kitbox2");
  shirt = (
    await commerce.upsertProduct(
      {
        idempotencyKey: idem(),
        kind: "kit",
        name: "Training shirt",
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
      quantity: 30,
    },
    { authData: W.owner },
  );
});

describe("registration kit put-back outbox", () => {
  it("the decision succeeds with commerce down, and the kit goes back once commerce is back", async () => {
    const before = await shelf();
    const { reg, declined } = await declinedWithKit();
    // The decision answered without commerce: one staged row, nothing put back yet.
    expect(declined.status).toBe("declined");
    expect(await shelf()).toBe(before - 1);
    const [staged] = await outboxRows(W.tenantId, reg.id);
    expect(staged).toMatchObject({
      phase: "decision",
      attempts: 0,
      actor_user_id: W.frontDesk.userID,
      done: false,
      dead: false,
    });
    expect(staged?.key).toMatch(/^kitrev\.[0-9a-f]{48}$/);

    // Commerce down: the attempt fails, the row waits out its backoff, the kit stays out.
    const down = failingPorts();
    expect(await relayTenantKitReversals(W.tenantId, down.ports)).toEqual({
      done: 0,
      retrying: 1,
      deadLettered: 0,
    });
    expect(down.calls).toEqual([reg.id]);
    expect(await outboxRows(W.tenantId, reg.id)).toEqual([
      expect.objectContaining({
        attempts: 1,
        last_error_code: "unavailable",
        done: false,
        due_now: false,
      }),
    ]);
    // Not due yet: a pass before the backoff ends does not touch it.
    expect((await relayTenantKitReversals(W.tenantId, down.ports)).retrying).toBe(0);
    expect(down.calls).toHaveLength(1);
    expect(await shelf()).toBe(before - 1);
    expect(down.alerts).toEqual([]);

    // Commerce back: the next due attempt puts the kit back with a compensating movement.
    await makeDue(reg.id);
    expect(await relayTenantKitReversals(W.tenantId)).toEqual({
      done: 1,
      retrying: 0,
      deadLettered: 0,
    });
    expect(await shelf()).toBe(before);
    expect(await outboxRows(W.tenantId, reg.id)).toEqual([
      expect.objectContaining({
        attempts: 2,
        last_error_code: null,
        reversed_lines: 1,
        done: true,
      }),
    ]);
    expect((await movements(reg.id)).map((m) => [m.reason, m.delta])).toEqual([
      ["issue_reversed", 1],
      ["issued", -1],
    ]);
  });

  it("a replayed outbox row never reverses twice", async () => {
    const before = await shelf();
    const { reg, decisionKey } = await declinedWithKit();
    const [row] = await outboxRows(W.tenantId, reg.id);
    // A crash after commerce took the reversal but before the row was settled: commerce already
    // has it under the row's key, and the row is still open.
    expect(
      await liveKitReversalPorts.reverse(W.tenantId, W.frontDesk.userID, {
        key: row?.key ?? "",
        registrationId: reg.id,
      }),
    ).toBe(1);
    expect(await shelf()).toBe(before);
    expect(await relayTenantKitReversals(W.tenantId)).toEqual({
      done: 1,
      retrying: 0,
      deadLettered: 0,
    });
    expect(await shelf()).toBe(before);

    // Run the finished row again (a redelivery): still one reversal per issued line.
    await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
      em.execute(
        `UPDATE registration_kit_outbox SET done_at = NULL, next_attempt_at = now() WHERE id = ?::uuid`,
        [row?.id ?? ""],
      ),
    );
    expect((await relayTenantKitReversals(W.tenantId)).done).toBe(1);
    expect(await shelf()).toBe(before);
    expect((await movements(reg.id)).map((m) => m.reason)).toEqual(["issue_reversed", "issued"]);

    // Staging the same decision again (a retried request) adds no second row.
    await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
      stageKitReversal(em, W.frontDesk, reg.id, decisionKey, "decision"),
    );
    expect(await outboxRows(W.tenantId, reg.id)).toHaveLength(1);
  });

  it("dead-letters after the tenth failure and raises the alert once, with ids only", async () => {
    const before = await shelf();
    const { reg } = await declinedWithKit();
    const down = failingPorts();
    for (let n = 1; n < KIT_REVERSAL_MAX_ATTEMPTS; n++) {
      await makeDue(reg.id);
      expect(await relayTenantKitReversals(W.tenantId, down.ports)).toEqual({
        done: 0,
        retrying: 1,
        deadLettered: 0,
      });
    }
    expect(down.alerts).toEqual([]);
    await makeDue(reg.id);
    expect(await relayTenantKitReversals(W.tenantId, down.ports)).toEqual({
      done: 0,
      retrying: 0,
      deadLettered: 1,
    });
    const [row] = await outboxRows(W.tenantId, reg.id);
    expect(row).toMatchObject({
      attempts: KIT_REVERSAL_MAX_ATTEMPTS,
      last_error_code: "unavailable",
      dead: true,
      done: false,
    });
    expect(down.alerts).toEqual([
      {
        tenantId: W.tenantId,
        registrationId: reg.id,
        outboxId: row?.id,
        attempts: KIT_REVERSAL_MAX_ATTEMPTS,
        lastErrorCode: "unavailable",
      },
    ]);
    // A dead letter is never picked up again, and alerts only once; the kit is still out.
    await makeDue(reg.id);
    expect(await relayTenantKitReversals(W.tenantId, down.ports)).toEqual({
      done: 0,
      retrying: 0,
      deadLettered: 0,
    });
    expect(down.alerts).toHaveLength(1);
    expect(down.calls).toHaveLength(KIT_REVERSAL_MAX_ATTEMPTS);
    expect(await shelf()).toBe(before - 1);
  });

  it("a refusal no retry can change dead-letters on the first attempt", async () => {
    const { reg } = await declinedWithKit();
    const refused = failingPorts("invalid_argument");
    expect(await relayTenantKitReversals(W.tenantId, refused.ports)).toEqual({
      done: 0,
      retrying: 0,
      deadLettered: 1,
    });
    expect(refused.alerts).toEqual([
      expect.objectContaining({
        registrationId: reg.id,
        attempts: 1,
        lastErrorCode: "invalid_argument",
      }),
    ]);
  });

  it("keeps outbox rows inside their academy", async () => {
    const { reg } = await declinedWithKit();
    const [row] = await outboxRows(W.tenantId, reg.id);
    expect(row).toBeDefined();
    // Another academy reads none of them.
    expect(await outboxRows(other.tenantId, reg.id)).toEqual([]);
    // Another academy's relay never sees or runs them, even when named by id.
    const spy = failingPorts();
    expect(await relayTenantKitReversals(other.tenantId, spy.ports)).toEqual({
      done: 0,
      retrying: 0,
      deadLettered: 0,
    });
    expect(await relayKitReversal(other.tenantId, row?.id ?? "", spy.ports)).toBe("skipped");
    expect(spy.calls).toEqual([]);
    expect(await outboxRows(W.tenantId, reg.id)).toEqual([
      expect.objectContaining({ attempts: 0, done: false, dead: false }),
    ]);
    // RLS fail-closed: a query outside withTenant sees no row, and cannot stage one.
    const orm = await getOrm();
    const unwrapped = await orm.em
      .fork()
      .getConnection()
      .execute(`SELECT count(*)::int AS n FROM registration_kit_outbox`);
    expect(unwrapped[0]?.n).toBe(0);
    await expect(
      stageKitReversal(orm.em.fork(), W.frontDesk, reg.id, idem(), "hand_out_raced"),
    ).rejects.toThrow();
    // Its own academy's relay still puts the kit back.
    expect((await relayTenantKitReversals(W.tenantId)).done).toBe(1);
  });
});
