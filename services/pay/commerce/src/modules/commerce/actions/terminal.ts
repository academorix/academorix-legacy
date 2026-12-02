import {
  providerAmountProblem,
  STRIPE_TERMINAL_CHECKED_ON,
  stripeTerminalAvailability,
} from "@academorix/domain";
import { fromPublicId } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header } from "encore.dev/api";
import { config } from "~encore/clients";

import { coded, guard } from "../../../../../../platform/service-kit/errors";
import { chargeAccount, connectRow } from "./api-connect.action";
import {
  invoiceDueMinor,
  money,
  PAYABLE,
  syncInvoiceUnderLock,
} from "../../billing/functions/billing.function";
import { deskOrderOf, IN_FLIGHT, IN_FLIGHT_WINDOW_MS } from "./desk-card.action";
import { chargeIntent, createIntentRow, type ChargeParams } from "../services/intents.service";
import { tenantRoot, userActor, writeOp } from "../services/op.service";
import { methodBlocker } from "../functions/refund-cancel-rules.function";
import {
  deskOrdersCaller,
  holds,
  paymentsCaller,
  read,
  staff,
  type Caller,
} from "../services/shared.service";
import { paymentProviderFor, type TerminalLocationAddress } from "../services/stripe.service";
import { refundCancelPolicyAt } from "../../tax/services/tax-policy.service";
import type {
  TerminalBlockerWire,
  TerminalConnectionTokenWire,
  TerminalPaymentWire,
  TerminalStatusWire,
} from "../functions/wire.function";

/*
 * Our StripeTerminalServer (ACA-2792 wave h5): what the staff app's Stripe Terminal SDK asks the server for before a
 * card can be taken at the desk (a Bluetooth reader, Stripe Reader M2 / BBPOS WisePad 3, or Tap to Pay on the phone),
 * and the card-present payment itself.
 *
 *   GET  /commerce/admin/terminal                  the academy's card terminal: switch, availability, account, location
 *   PUT  /commerce/admin/terminal/location         set the reader location on the academy's Stripe account
 *   POST /commerce/terminal/connection-token       a connection token on the academy's account, for its location
 *   POST /commerce/admin/orders/:id/terminal-payment  a card-present PaymentIntent for the order's amount due
 *
 * Threat model (HIGH) and how each line holds:
 *   - Tenant and account come from the session only. The tenant is the caller's AuthData (`me()`), the Stripe account
 *     is that tenant's `connect_accounts` row and the location its `terminal_locations` row, both read under RLS.
 *     No request carries a tenant, an account or a location: a client-supplied one is not part of any request type
 *     and is never read (isolation tests).
 *   - Off twice, and off before anything is read: the academy's Ops switch `peripherals.cardTerminal` (off in every
 *     environment) is checked first; then Stripe must offer Terminal in the account's country
 *     (`stripeTerminalAvailability`): not in the UAE or Qatar today, so every call refuses there whatever the switch.
 *   - The app holds no key. Tokens are minted here with the platform key on the academy's account
 *     (`Stripe-Account`), limited to its location, handed to the SDK once and never stored, logged or audited; the
 *     response is never put in the idempotency store.
 *   - Card data stays inside Stripe Terminal: the card-present intent carries an amount and our ids; the SDK collects
 *     and confirms on the reader; we receive the intent id and status only, and the signed webhook settles the
 *     invoice as for any card payment. No request or response here has a card field (tested).
 *   - Money is integer minor units; the amount is the invoice's amount due, read under the invoice lock, never sent
 *     by the client; one card payment per invoice at a time; each press keyed (`Idempotency-Key`).
 *   - Permissions: `payments.record_desk` for the desk (token, payment, status), `finance.manage` for the location
 *     (status too). An operator in a support session is refused (`financial` tag).
 */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

/** The academy's Ops switch for the card terminal (a capability flag, off everywhere). */
const SWITCH = "peripherals.cardTerminal";

/** Same rule as `writeOp`: the key a press carries. */
const KEY = /^[A-Za-z0-9_.:-]{8,160}$/;

/** Input limits of a reader location (Stripe's address fields are free text; ours are bounded). */
const LIMITS = { name: 100, line: 200, city: 100, state: 100, postalCode: 20 } as const;

