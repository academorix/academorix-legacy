import { withGlobal, withTenant } from "@academorix/db";
import { ERROR_CODE_FIELD } from "@academorix/domain";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { commerce, config } from "~encore/clients";

import { authAs, idem } from "../../../../../../platform/service-kit/testing";
import { fakeStripe } from "../../../__tests__/fake-stripe";
import { getOrm } from "../../../database/orm";
import { makeWorld, type World } from "../../../__tests__/test-world";

/*
 * Our StripeTerminalServer (ACA-2792 wave h5, HIGH): the card terminal's status, its Stripe location, the connection
 * token and the card-present payment. Tenant isolation (the tenant and the Stripe account come from the session, a
 * client-supplied tenant is ignored), the refusals while the Ops switch is off or Stripe does not offer Terminal in the
 * account's country (the UAE and Qatar today), and no card field in or out. Needs the Encore test environment
 * (Postgres); the provider is the recording fake, never Stripe.
 */

const stripe = fakeStripe();
afterAll(() => stripe.restore());

/** A Platform Operator with a second factor, who may set an academy's switch. */
const operator = { ...authAs({ tenantID: null, operator: true }), secondFactor: "totp" as const };

/** The academy's Ops switch for the card terminal (`peripherals.cardTerminal`), as a Platform Operator sets it. */
async function setSwitch(w: World, value: boolean | null) {
  await config.setFlagOverride(
    {
      idempotencyKey: idem(),
      layer: "tenant",
      tenantId: w.tenantId,
      key: "peripherals.cardTerminal",
      value,
      reason: "card terminal test",
    },
    { authData: operator },
  );
}

/** The academy's connected Stripe account (as the signed `account.updated` webhook would leave it). */
async function connect(w: World, accountRef: string, country: string, chargesEnabled: boolean) {
  await withTenant(await getOrm(), w.owner, (em) =>
    em.execute(
      `INSERT INTO connect_accounts (tenant_id, account_ref, country, charges_enabled,
         payouts_enabled, details_submitted, currently_due, created_at, updated_at)
       VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?, ?, ?, true, '{}', now(), now())
       ON CONFLICT (tenant_id) DO UPDATE
         SET account_ref = EXCLUDED.account_ref, country = EXCLUDED.country,
             charges_enabled = EXCLUDED.charges_enabled, payouts_enabled = EXCLUDED.payouts_enabled`,
      [accountRef, country, chargesEnabled, chargesEnabled],
    ),
  );
}

const desk = (w: World) => ({
  line1: "1 Marina Walk",
  line2: null,
  city: w === A ? "London" : "Manchester",
  state: null,
  postalCode: "E14 5AB",
  country: "GB",
});

/** The `fields` of an error's details (where `coded` puts the stable code). */
function fieldsOf(e: object): unknown[] {
  if (!("details" in e) || typeof e.details !== "object" || e.details === null) return [];
  const details = e.details;
  return "fields" in details && Array.isArray(details.fields) ? details.fields : [];
}

/** The stable code `coded(…)` attached to an error, or null. */
function stableCode(e: unknown): string | null {
  if (typeof e !== "object" || e === null) return null;
  for (const f of fieldsOf(e))
    if (
      typeof f === "object" &&
      f !== null &&
      "field" in f &&
      f.field === ERROR_CODE_FIELD &&
      "message" in f &&
      typeof f.message === "string"
    )
      return f.message;
  return null;
}

/** The transport code of an error (`permission_denied`, `not_found`, …). */
function kindOf(e: unknown): string {
  return typeof e === "object" && e !== null && "code" in e && typeof e.code === "string"
    ? e.code
    : "error";
}

/** The stable code of a refusal (else its transport code), or `ok`. */
async function outcome(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return "ok";
  } catch (e) {
    return stableCode(e) ?? kindOf(e);
  }
}

/** The transport code of a refusal, or `ok`. */
async function kind(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return "ok";
  } catch (e) {
    return kindOf(e);
  }
}

