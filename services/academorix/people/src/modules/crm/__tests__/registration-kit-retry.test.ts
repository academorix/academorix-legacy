/**
 * Kit handed out at registration (ACA-1912 follow-up, CTO ruling 30 Nov): the retry of a
 * dead-lettered kit put-back (Encore suite, written for ci-box, not run on box 1).
 *
 * - Permission: an academy admin (`workflows.manage`) may retry; the front desk, a coach, the
 *   family and an operator outside an Impersonation Session may not; another academy's admin gets
 *   not_found (never a hint).
 * - The replay: the retry puts the dead letter back on the relay's queue with a fresh attempt
 *   budget; the relay then puts the kit back once; the same Idempotency-Key replays the first
 *   answer, and a new key re-queues nothing (the row is no longer a dead letter). A replay never
 *   puts kit back twice.
 * - Isolation: a retry touches only its own registration's rows in its own academy; the internal
 *   route the Support Service's operator uses finds the academy holding the rows and works there.
 */
import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { APIError } from "encore.dev/api";
import { beforeAll, describe, expect, it } from "vitest";
import { commerce, people } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { authAs, outcomeOf } from "../../../../../../platform/service-kit/testing";
import { getOrm } from "../../../database/orm";
import { buildTestWorld, draft, idem, letters, type TestWorld } from "../../../__tests__/testing";
import { relayTenantKitReversals, type KitReversalPorts } from "../actions/registration-kit-outbox";
import { syntheticName } from "../../../../../../platform/service-kit/synthetic-auth";

let W: TestWorld;
let other: TestWorld;

interface OutboxRow {
  attempts: number;
  done: boolean;
  dead: boolean;
  due_now: boolean;
}

const outboxRows = async (w: TestWorld, registrationId: string) =>
  withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
    em.execute<OutboxRow[]>(
      `SELECT attempts, done_at IS NOT NULL AS done, dead_lettered_at IS NOT NULL AS dead,
              next_attempt_at <= now() AS due_now
         FROM registration_kit_outbox WHERE registration_id = ?::uuid ORDER BY created_at`,
      [fromPublicId("registration", registrationId)],
    ),
  );

/** Ports that refuse every reversal for good: the first attempt dead-letters the row. */
const refusing: KitReversalPorts = {
  reverse: async () => {
    throw APIError.invalidArgument("refused");
  },
  alert: () => undefined,
};

async function shirtIn(w: TestWorld): Promise<string> {
  const id = (
    await commerce.upsertProduct(
      {
        idempotencyKey: idem(),
        kind: "kit",
        name: "Retry shirt",
        description: "",
        priceMinor: 3_000,
        currency: "AED",
        returnWindowDays: 30,
        variants: ["M"],
        sessions: null,
        active: true,
      },
      { authData: w.owner },
    )
  ).id;
  await commerce.moveShopStock(
    {
      idempotencyKey: idem(),
      productId: id,
      variant: "M",
      scopeId: w.branch.id,
      reason: "received",
      quantity: 20,
    },
    { authData: w.owner },
  );
  return id;
}

const shelf = async (w: TestWorld, shirt: string) =>
  (
    await commerce.adminShopStock({ scopeId: w.branch.id, productId: shirt }, { authData: w.owner })
  ).levels.find((l) => l.variant === "M")?.onHand ?? 0;