/** The refusal of each blocker: a stable code and a sentence staff can act on. */
const REFUSAL: Readonly<
  Record<
    TerminalBlockerWire,
    {
      code:
        | "commerce_card_terminal_switched_off"
        | "commerce_card_terminal_needs_stripe_account"
        | "commerce_card_terminal_not_offered_in_country"
        | "commerce_card_terminal_needs_active_account"
        | "commerce_card_terminal_needs_location";
      message: string;
    }
  >
> = {
  switch_off: {
    code: "commerce_card_terminal_switched_off",
    message: "The card terminal is switched off for this academy",
  },
  no_account: {
    code: "commerce_card_terminal_needs_stripe_account",
    message: "Connect the academy's Stripe account before using a card terminal",
  },
  not_offered: {
    code: "commerce_card_terminal_not_offered_in_country",
    message:
      "Stripe does not offer card terminals or Tap to Pay in the country of the academy's Stripe account yet",
  },
  account_inactive: {
    code: "commerce_card_terminal_needs_active_account",
    message: "Card terminal payments start once the academy's Stripe account is active",
  },
  no_location: {
    code: "commerce_card_terminal_needs_location",
    message: "Set the card terminal's location first (Settings, Payments, Card terminal)",
  },
};

interface LocationRow {
  account_ref: string;
  location_ref: string;
  display_name: string;
  country: string;
}

/** What decides whether the desk may take a card-present payment, read for the caller's own academy. */
interface TerminalFacts {
  academySwitch: boolean;
  accountRef: string | null;
  accountCountry: string | null;
  accountActive: boolean;
  /** The location row, whatever account it was made on. */
  location: LocationRow | null;
}

/** The academy's Ops switch, from the caller's own academy (the config service reads the session's tenant). */
async function switchOn(): Promise<boolean> {
  return (await config.capabilityFlag({ key: SWITCH })).on === true;
}

/** The academy's location row (RLS: the caller's tenant only). */
async function locationRow(em: EntityManager): Promise<LocationRow | null> {
  const rows = await em.execute<LocationRow[]>(
    `SELECT account_ref, location_ref, display_name, country
       FROM terminal_locations
      WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid`,
  );
  return rows[0] ?? null;
}

async function factsOf(em: EntityManager, academySwitch: boolean): Promise<TerminalFacts> {
  const account = await connectRow(em);
  return {
    academySwitch,
    accountRef: account?.account_ref ?? null,
    accountCountry: account?.country ?? null,
    accountActive: account?.charges_enabled === true,
    location: await locationRow(em),
  };
}

/** The first reason the desk cannot take a card now, or null. Pure. */
export function terminalBlocker(f: TerminalFacts): TerminalBlockerWire | null {
  if (!f.academySwitch) return "switch_off";
  const availability = stripeTerminalAvailability(f.accountCountry);
  if (!availability.available)
    return availability.reason === "no_account" ? "no_account" : "not_offered";
  if (!f.accountActive || f.accountRef === null) return "account_inactive";
  // A location made on an earlier account is no location on this one.
  if (f.location === null || f.location.account_ref !== f.accountRef) return "no_location";
  return null;
}

function refuse(blocker: TerminalBlockerWire): never {
  const r = REFUSAL[blocker];
  throw coded.failedPrecondition(r.code, r.message);
}

/** Refuses with the switch's refusal before any read when the academy's switch is off. */
async function requireSwitch(): Promise<void> {
  if (!(await switchOn())) refuse("switch_off");
}

function statusOf(f: TerminalFacts): TerminalStatusWire {
  const blocker = terminalBlocker(f);
  const location =
    f.location !== null && f.location.account_ref === f.accountRef
      ? {
          id: f.location.location_ref,
          displayName: f.location.display_name,
          country: f.location.country,
        }
      : null;
  return {
    ready: blocker === null,
    blocker,
    academySwitch: f.academySwitch,
    offered: stripeTerminalAvailability(f.accountCountry).available,
    offeredCheckedOn: STRIPE_TERMINAL_CHECKED_ON,
    accountCountry: f.accountCountry,
    accountActive: f.accountActive,
    location,
  };
}

function requireKey(key: string | undefined): string {
  if (!key)
    throw coded.invalidArgument("idempotency_key_required", "Idempotency-Key header is required");
  if (!KEY.test(key))
    throw coded.invalidArgument(
      "commerce_idempotency_key_must_be_8_160_characters",
      "Idempotency-Key must be 8–160 characters [A-Za-z0-9_.:-]",
    );
  return key;
}