async function product(w: World) {
  return (
    await commerce.upsertProduct(
      {
        idempotencyKey: idem(),
        kind: "kit",
        name: "Training top",
        description: "",
        priceMinor: 9_000,
        // The branch bills in AED: an order refuses a product priced in another currency.
        currency: "AED",
        returnWindowDays: null,
        variants: [],
        sessions: null,
        active: true,
      },
      { authData: w.owner },
    )
  ).id;
}

async function order(w: World, productId: string) {
  return commerce.createOrderEndpoint(
    {
      idempotencyKey: idem(),
      payerUserId: w.family.userID,
      scopeId: w.dubai.id,
      lines: [{ productId, quantity: 1 }],
      submit: true,
    },
    { authData: w.owner },
  );
}

/** Card fields that must never cross our boundary: a card number, its expiry, brand, last digits, CVC or PIN. */
const CARD_FIELD =
  /pan|card_?number|cardholder|exp_?(month|year)|last_?4|cvc|cvv|pin\b|brand|track|emv|fingerprint/i;
const CARD_NUMBER = /\b\d{12,19}\b/;

let A: World;
let B: World;
let C: World;

beforeAll(async () => {
  A = await makeWorld("term-a");
  B = await makeWorld("term-b");
  C = await makeWorld("term-c");
});

describe("the card terminal refuses while the academy's Ops switch is off", () => {
  it("answers switch_off and calls no provider: status, location, connection token, payment", async () => {
    await connect(A, "acct_termA0001", "GB", true);
    const status = await commerce.terminalStatus({ authData: A.frontDesk });
    expect(status).toMatchObject({ ready: false, blocker: "switch_off", academySwitch: false });
    expect(
      await outcome(
        commerce.terminalConnectionToken({ idempotencyKey: idem() }, { authData: A.frontDesk }),
      ),
    ).toBe("commerce_card_terminal_switched_off");
    expect(
      await outcome(
        commerce.setTerminalLocation(
          { idempotencyKey: idem(), displayName: "Front desk", address: desk(A) },
          { authData: A.owner },
        ),
      ),
    ).toBe("commerce_card_terminal_switched_off");
    const o = await order(A, await product(A));
    expect(
      await outcome(
        commerce.startTerminalPayment(
          { idempotencyKey: idem(), id: o.id },
          { authData: A.frontDesk },
        ),
      ),
    ).toBe("commerce_card_terminal_switched_off");
    stripe.assertNotSent({ method: "createTerminalConnectionToken" });
    stripe.assertNotSent({ method: "createTerminalLocation" });
    stripe.assertNotSent({ method: "createPaymentIntent" });
  });
});