/** A request in `w` handed one shirt, declined, and its put-back dead-lettered. */
async function deadLettered(w: TestWorld, shirt: string) {
  const made = await people.createAthlete(draft(w.teams.u10.id), { authData: w.frontDesk });
  const userId = made.guardians[0]?.userId ?? "";
  await w.claim(userId);
  const family = w.guardianAuth(userId, "Mona Nasser");
  const reg = await people.submitRegistration(
    {
      idempotencyKey: idem(),
      child: {
        firstName: "Lina",
        lastName: `Retry${letters(4)}`,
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
      preferredTeamId: w.teams.u10.id,
      marketingConsent: false,
    },
    { authData: family },
  );
  await people.handOutRegistrationKit(
    {
      idempotencyKey: idem(),
      id: reg.id,
      scopeId: w.branch.id,
      items: [{ productId: shirt, variant: "M", quantity: 1 }],
    },
    { authData: w.frontDesk },
  );
  await people.decideRegistration(
    { idempotencyKey: idem(), id: reg.id, decision: "decline", reason: "No places" },
    { authData: w.frontDesk },
  );
  // Refused for good on the first attempt (other due rows of the academy may go the same way).
  await relayTenantKitReversals(w.tenantId, refusing);
  expect(await outboxRows(w, reg.id)).toEqual([expect.objectContaining({ dead: true })]);
  return { reg, family };
}

const retry = (id: string, authData: AuthData, key = idem()) =>
  people.retryRegistrationKitPutBack({ idempotencyKey: key, id }, { authData });

let shirtW = "";
let shirtOther = "";

beforeAll(async () => {
  W = await buildTestWorld("kitretry");
  other = await buildTestWorld("kitretry2");
  shirtW = await shirtIn(W);
  shirtOther = await shirtIn(other);
});

describe("retrying a dead-lettered kit put-back: who may", () => {
  it("refuses everyone but an academy admin, and an operator outside a session", async () => {
    const { reg, family } = await deadLettered(W, shirtW);
    for (const a of [W.frontDesk, W.coach, W.finance, family])
      expect({ who: syntheticName(a), outcome: await outcomeOf(retry(reg.id, a)) }).toEqual({
        who: syntheticName(a),
        outcome: "people_your_role_cannot_retry_kit_put_backs",
      });
    const operator: AuthData = {
      ...authAs({ tenantID: W.tenantId, name: "Sam Support" }),
      operator: true,
      secondFactor: "totp",
    };
    expect(await outcomeOf(retry(reg.id, operator))).toBe("operator_not_in_session");
    // Another academy's admin: the request does not exist there.
    expect(await outcomeOf(retry(reg.id, other.owner))).toBe("people_registration_not_found");
    expect(await outcomeOf(retry("rgn_not-a-real-id", W.owner))).toBe(
      "people_registration_not_found",
    );
    // Nobody refused changed the row.
    expect(await outboxRows(W, reg.id)).toEqual([expect.objectContaining({ dead: true })]);
  });
});

describe("retrying a dead-lettered kit put-back: the replay", () => {
  it("re-queues the dead letter once, the relay puts the kit back once, a replay changes nothing", async () => {
    const { reg } = await deadLettered(W, shirtW);
    const before = await shelf(W, shirtW);
    const key = idem();
    expect(await retry(reg.id, W.admin, key)).toEqual({
      registrationId: reg.id,
      requeued: 1,
      open: 1,
    });
    expect(await outboxRows(W, reg.id)).toEqual([
      expect.objectContaining({ attempts: 0, dead: false, done: false, due_now: true }),
    ]);
    // The same key replays the first answer; a new key finds nothing dead-lettered.
    expect(await retry(reg.id, W.admin, key)).toEqual({
      registrationId: reg.id,
      requeued: 1,
      open: 1,
    });
    expect(await retry(reg.id, W.owner)).toEqual({ registrationId: reg.id, requeued: 0, open: 1 });
    // The relay puts the kit back.
    expect((await relayTenantKitReversals(W.tenantId)).done).toBe(1);
    expect(await shelf(W, shirtW)).toBe(before + 1);
    // Retrying a finished put-back re-queues nothing and never puts kit back twice.
    expect(await retry(reg.id, W.owner)).toEqual({ registrationId: reg.id, requeued: 0, open: 0 });
    expect((await relayTenantKitReversals(W.tenantId)).done).toBe(0);
    expect(await shelf(W, shirtW)).toBe(before + 1);
  });
});

describe("retrying a dead-lettered kit put-back: isolation", () => {
  it("touches only its own registration in its own academy", async () => {
    const mine = await deadLettered(W, shirtW);
    const sibling = await deadLettered(W, shirtW);
    const theirs = await deadLettered(other, shirtOther);
    expect((await retry(mine.reg.id, W.owner)).requeued).toBe(1);
    expect(await outboxRows(W, sibling.reg.id)).toEqual([expect.objectContaining({ dead: true })]);
    expect(await outboxRows(other, theirs.reg.id)).toEqual([
      expect.objectContaining({ dead: true }),
    ]);
    // W's admin cannot reach the other academy's dead letter, even by its id.
    expect(await outcomeOf(retry(theirs.reg.id, W.owner))).toBe("people_registration_not_found");
    expect(await outboxRows(other, theirs.reg.id)).toEqual([
      expect.objectContaining({ dead: true }),
    ]);
  });

  it("the operator's internal route finds the academy holding the rows and re-queues there only", async () => {
    const theirs = await deadLettered(other, shirtOther);
    const mine = await deadLettered(W, shirtW);
    expect(await people.opsRetryRegistrationKitPutBack({ registrationId: theirs.reg.id })).toEqual({
      tenantId: other.tenantId,
      registrationId: theirs.reg.id,
      requeued: 1,
      open: 1,
    });
    expect(await outboxRows(other, theirs.reg.id)).toEqual([
      expect.objectContaining({ dead: false, due_now: true }),
    ]);
    expect(await outboxRows(W, mine.reg.id)).toEqual([expect.objectContaining({ dead: true })]);
    // Asked again: nothing dead-lettered is left.
    expect(
      (await people.opsRetryRegistrationKitPutBack({ registrationId: theirs.reg.id })).requeued,
    ).toBe(0);
    // A registration with no put-back anywhere, or a malformed id: not_found.
    expect(
      await outcomeOf(
        people.opsRetryRegistrationKitPutBack({ registrationId: newPublicId("registration") }),
      ),
    ).toBe("people_registration_not_found");
    expect(await outcomeOf(people.opsRetryRegistrationKitPutBack({ registrationId: "nope" }))).toBe(
      "people_registration_not_found",
    );
  });
});