/** The desk (`payments.record_desk`) or the payment settings (`finance.manage`) may read the status. */
function requireStatusReader(a: Caller): void {
  if (!holds(a, "finance.manage")) staff(a, "payments.record_desk");
}

/**
 * `GET /commerce/admin/terminal` — the academy's card terminal: its Ops switch, whether Stripe offers Terminal in the
 * academy's Stripe account country, the account's state and the reader location, and the first blocker. Read by the
 * desk before it offers "Tap to Pay" and by the payment settings.
 */
export const terminalStatus = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/commerce/admin/terminal" },
  async (): Promise<TerminalStatusWire> =>
    guard(async () => {
      const a = await deskOrdersCaller();
      requireStatusReader(a); // permission before any lookup
      const on = await switchOn();
      return read(a, async (em) => statusOf(await factsOf(em, on)));
    }),
);

interface TerminalLocationRequest extends Idem {
  displayName: string;
  address: {
    line1: string;
    line2?: string | null;
    city: string;
    state?: string | null;
    postalCode?: string | null;
    country: string;
  };
}

/** Trimmed text of at most `max` characters, or null when empty; refuses longer text. */
function optionalText(v: string | null | undefined, max: number, field: string): string | null {
  const t = (v ?? "").trim();
  if (t.length > max)
    throw coded.invalidArgument(
      "commerce_card_terminal_location_invalid",
      `${field} is at most ${max} characters`,
    );
  return t === "" ? null : t;
}

function requiredText(v: string | null | undefined, max: number, field: string): string {
  const t = optionalText(v, max, field);
  if (t === null)
    throw coded.invalidArgument("commerce_card_terminal_location_invalid", `${field} is required`);
  return t;
}

/** The checked location input: the desk's name and address, bounded, the country in the account's country. */
function locationInput(
  req: TerminalLocationRequest,
  accountCountry: string,
): { displayName: string; address: TerminalLocationAddress } {
  const country = req.address.country.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(country))
    throw coded.invalidArgument(
      "commerce_card_terminal_location_invalid",
      "Country is a two-letter country code",
    );
  if (country !== accountCountry)
    throw coded.invalidArgument(
      "commerce_card_terminal_location_country_mismatch",
      "The card terminal's location must be in the country of the academy's Stripe account",
    );
  return {
    displayName: requiredText(req.displayName, LIMITS.name, "Name"),
    address: {
      line1: requiredText(req.address.line1, LIMITS.line, "Address line 1"),
      line2: optionalText(req.address.line2, LIMITS.line, "Address line 2"),
      city: requiredText(req.address.city, LIMITS.city, "City"),
      state: optionalText(req.address.state, LIMITS.state, "State or emirate"),
      postalCode: optionalText(req.address.postalCode, LIMITS.postalCode, "Postal code"),
      country,
    },
  };
}

/**
 * `PUT /commerce/admin/terminal/location` — creates the reader location (the desk's name and address, which Stripe
 * needs before a reader or Tap to Pay can connect) on the academy's own Stripe account and keeps its id, replacing an
 * earlier one (`finance.manage`). Refused while the switch is off, Stripe does not offer Terminal in the account's
 * country, or the account does not take card payments yet. Audited with ids and the desk's name.
 */