describe("the card terminal refuses where Stripe does not offer Terminal", () => {
  it("an academy whose Stripe account is in the UAE gets not_offered, switch on or not", async () => {
    await connect(C, "acct_termC0001", "AE", true);
    await setSwitch(C, true);
    const status = await commerce.terminalStatus({ authData: C.frontDesk });
    expect(status).toMatchObject({
      ready: false,
      blocker: "not_offered",
      academySwitch: true,
      offered: false,
      accountCountry: "AE",
    });
    expect(status.offeredCheckedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(
      await outcome(
        commerce.terminalConnectionToken({ idempotencyKey: idem() }, { authData: C.frontDesk }),
      ),
    ).toBe("commerce_card_terminal_not_offered_in_country");
    expect(
      await outcome(
        commerce.setTerminalLocation(
          {
            idempotencyKey: idem(),
            displayName: "Front desk",
            address: { ...desk(C), country: "AE", postalCode: null },
          },
          { authData: C.owner },
        ),
      ),
    ).toBe("commerce_card_terminal_not_offered_in_country");
  });

  it("Qatar is not offered either", async () => {
    await connect(C, "acct_termC0002", "QA", true);
    expect((await commerce.terminalStatus({ authData: C.frontDesk })).blocker).toBe("not_offered");
    await connect(C, "acct_termC0001", "AE", true);
  });
});

describe("the card terminal needs an account, an active account and a location", () => {
  it("answers each blocker in turn and refuses a token until all are clear", async () => {
    await setSwitch(B, true);
    expect((await commerce.terminalStatus({ authData: B.frontDesk })).blocker).toBe("no_account");
    expect(
      await outcome(
        commerce.terminalConnectionToken({ idempotencyKey: idem() }, { authData: B.frontDesk }),
      ),
    ).toBe("commerce_card_terminal_needs_stripe_account");
    await connect(B, "acct_termB0001", "GB", false);
    expect((await commerce.terminalStatus({ authData: B.frontDesk })).blocker).toBe(
      "account_inactive",
    );
    expect(
      await outcome(
        commerce.terminalConnectionToken({ idempotencyKey: idem() }, { authData: B.frontDesk }),
      ),
    ).toBe("commerce_card_terminal_needs_active_account");
    await connect(B, "acct_termB0001", "GB", true);
    expect((await commerce.terminalStatus({ authData: B.frontDesk })).blocker).toBe("no_location");
    expect(
      await outcome(
        commerce.terminalConnectionToken({ idempotencyKey: idem() }, { authData: B.frontDesk }),
      ),
    ).toBe("commerce_card_terminal_needs_location");
  });
});

describe("the reader location", () => {
  it("is created on the academy's own account, in its country, by finance.manage only", async () => {
    await setSwitch(A, true);
    expect(
      await kind(
        commerce.setTerminalLocation(
          { idempotencyKey: idem(), displayName: "Front desk", address: desk(A) },
          { authData: A.frontDesk },
        ),
      ),
    ).toBe("permission_denied");
    expect(
      await outcome(
        commerce.setTerminalLocation(
          {
            idempotencyKey: idem(),
            displayName: "Front desk",
            address: { ...desk(A), country: "FR" },
          },
          { authData: A.owner },
        ),
      ),
    ).toBe("commerce_card_terminal_location_country_mismatch");
    expect(
      await outcome(
        commerce.setTerminalLocation(
          { idempotencyKey: idem(), displayName: "  ", address: desk(A) },
          { authData: A.owner },
        ),
      ),
    ).toBe("commerce_card_terminal_location_invalid");
    expect(
      await outcome(
        commerce.setTerminalLocation(
          { idempotencyKey: idem(), displayName: "x".repeat(101), address: desk(A) },
          { authData: A.owner },
        ),
      ),
    ).toBe("commerce_card_terminal_location_invalid");

    const set = await commerce.setTerminalLocation(
      { idempotencyKey: idem(), displayName: "Front desk", address: desk(A) },
      { authData: A.owner },
    );
    expect(set).toMatchObject({
      ready: true,
      blocker: null,
      offered: true,
      accountCountry: "GB",
      location: { displayName: "Front desk", country: "GB" },
    });
    expect(set.location?.id).toMatch(/^tml_fake_/);
    const created = stripe.calls("createTerminalLocation").at(-1);
    expect(created).toMatchObject({
      accountRef: "acct_termA0001",
      displayName: "Front desk",
      metadata: { tenant_id: A.tenantId },
      address: { line1: "1 Marina Walk", city: "London", country: "GB", postalCode: "E14 5AB" },
    });
  });

  it("made on an earlier account is no location on the academy's new account", async () => {
    await connect(A, "acct_termA0002", "GB", true);
    expect((await commerce.terminalStatus({ authData: A.frontDesk })).blocker).toBe("no_location");
    await connect(A, "acct_termA0001", "GB", true);
    expect((await commerce.terminalStatus({ authData: A.frontDesk })).ready).toBe(true);
  });
});

describe("the connection token", () => {
  it("is minted on the academy's own account for its location, and only the secret and location cross", async () => {
    const status = await commerce.terminalStatus({ authData: A.frontDesk });
    const token = await commerce.terminalConnectionToken(
      { idempotencyKey: idem() },
      { authData: A.frontDesk },
    );
    expect(Object.keys(token).sort()).toEqual(["locationId", "secret"]);
    expect(token.secret).toMatch(/^pst_test_fake_/);
    expect(token.locationId).toBe(status.location?.id);
    expect(stripe.calls("createTerminalConnectionToken").at(-1)).toMatchObject({
      accountRef: "acct_termA0001",
      locationRef: status.location?.id,
    });
  });

  it("needs payments.record_desk", async () => {
    expect(
      await kind(
        commerce.terminalConnectionToken({ idempotencyKey: idem() }, { authData: A.family }),
      ),
    ).toBe("permission_denied");
    expect(
      await outcome(
        commerce.terminalConnectionToken({ idempotencyKey: "short" }, { authData: A.frontDesk }),
      ),
    ).toBe("commerce_idempotency_key_must_be_8_160_characters");
  });

  it("is never stored: no row in any table holds it", async () => {
    const token = await commerce.terminalConnectionToken(
      { idempotencyKey: idem() },
      { authData: A.frontDesk },
    );
    const hits = await withTenant(await getOrm(), A.owner, (em) =>
      em.execute<{ n: string }[]>(
        `SELECT COUNT(*)::text AS n FROM financial_idempotency WHERE response::text LIKE ?`,
        [`%${token.secret}%`],
      ),
    );
    expect(hits[0]?.n).toBe("0");
  });
});

describe("tenant isolation (security-tenancy-isolation-test)", () => {
  it("B never gets A's token or location, and a client-supplied tenant, account or location is ignored", async () => {
    await commerce.setTerminalLocation(
      { idempotencyKey: idem(), displayName: "Reception", address: desk(B) },
      { authData: B.owner },
    );
    const a = await commerce.terminalStatus({ authData: A.frontDesk });
    const b = await commerce.terminalStatus({ authData: B.frontDesk });
    expect(b.location?.id).toBeDefined();
    expect(b.location?.id).not.toBe(a.location?.id);
    expect(b.location?.displayName).toBe("Reception");

    // Extra fields a client might send are not part of the request and are never read.
    const forged = {
      idempotencyKey: idem(),
      tenantId: A.tenantId,
      accountRef: "acct_termA0001",
      locationId: a.location?.id ?? "",
    };
    const token = await commerce.terminalConnectionToken(forged, { authData: B.frontDesk });
    expect(token.locationId).toBe(b.location?.id);
    expect(token.locationId).not.toBe(a.location?.id);
    expect(stripe.calls("createTerminalConnectionToken").at(-1)).toMatchObject({
      accountRef: "acct_termB0001",
      locationRef: b.location?.id,
    });

    // An academy where Terminal is not offered never falls back to another academy's location.
    const fromC = await outcome(
      commerce.terminalConnectionToken(
        { ...forged, idempotencyKey: idem() },
        { authData: C.frontDesk },
      ),
    );
    expect(fromC).toBe("commerce_card_terminal_not_offered_in_country");

    // B cannot start a payment on A's order: not found, never a hint.
    const oA = await order(A, await product(A));
    expect(
      await kind(
        commerce.startTerminalPayment(
          { idempotencyKey: idem(), id: oA.id },
          { authData: B.frontDesk },
        ),
      ),
    ).toBe("not_found");
  });

  it("RLS fail-closed: terminal_locations without a tenant sees zero rows; each tenant sees its own", async () => {
    const orm = await getOrm();
    const bare = await withGlobal(orm, (em) =>
      em.execute<{ n: string }[]>(`SELECT COUNT(*)::text AS n FROM terminal_locations`),
    );
    expect(bare[0]?.n).toBe("0");
    const own = (w: World) =>
      withTenant(orm, w.owner, (em) =>
        em.execute<{ account_ref: string }[]>(`SELECT account_ref FROM terminal_locations`),
      );
    expect((await own(A)).map((r) => r.account_ref)).toEqual(["acct_termA0001"]);
    expect((await own(B)).map((r) => r.account_ref)).toEqual(["acct_termB0001"]);
    expect(await own(C)).toEqual([]);
  });
});

describe("the card-present payment", () => {
  it("is the order's amount due on the academy's account, keyed per press, with no card field in or out", async () => {
    const o = await order(A, await product(A));
    const due = (await commerce.deskSavedCards({ id: o.id }, { authData: A.frontDesk })).amountDue;
    const key = idem();
    const started = await commerce.startTerminalPayment(
      { idempotencyKey: key, id: o.id },
      { authData: A.frontDesk },
    );
    expect(Object.keys(started).sort()).toEqual(["amount", "clientSecret", "intentId", "status"]);
    expect(started.amount).toEqual(due);
    expect(started.intentId).toMatch(/^pit?_/);
    expect(started.clientSecret).toMatch(/_secret_fake$/);
    expect(started.status).toBe("requires_payment_method");
    const intent = stripe.calls("createPaymentIntent").at(-1);
    expect(intent).toMatchObject({
      amountMinor: due.amountMinor,
      currency: due.currency,
      paymentMethodRef: null,
      customerRef: null,
      cardPresent: true,
      offSession: false,
      onAccount: { accountRef: "acct_termA0001" },
      metadata: { tenant_id: A.tenantId, desk: "card_terminal" },
    });
    const sentText = JSON.stringify(intent);
    expect(sentText).not.toMatch(CARD_NUMBER);
    expect(Object.keys(intent?.metadata ?? {}).filter((k) => CARD_FIELD.test(k))).toEqual([]);
    expect(Object.keys(started).filter((k) => CARD_FIELD.test(k))).toEqual([]);

    // The same press again: the same payment, no second intent.
    const count = stripe.calls("createPaymentIntent").length;
    const again = await commerce.startTerminalPayment(
      { idempotencyKey: key, id: o.id },
      { authData: A.frontDesk },
    );
    expect(again.intentId).toBe(started.intentId);
    expect(stripe.calls("createPaymentIntent").length).toBe(count);
  });

  it("needs payments.record_desk", async () => {
    const o = await order(A, await product(A));
    expect(
      await kind(
        commerce.startTerminalPayment({ idempotencyKey: idem(), id: o.id }, { authData: A.family }),
      ),
    ).toBe("permission_denied");
  });

  it("refuses again once the switch is turned off, and in a country Stripe does not offer", async () => {
    const o = await order(A, await product(A));
    await setSwitch(A, false);
    expect(
      await outcome(
        commerce.startTerminalPayment(
          { idempotencyKey: idem(), id: o.id },
          { authData: A.frontDesk },
        ),
      ),
    ).toBe("commerce_card_terminal_switched_off");
    await setSwitch(A, true);
    await connect(A, "acct_termA0001", "AE", true);
    expect(
      await outcome(
        commerce.startTerminalPayment(
          { idempotencyKey: idem(), id: o.id },
          { authData: A.frontDesk },
        ),
      ),
    ).toBe("commerce_card_terminal_not_offered_in_country");
    await connect(A, "acct_termA0001", "GB", true);
  });
});

describe("no card field crosses our boundary (static)", () => {
  const src = readFileSync(join(__dirname, "../actions/terminal.ts"), "utf8");
  const wire = readFileSync(join(__dirname, "../functions/wire.function.ts"), "utf8");

  it("the terminal wire types carry ids, amounts and states only", () => {
    for (const name of [
      "TerminalStatusWire",
      "TerminalLocationWire",
      "TerminalConnectionTokenWire",
      "TerminalPaymentWire",
    ]) {
      const body =
        new RegExp(`export interface ${name} \\{([\\s\\S]*?)\\n\\}`).exec(wire)?.[1] ?? "";
      expect([name, body.length > 0]).toEqual([name, true]);
      const fields = [...body.matchAll(/^\s{2}(\w+)\??:/gm)].map((m) => m[1] ?? "");
      expect([name, fields.filter((f) => CARD_FIELD.test(f))]).toEqual([name, []]);
    }
  });

  it("the server never reads card details from the provider and never logs a token or secret", () => {
    expect(src).not.toMatch(/payment_method_details|card_present\[|exp_month|last4/);
    expect(src).not.toMatch(/console\.|log\.(info|warn|error|debug)/);
  });
});