export const setTerminalLocation = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/commerce/admin/terminal/location",
    tags: ["financial"],
  },
  async (req: TerminalLocationRequest): Promise<TerminalStatusWire> =>
    guard(async () => {
      const a = await paymentsCaller();
      staff(a, "finance.manage"); // permission before any lookup
      const key = requireKey(req.idempotencyKey);
      await requireSwitch();
      const facts = await read(a, (em) => factsOf(em, true));
      const blocker = terminalBlocker(facts);
      if (blocker !== null && blocker !== "no_location") refuse(blocker);
      if (facts.accountRef === null || facts.accountCountry === null) refuse("no_account");
      const input = locationInput(req, facts.accountCountry.toUpperCase());
      const accountRef = facts.accountRef;
      // On the academy's account, keyed per press: a retried press makes no second location.
      const created = await (
        await paymentProviderFor(a.tenantID)
      ).createTerminalLocation({
        accountRef,
        displayName: input.displayName,
        address: input.address,
        metadata: { tenant_id: a.tenantID },
        idempotencyKey: `${a.tenantID}:terminal-location:${key}`,
      });
      await writeOp(
        userActor(a),
        {
          op: "setTerminalLocation",
          key,
          request: { displayName: input.displayName, address: input.address },
        },
        async (tx) => {
          const before = await locationRow(tx.em);
          await tx.em.execute(
            `INSERT INTO terminal_locations
               (tenant_id, account_ref, location_ref, display_name, country, created_at, updated_at)
             VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?, ?, ?, ?, ?)
             ON CONFLICT (tenant_id) DO UPDATE
               SET account_ref = EXCLUDED.account_ref, location_ref = EXCLUDED.location_ref,
                   display_name = EXCLUDED.display_name, country = EXCLUDED.country,
                   updated_at = EXCLUDED.updated_at`,
            [accountRef, created.id, input.displayName, input.address.country, tx.now, tx.now],
          );
          await tx.audit({
            action: "connect.terminal_location_set",
            scopePath: await tenantRoot(tx),
            target: { type: "connect_account", id: accountRef, label: input.displayName },
            changes: [
              {
                field: "locationId",
                before: before?.location_ref ?? null,
                after: created.id,
                class: "public",
              },
              {
                field: "displayName",
                before: before?.display_name ?? null,
                after: input.displayName,
                class: "public",
              },
              {
                field: "country",
                before: before?.country ?? null,
                after: input.address.country,
                class: "public",
              },
            ],
            reason: "Card terminal location set",
          });
          return { locationId: created.id };
        },
      );
      const on = await switchOn();
      return read(a, async (em) => statusOf(await factsOf(em, on)));
    }),
);

/**
 * `POST /commerce/terminal/connection-token` — a connection token for the staff app's Stripe Terminal SDK, minted on
 * the academy's own Stripe account and limited to its reader location, with that location's id
 * (`payments.record_desk`). The SDK asks for one whenever it needs it; each press is keyed. Refused, before anything
 * is read, while the academy's switch is off; then while Stripe does not offer Terminal in the account's country, the
 * account does not take card payments, or no location is set. The token is never stored, logged or audited.
 */
export const terminalConnectionToken = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/commerce/terminal/connection-token",
    tags: ["financial"],
    sensitive: true,
  },
  async (req: Idem): Promise<TerminalConnectionTokenWire> =>
    guard(async () => {
      const a = await deskOrdersCaller();
      staff(a, "payments.record_desk"); // permission before any lookup
      const key = requireKey(req.idempotencyKey);
      await requireSwitch();
      const facts = await read(a, (em) => factsOf(em, true));
      const blocker = terminalBlocker(facts);
      if (blocker !== null) refuse(blocker);
      if (facts.accountRef === null || facts.location === null) refuse("no_location");
      const { secret } = await (
        await paymentProviderFor(a.tenantID)
      ).createTerminalConnectionToken({
        accountRef: facts.accountRef,
        locationRef: facts.location.location_ref,
        idempotencyKey: `${a.tenantID}:terminal-token:${key}`,
      });
      return { secret, locationId: facts.location.location_ref };
    }),
);

interface TerminalPaymentRequest extends Idem {
  id: string;
}

/**
 * `POST /commerce/admin/orders/:id/terminal-payment` — a card-present payment for the order's whole amount due, ON the
 * academy's account (direct charge, Academorix's fee), for the staff app's Stripe Terminal SDK to collect and confirm
 * on the reader (`payments.record_desk`). The amount is the invoice's amount due, read under its lock. Our intent row
 * commits first, then the provider is called; the signed `payment_intent.succeeded` webhook settles the invoice. The
 * answer is the intent's id, client secret, amount and status: never a card field.
 */
export const startTerminalPayment = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/commerce/admin/orders/:id/terminal-payment",
    tags: ["financial", "read-only-exempt"],
    sensitive: true,
  },
  async (req: TerminalPaymentRequest): Promise<TerminalPaymentWire> =>
    guard(async () => {
      const a = await deskOrdersCaller();
      staff(a, "payments.record_desk"); // permission before any lookup: no existence leak
      fromPublicId("order", req.id);
      await requireSwitch();
      const prepared = await writeOp(
        userActor(a),
        { op: "startTerminalPayment", key: req.idempotencyKey, request: { id: req.id } },
        async (tx) => {
          const { em } = tx;
          const blocker = terminalBlocker(await factsOf(em, true));
          if (blocker !== null) refuse(blocker);
          const { o, inv } = await deskOrderOf(em, a, req.id);
          // Money for one invoice arrives one at a time (a desk payment, the payer's own card).
          await syncInvoiceUnderLock(tx, inv);
          if (!PAYABLE.has(inv.status))
            throw coded.failedPrecondition(
              "commerce_this_invoice_is_not_payable",
              "This invoice is not payable",
            );
          const due = await invoiceDueMinor(em, inv);
          if (due <= 0)
            throw coded.failedPrecondition(
              "commerce_this_invoice_is_not_payable",
              "This invoice is not payable",
            );
          // KWD / BHD / OMR: a card takes only amounts ending in 0; refused, never rounded here.
          const amountProblem = providerAmountProblem(due, inv.currency);
          if (amountProblem)
            throw coded.invalidArgument("commerce_card_amount_not_accepted", amountProblem);
          const off = methodBlocker(await refundCancelPolicyAt(tx.actor, o.scopeId), "card");
          if (off) throw coded.failedPrecondition("commerce_api_admin_not_allowed_now", off);
          // A card payment for this invoice still going through (the payer's own, a card on file, an earlier
          // terminal press): never start a second one alongside it. A row stuck long ago doesn't block forever.
          const busy = await em.execute<{ n: string }[]>(
            `SELECT COUNT(*)::text AS n FROM payment_intents
              WHERE invoice_id = ? AND updated_at > ?
                AND status IN (${IN_FLIGHT.map(() => "?").join(", ")})`,
            [
              fromPublicId("invoice", inv.id),
              new Date(tx.now.getTime() - IN_FLIGHT_WINDOW_MS),
              ...IN_FLIGHT,
            ],
          );
          if (Number(busy[0]?.n ?? "0") > 0)
            throw coded.failedPrecondition(
              "commerce_card_payment_already_going_through",
              "A card payment for this invoice is already going through. Check the invoice in a minute before taking another.",
            );
          const onAccount = await chargeAccount(em, tx.tenantID, due, inv.currency);
          if (onAccount === null) refuse("account_inactive");
          // Our row first: it commits with this request BEFORE the provider is called.
          const row = createIntentRow(tx, {
            invoiceId: inv.id,
            payerUserId: inv.payerUserId,
            amountMinor: due,
            currency: inv.currency,
            paymentMethodId: null,
            onAccount,
          });
          await tx.audit({
            action: "invoice.terminal_payment_started",
            scopePath: o.scopePath,
            target: { type: "invoice", id: inv.id, label: inv.number },
            changes: [
              { field: "orderId", after: o.id, class: "public" },
              { field: "amountMinor", after: due, class: "public" },
              { field: "method", after: "card_present", class: "public" },
            ],
            reason: "Card terminal payment started at the desk",
          });
          const charge: ChargeParams = {
            rowId: row.id,
            invoiceId: inv.id,
            amountMinor: due,
            currency: inv.currency,
            paymentMethodRef: null,
            customerRef: null,
            onAccount,
            metadata: {
              tenant_id: tx.tenantID,
              invoice_id: inv.id,
              payment_intent_id: row.id,
              payer_user_id: inv.payerUserId,
              desk: "card_terminal",
              desk_staff_user_id: a.userID,
            },
            // One provider key per desk request: a retried press never starts a second payment.
            idempotencyKey: `${tx.tenantID}:terminal:${tx.key}`,
            offSession: false,
            cardPresent: true,
          };
          await em.flush();
          return { charge, amountMinor: due, currency: inv.currency };
        },
      );
      const out = await chargeIntent(a.tenantID, prepared.charge);
      if (out.failureCode !== null || out.clientSecret === null)
        throw coded.failedPrecondition(
          "commerce_card_terminal_payment_not_started",
          "The card payment could not be started. Try again, or take cash or show the pay link.",
        );
      return {
        intentId: out.rowId,
        clientSecret: out.clientSecret,
        amount: money(prepared.amountMinor, prepared.currency),
        status: out.status,
      };
    }),
);
