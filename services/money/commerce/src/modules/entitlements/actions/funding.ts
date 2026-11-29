import {
  type BookingPolicy,
  bookingPolicy,
  cancellationDeadline,
  cancellationOutcome,
  chooseFunding,
  creditCost,
  entitlementExceptionKeys,
  entitlementKeys,
  type FundingChoice,
  type FundingGrant,
  fundingInvoiceMoment,
  type FundingOption,
  fundingOptions,
  holdExpiresAt,
  type LockedPrice,
  normalizePromoCode,
  paygBookingAllowed,
  type PaygCollect,
  paygInvoiceMoment,
  priceFundedOffer,
  type Promotion,
  promotionBlocker,
  type RateSelector,
  resolveRate,
  type SessionFacts,
  siblingOrder,
  unitMoves,
  versionInEffect,
} from "@academorix/domain";
import { fromPublicId, newPublicId, toPublicId, tryFromPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import { error, warn } from "encore.dev/log";
import { people } from "~encore/clients";

import { tenantCaller } from "../../../../../../lib/authz";
import { guard, coded } from "../../../../../../lib/errors";
import { mayIssueNewInvoices } from "../../billing/services/billing-pause";
import { isPayingGuardian, mayPayFor } from "../../commerce/services/guardians";
import { familyPriceAt } from "../../commerce/functions/family-price";
import type { FamilyPriceWire } from "../../commerce/functions/wire";
import { holds } from "../../commerce/services/shared";
import { ensureWalkInPayer } from "../../commerce/actions/walk-in";
import {
  DERIVED,
  systemActor,
  tenantRoot,
  userActor,
  writeOp,
  type Tx,
} from "../../commerce/services/op";
import { getOrm } from "../../../database/orm";
import { DiscountRow, InvoiceRow } from "../../../database/entities/entities";
import { discountDomain, redemptionCount } from "../../commerce/functions/orders";
import { knownTenants } from "../../commerce/actions/outbox";
import { loadSettings } from "../../settings/functions/settings";
import { bookingPolicySettings, siblingOnPayg } from "../../settings/listeners/settings-read";
import { recogniseDraws } from "../functions/deferred";
import { noticeLowUnits, stageNotice } from "../functions/notices";
import { ensurePaygCharge, raisePaymentPending } from "../functions/held";
import {
  lockPaygInvoice,
  paygInvoiceDue,
  paygPaid,
  raisePaygInvoice,
  settlePaygOnCancel,
} from "../functions/payg";
import {
  asEligibility,
  athleteGrants,
  policyInEffect,
  postUnits,
  priceInEffect,
} from "../services/units";

/*
 * The funding engine (spec 058 E.10, §5.1 / §5.3). Scheduling calls these synchronously while the
 * parent waits on the booking sheet:
 *
 *   quote   → the source the deterministic order picks (allowance → earliest-expiring eligible
 *             lot → authorized PAYG), units / amount, remaining after, cancellation deadline
 *   reserve → in one writeOp keyed `fund:<booking>`: advisory lock on (tenant, athlete), the
 *             athlete's grant rows FOR UPDATE, chooseFunding again, a `held` booking_fundings
 *             row with the quoted terms locked, and the `reserve:<booking>` unit txn
 *   confirm → held → reserved (scheduling committed the seat)
 *   release → a cancel: before the locked deadline the units come back; after it the locked
 *             policy's late-cancel outcome applies (forfeit by default). Never a second charge.
 *
 * A hold nobody confirms is expired by the sweeper cron (every minute) and its units released.
 * Tenant comes from the caller's AuthData; scheduling has already checked the athlete and seat.
 *
 * PAYG (spec 058 E.22) funds a booking when the family authorised it and the policy allows it:
 * `payg.mode = online` raises the invoice with the funding and takes the payment BEFORE the
 * booking is confirmed (owner decision D4, 2026-11-14): `confirm` keeps the funding `held` until
 * the invoice is paid (the answer names the invoice to pay and when the hold ends), the payment
 * confirms it (`confirmPaidPaygBooking`, inside the payment's transaction, so a replayed webhook
 * confirms once), a failed payment or the hold's end releases it — units, invoice (voided, or
 * credited when something was paid) and scheduling's seat. The other modes need
 * `payg.unpaid = permit` and invoice at attendance (`payg.ts`). While the academy's billing is
 * paused no online PAYG invoice is raised: the quote offers no PAYG and a reserve refuses it; a
 * waitlist offer's hold never raises one (the family's acceptance does).
 * shortcut: an allowance always reserves (plan `reserveOnBooking = false` → consume on attendance
 * comes with E.14).
 */

const T = "NULLIF(current_setting('app.tenant_id', true), '')::uuid";

export interface FundingSessionInput {
  /** The session (evt_…). */
  sessionId: string;
  /** Session kind (the academy's own kinds). */
  kind: string;
  /** The team's scope path (the programme). */
  scopePath: string;
  /** Venue resource ids (res_…). */
  resourceIds?: string[];
  /** Coach staff ids (stf_…). */
  coachIds?: string[];
  /** Session start (ISO timestamp). */
  startsAt: string;
  /** Session end (ISO timestamp); the unresolved-reservation sweep waits 24 h after it (E.28). */
  endsAt?: string | null;
  /** Session date in the branch time zone (YYYY-MM-DD). */
  date: string;
}

export interface FundingQuoteRequest {
  athleteId: string;
  /**
   * Who pays a PAYG booking (usr_…): the booking guardian. Omitted for a desk booking — the
   * funding then belongs to the payer of the lot it draws on, and PAYG is refused.
   */
  payerUserId?: string | null;
  session: FundingSessionInput;
  /** For age-banded offers; null when unknown (age-banded offers then don't apply). */
  athleteDob?: string | null;
  /** The payer agreed to pay as they go for this booking. */
  paygAuthorized?: boolean;
  /** The parent's pick (egr_… or "payg"); honoured only with the academy's parent override. */
  prefer?: string | null;
  /** A promotion code for a pay-as-you-go booking (spec 058 E.35). */
  promoCode?: string | null;
  /**
   * What the calling app can do (billing day 1, B2). `pay_sheet`: it opens the payment sheet for a
   * booking's `paymentDue`. Without it, online-at-booking pay as you go is refused ("Update the
   * app"), never held and silently released.
   */
  clientCaps?: string[] | null;
  /**
   * Billing day 1 (item 7): the desk books pay as you go FOR a family — collected at the desk now
   * (`desk`: invoiced with the booking) or when the child arrives (`arrival`). Staff only; the
   * payer is the named guardian of the athlete (`payerUserId`), or the walk-in payer when a visitor
   * pays on the spot (`desk`, no payer named).
   */
  paygCollect?: PaygCollect | null;
}

export interface FundingDrawWire {
  grantId: string;
  units: number;
}

/** One source the parent may pick (spec 058 E.24); `prefer` is what the booking sends back. */
export interface FundingOptionWire {
  /** egr_… or "payg". */
  prefer: string;
  source: "allowance" | "credits" | "payg";
  grantSource: string | null;
  units: number;
  available: number;
  expiresOn: string | null;
  amountMinor: number | null;
  currency: string | null;
}

export interface FundingQuote {
  source: "allowance" | "credits" | "payg" | "none";
  reason: "no_eligible_source" | "payg_not_allowed" | null;
  draws: FundingDrawWire[];
  units: number;
  amountMinor: number | null;
  currency: string | null;
  paygRateId: string | null;
  /** Units still available after this booking (unfrozen, unexpired on the session date). */
  remainingAfter: number;
  cancelDeadline: string;
  override: boolean;
  /** PAYG: the rate's price before the sibling discount and the promotion (minor units). */
  listMinor: number | null;
  siblingMinor: number;
  promotionMinor: number;
  /** Why a typed promotion code doesn't apply to this booking; null when it does (or none). */
  promotionMessage: string | null;
  /** `funding.parentOverride` of the policy in effect: the parent may pick from `options`. */
  parentOverride: boolean;
  /** Every eligible source in the funding order; empty unless `parentOverride` (E.24). */
  options: FundingOptionWire[];
  /**
   * The family may choose pay as you go for this session: the policy allows it (online, or unpaid
   * bookings permitted), a rate prices it, a family books it (not the desk) and, for online
   * payment, the academy's billing is not paused. False: the app shows no "Pay for this session".
   */
  paygAvailable: boolean;
  /** When pay as you go is paid (the policy in effect). */
  paygMode: "online" | "on_arrival" | "invoice_after";
  /**
   * Item 9: a pay-as-you-go price as the family sees it — VAT included (and the VAT part) when the
   * session's business entity shows prices that way. Null when the source isn't pay as you go.
   */
  familyPrice: FamilyPriceWire | null;
}

/** The payment owed for an online pay-as-you-go booking. */
export interface FundingPaymentDueWire {
  /** inv_… — paid through the ordinary invoice payment flow (wallet and / or card). */
  invoiceId: string;
  /** The invoice total (VAT included), integer minor units. */
  amountMinor: number;
  currency: string;
  /** Hold expiry, or the invoice due date when `attended` is true (no seat release). */
  payBy: string;
  /** Staff kept an attended session; its hold ended but its invoice is still owed. */
  attended?: boolean;
}

export interface FundingWire {
  id: string;
  bookingId: string;
  status: "held" | "reserved" | "consumed" | "released" | "forfeited" | "expired";
  source: string;
  draws: FundingDrawWire[];
  units: number;
  amountMinor: number | null;
  currency: string | null;
  cancelDeadline: string;
  holdExpiresAt: string | null;
  override: boolean;
  /** D4: the funding is held until this invoice is paid; null when nothing waits for payment. */
  paymentDue: FundingPaymentDueWire | null;
  /**
   * Item 7: a desk pay-as-you-go booking collected at the desk — the invoice to take now (cash,
   * card terminal or a card link). The booking is confirmed; null otherwise.
   */
  invoiceToCollect: { invoiceId: string; amountMinor: number; currency: string } | null;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Checked request → session facts (ids decoded; a malformed id or date is invalid_argument). */
function facts(req: FundingQuoteRequest): SessionFacts {
  const s = req.session;
  fromPublicId("event", s.sessionId);
  if (req.payerUserId != null) fromPublicId("user", req.payerUserId);
  if (!DATE.test(s.date) || Number.isNaN(Date.parse(s.date)))
    throw coded.invalidArgument(
      "commerce_session_date_must_be_yyyy_mm_dd",
      "session.date must be YYYY-MM-DD",
    );
  if (Number.isNaN(Date.parse(s.startsAt)))
    throw coded.invalidArgument(
      "commerce_session_startsat_must_be_iso_timestamp",
      "session.startsAt must be an ISO timestamp",
    );
  if (!s.kind?.trim() || !s.scopePath?.trim())
    throw coded.invalidArgument(
      "commerce_session_kind_and_session_scopepath_are_required",
      "session.kind and session.scopePath are required",
    );
  if (req.athleteDob != null && !DATE.test(req.athleteDob))
    throw coded.invalidArgument(
      "commerce_athletedob_must_be_yyyy_mm_dd",
      "athleteDob must be YYYY-MM-DD",
    );
  for (const r of s.resourceIds ?? []) fromPublicId("resource", r);
  for (const c of s.coachIds ?? []) fromPublicId("staff", c);
  return {
    kind: s.kind,
    scopePath: s.scopePath,
    resourceIds: s.resourceIds ?? [],
    coachIds: s.coachIds ?? [],
    date: s.date,
    athleteDob: req.athleteDob ?? null,
  };
}

const pub = (kind: "resource" | "staff", uuid: string | null) =>
  uuid === null ? null : toPublicId(kind, uuid);

interface SelectorRow {
  kind: string | null;
  scope_path: string | null;
  resource_id: string | null;
  coach_id: string | null;
}
const selector = (r: SelectorRow): RateSelector => ({
  kind: r.kind,
  scopePath: r.scope_path,
  resourceId: pub("resource", r.resource_id),
  coachId: pub("staff", r.coach_id),
});

/** Units the session costs from a credit lot: the credit rules in effect on the session date. */
export async function sessionCreditCost(em: EntityManager, f: SessionFacts): Promise<number> {
  const rows = await em.execute<
    (SelectorRow & {
      id: string;
      rule_id: string;
      version: number;
      effective_from: string;
      effective_until: string | null;
      units: number;
    })[]
  >(
    `SELECT id::text AS id, rule_id::text AS rule_id, version, effective_from::text AS effective_from,
            effective_until::text AS effective_until, kind, scope_path::text AS scope_path,
            resource_id::text AS resource_id, coach_id::text AS coach_id, units
       FROM credit_rules
      WHERE tenant_id = ${T} AND archived_at IS NULL AND effective_from <= ?`,
    [f.date],
  );
  const byRule = new Map<string, typeof rows>();
  for (const r of rows) byRule.set(r.rule_id, [...(byRule.get(r.rule_id) ?? []), r]);
  const rules = [...byRule.values()]
    .map((vs) =>
      versionInEffect(
        vs.map((v) => ({
          ...v,
          effectiveFrom: v.effective_from,
          effectiveUntil: v.effective_until,
        })),
        f.date,
      ),
    )
    .filter((v): v is NonNullable<typeof v> => v !== null)
    .map((v) => ({ id: v.rule_id, selector: selector(v), units: v.units }));
  return creditCost(rules, f);
}

/** The most specific active PAYG rate with a price version in effect on the session date. */
export async function sessionPaygRate(
  em: EntityManager,
  f: SessionFacts,
): Promise<{ rateId: string; amountMinor: number; currency: string } | null> {
  const heads = await em.execute<(SelectorRow & { id: string })[]>(
    `SELECT id::text AS id, kind, scope_path::text AS scope_path, resource_id::text AS resource_id,
            coach_id::text AS coach_id
       FROM payg_rates WHERE tenant_id = ${T} AND active`,
  );
  const priced = [];
  for (const h of heads) {
    const v = await priceInEffect(em, "payg", h.id, f.date);
    if (v) priced.push({ id: h.id, selector: selector(h), v });
  }
  const best = resolveRate(priced, f);
  return best
    ? { rateId: best.id, amountMinor: best.v.priceMinor, currency: best.v.currency }
    : null;
}

interface Quoted {
  /** Pay as you go can fund this booking at all (`paygAvailable`). */
  paygOpen: boolean;
  /** Why online pay as you go is closed for THIS booking though the academy takes it, if so. */
  paygBlocked: PaygBlock | null;
  choice: FundingChoice;
  units: number;
  grants: FundingGrant[];
  facts: SessionFacts;
  /** PAYG only: the price to lock (sibling rule + promotion applied). */
  price: LockedPrice | null;
  promotionMessage: string | null;
  /** What the parent may pick instead (empty unless the policy allows the override). */
  options: FundingOption[];
}

/** The payer's live children in sibling order (enrolment date, then id), from people. */
async function childIndex(tenantId: string, payerUserId: string, athleteId: string) {
  try {
    const { links } = await people.guardianChildrenInternal({ tenantId, userId: payerUserId });
    const order = siblingOrder(
      links
        .filter((l) => l.active && l.enrolledOn)
        .map((l) => ({ athleteId: l.athleteId, enrolledOn: l.enrolledOn! })),
    );
    return order.get(athleteId) ?? 0;
  } catch (e) {
    // Unknown order = first child (full price): never a discount the family didn't earn.
    warn("sibling order unavailable", { error: e instanceof Error ? e.message : "unknown" });
    return 0;
  }
}

/**
 * Spec 058 E.35: a PAYG session's price for this child — the academy's sibling rule (when
 * `pricing.sibling.payg` covers pay as you go), then a promotion code that targets PAYG and this
 * session. Locked on the funding at reserve.
 */
async function paygPrice(
  em: EntityManager,
  tenantId: string,
  req: FundingQuoteRequest,
  f: SessionFacts,
  rate: { amountMinor: number; currency: string },
): Promise<{ price: LockedPrice; message: string | null }> {
  const payer = req.payerUserId ?? null;
  const sibling =
    payer && (await siblingOnPayg(tenantId))
      ? { rule: (await loadSettings(em)).sibling, appliesTo: ["payg" as const] }
      : null;
  const childIdx = sibling && payer ? await childIndex(tenantId, payer, req.athleteId) : 0;
  let promotion: Promotion | null = null;
  let message: string | null = null;
  let payerRedemptions = 0;
  const code = req.promoCode?.trim() ? normalizePromoCode(req.promoCode) : null;
  if (code) {
    const d = await em.findOne(DiscountRow, { code });
    if (!d) message = "Unknown code";
    else {
      payerRedemptions = payer ? await redemptionCount(em, d.id, payer) : 0;
      const { appliesTo, ...base } = discountDomain(d, await redemptionCount(em, d.id));
      promotion = {
        ...base,
        targets: appliesTo.includes("payg") ? ["payg"] : [],
        eligibility: asEligibility(d.sessionEligibility),
        stacksWithSibling: d.stacksWithSibling,
      };
      message = promotionBlocker(promotion, {
        offer: "payg",
        today: new Date().toISOString().slice(0, 10),
        subtotalMinor: rate.amountMinor,
        currency: rate.currency,
        payerRedemptions,
        session: f,
      });
    }
  }
  const price = priceFundedOffer({
    offer: "payg",
    listMinor: rate.amountMinor,
    currency: rate.currency,
    childIndex: childIdx,
    sibling,
    promotion: message ? null : promotion,
    promotionCtx: {
      today: new Date().toISOString().slice(0, 10),
      payerRedemptions,
      session: f,
    },
  });
  // A usable code that loses to a larger sibling discount (non-stacking) is still "applied: no".
  if (code && !message && !price.promotionId)
    message = "The sibling discount is larger, so the code isn't used";
  return { price, message };
}

/** The client capability the app declares when it opens the payment sheet (B2). */
export const PAY_SHEET = "pay_sheet";

type PaygBlock = "update_app" | "too_soon";

/**
 * Pay as you go for this booking: `closed` when the policy doesn't allow it, the desk books (the
 * family must agree; the desk can't yet) or, online, the academy's billing is paused. Online it is
 * also blocked when the app can't open the payment sheet (`update_app`, B2) or the session starts
 * before a payment could finish (`too_soon`, S2). A waitlist offer's hold skips those two: the
 * family's acceptance is the booking that must be paid.
 */
function paygGate(
  policy: BookingPolicy,
  req: FundingQuoteRequest,
  billing: boolean,
  offer: boolean,
): "open" | "closed" | PaygBlock {
  // Item 7: the desk collects it itself (no payment sheet, no payment window). A desk invoice now
  // is a new charge (refused while billing is paused); on arrival it is billed by the register.
  if (req.paygCollect)
    return paygBookingAllowed(policy) && (billing || req.paygCollect === "arrival")
      ? "open"
      : "closed";
  if (!paygBookingAllowed(policy) || req.payerUserId == null) return "closed";
  if (policy.paygMode !== "online") return "open";
  if (!billing) return "closed";
  if (offer) return "open";
  if (!(req.clientCaps ?? []).includes(PAY_SHEET)) return "update_app";
  return paymentWindowOpen(req.session.startsAt, policy) ? "open" : "too_soon";
}

/** S2: an online payment needs a whole hold before the session starts. */
const paymentWindowOpen = (startsAt: string | Date, policy: BookingPolicy, now = Date.now()) =>
  new Date(startsAt).getTime() - now >= policy.holdMinutes * 60_000;

/** S2: an online payment's hold ends at the policy's hold minutes, never after the session start. */
const paymentHoldEnd = (nowIso: string, startsAt: string | Date | null, policy: BookingPolicy) => {
  const hold = holdExpiresAt(nowIso, policy);
  if (!startsAt) return hold;
  const start = new Date(startsAt).toISOString();
  return start < hold ? start : hold;
};

const PAYG_BLOCK_ERROR: Record<PaygBlock, () => Error> = {
  update_app: () =>
    coded.failedPrecondition(
      "commerce_update_app_to_pay",
      "Update the app to pay for this session",
    ),
  too_soon: () =>
    coded.failedPrecondition(
      "commerce_payg_too_close_to_start",
      "This session starts too soon to pay in the app: pay at the desk or pick another session",
    ),
};

async function quoteWith(
  em: EntityManager,
  tenantId: string,
  req: FundingQuoteRequest,
  policy: BookingPolicy,
  lock: boolean,
  billing: boolean,
  offer = false,
): Promise<Quoted> {
  const f = facts(req);
  const athleteUuid = fromPublicId("athlete", req.athleteId);
  const grants = await athleteGrants(em, athleteUuid, lock);
  const creditUnits = await sessionCreditCost(em, f);
  let gate = paygGate(policy, req, billing, offer);
  // Review minor: nothing to pay (a free rate, or a code that takes it to zero) needs no payment
  // sheet and no payment window.
  if (gate === "update_app" || gate === "too_soon") {
    const rate = await sessionPaygRate(em, f);
    if (
      rate &&
      (rate.amountMinor === 0 ||
        (await paygPrice(em, tenantId, req, f, rate)).price.amountMinor === 0)
    )
      gate = "open";
  }
  const paygOpen = gate === "open";
  // A closed PAYG is no source at all: the quote then says `no_eligible_source`, never
  // `payg_not_allowed`, so the app shows no switch that could never enable the booking.
  const payg = paygOpen ? await sessionPaygRate(em, f) : null;
  const prefer =
    req.prefer && req.prefer !== "payg"
      ? (tryFromPublicId("entitlementGrant", req.prefer) ?? "")
      : (req.prefer ?? null);
  const fundingReq = {
    session: f,
    grants,
    creditUnits,
    payg,
    paygAllowed: req.paygAuthorized === true && paygOpen,
    parentOverride: policy.parentOverride,
    prefer,
  };
  const choice = chooseFunding(fundingReq);
  const units =
    choice.source === "allowance" || choice.source === "credits"
      ? choice.draws.reduce((s, d) => s + d.units, 0)
      : 0;
  const priced = choice.source === "payg" ? await paygPrice(em, tenantId, req, f, choice) : null;
  const blocked =
    gate === "update_app" || gate === "too_soon"
      ? (await sessionPaygRate(em, f)) !== null
        ? gate
        : null
      : null;
  return {
    paygOpen: paygOpen && payg !== null,
    paygBlocked: blocked,
    choice,
    units,
    grants,
    facts: f,
    price: priced?.price ?? null,
    promotionMessage: priced?.message ?? null,
    options: fundingOptions(fundingReq),
  };
}

function quoteWire(q: Quoted, startsAt: string, policy: BookingPolicy): FundingQuote {
  const c = q.choice;
  const live = q.grants.filter(
    (g) => !g.frozen && (g.expiresOn === null || q.facts.date <= g.expiresOn),
  );
  const draws = c.source === "allowance" || c.source === "credits" ? c.draws : [];
  return {
    source: c.source,
    reason: c.source === "none" ? c.reason : null,
    draws: draws.map((d) => ({
      grantId: toPublicId("entitlementGrant", d.grantId),
      units: d.units,
    })),
    units: q.units,
    amountMinor: c.source === "payg" ? (q.price?.amountMinor ?? c.amountMinor) : null,
    currency: c.source === "payg" ? c.currency : null,
    paygRateId: c.source === "payg" ? toPublicId("paygRate", c.rateId) : null,
    remainingAfter: live.reduce((s, g) => s + g.available, 0) - q.units,
    cancelDeadline: cancellationDeadline(new Date(startsAt).toISOString(), policy),
    override: c.source === "none" ? false : c.override,
    listMinor: q.price?.listMinor ?? null,
    siblingMinor: q.price?.siblingMinor ?? 0,
    promotionMinor: q.price?.promotionMinor ?? 0,
    promotionMessage: q.promotionMessage,
    parentOverride: policy.parentOverride,
    options: q.options.map((o) => ({
      ...o,
      prefer: o.prefer === "payg" ? "payg" : toPublicId("entitlementGrant", o.prefer),
    })),
    paygAvailable: q.paygOpen,
    paygMode: policy.paygMode,
    familyPrice: null,
  };
}

/**
 * The policy a quote shows: the published version in effect today for the session's programme
 * (its own version, else the academy-wide one), else the settings.
 */
async function currentPolicy(
  em: EntityManager,
  tenantId: string,
  scopePath: string,
): Promise<BookingPolicy> {
  const today = new Date().toISOString().slice(0, 10);
  return (
    (await policyInEffect(em, today, scopePath))?.policy ?? (await bookingPolicySettings(tenantId))
  );
}

/**
 * The version a booking locks: the session programme's own version in effect, else the
 * academy-wide one. With none published yet, the academy's settings are snapshotted as a new
 * academy-wide version (same lock and numbering as policies.ts), so every booking references an
 * immutable policy.
 */
async function lockedPolicy(
  tx: Tx,
  scopePath: string,
): Promise<{ id: string; policy: BookingPolicy }> {
  const found = await policyInEffect(tx.em, tx.today, scopePath);
  if (found) return found;
  const policy = await bookingPolicySettings(tx.tenantID);
  const root = await tenantRoot(tx);
  await tx.em.execute(`SELECT pg_advisory_xact_lock(hashtextextended(?, 0))`, [
    `${tx.tenantID}|policy_versions`,
  ]);
  const again = await policyInEffect(tx.em, tx.today, scopePath);
  if (again) return again;
  const id = fromPublicId("policyVersion", newPublicId("policyVersion"));
  await tx.em.execute(
    `INSERT INTO policy_versions (id, tenant_id, scope_path, version, effective_from, terms, created_at)
     VALUES (?, ${T}, ?::ltree,
       (SELECT COALESCE(MAX(version), 0) + 1 FROM policy_versions
         WHERE tenant_id = ${T} AND scope_path = ?::ltree),
       ?, ?::jsonb, ?)`,
    [id, root, root, tx.today, JSON.stringify(policy), tx.now.toISOString()],
  );
  return { id, policy };
}

interface FundingRow {
  id: string;
  booking_id: string;
  athlete_id: string;
  status: FundingWire["status"];
  source: string;
  draws: { grantId: string; units: number }[];
  units: number;
  amount_minor: string | number | null;
  currency: string | null;
  cancel_deadline: string | Date;
  hold_expires_at: string | Date | null;
  parent_override: boolean;
  payer_user_id: string;
  session_scope_path: string | null;
  session_starts_at: string | Date | null;
  pending_mark: string | null;
  payg_collect: PaygCollect | null;
  policy_terms: Record<string, unknown>;
}

const FUNDING_SELECT = `SELECT f.id::text AS id, f.booking_id::text AS booking_id,
       f.athlete_id::text AS athlete_id, f.status, f.source, f.draws, f.units, f.amount_minor,
       f.currency, f.cancel_deadline, f.hold_expires_at, f.parent_override,
       f.payer_user_id::text AS payer_user_id, f.session_scope_path::text AS session_scope_path,
       f.session_starts_at, f.pending_mark, f.payg_collect, p.terms AS policy_terms
  FROM booking_fundings f
  JOIN policy_versions p ON p.tenant_id = f.tenant_id AND p.id = f.policy_version_id
 WHERE f.tenant_id = ${T}`;

async function fundingOf(em: EntityManager, bookingUuid: string, lock = false) {
  const rows = await em.execute<FundingRow[]>(
    `${FUNDING_SELECT} AND f.booking_id = ?${lock ? " FOR UPDATE OF f" : ""}`,
    [bookingUuid],
  );
  return rows[0] ?? null;
}

const iso = (v: string | Date | null) => (v === null ? null : new Date(v).toISOString());

const fundingWire = (
  r: FundingRow,
  paymentDue: FundingPaymentDueWire | null = null,
  invoiceToCollect: FundingWire["invoiceToCollect"] = null,
): FundingWire => ({
  id: toPublicId("bookingFunding", r.id),
  bookingId: toPublicId("sessionBooking", r.booking_id),
  status: r.status,
  source: r.source,
  draws: r.draws.map((d) => ({
    grantId: toPublicId("entitlementGrant", d.grantId),
    units: d.units,
  })),
  units: r.units,
  amountMinor: r.amount_minor === null ? null : Number(r.amount_minor),
  currency: r.currency,
  cancelDeadline: iso(r.cancel_deadline)!,
  holdExpiresAt: iso(r.hold_expires_at),
  override: r.parent_override,
  paymentDue,
  invoiceToCollect,
});

/**
 * D4: an online pay-as-you-go funding confirms only once its invoice is paid — when there IS
 * something to pay (B3: a fully discounted session, amount 0, confirms at once).
 */
const waitsForPayment = (
  r: Pick<FundingRow, "source" | "policy_terms" | "amount_minor" | "payg_collect">,
) =>
  r.source === "payg" &&
  r.payg_collect === null &&
  Number(r.amount_minor ?? 0) > 0 &&
  paygInvoiceMoment(bookingPolicy(r.policy_terms)) === "booking";

/** Item 7: the invoice a desk booking collected at the desk is to be paid with (null otherwise). */
async function toCollectOf(
  tx: Pick<Tx, "em">,
  r: FundingRow,
): Promise<FundingWire["invoiceToCollect"]> {
  if (r.source !== "payg" || r.payg_collect !== "desk") return null;
  return paygInvoiceDue(tx, r.booking_id);
}

/** The invoice a held online-PAYG funding waits for, as the booking sheet shows it. */
async function paymentDueOf(
  tx: Pick<Tx, "em">,
  r: FundingRow,
): Promise<FundingPaymentDueWire | null> {
  if (r.status !== "held" || !waitsForPayment(r)) return null;
  const due = await paygInvoiceDue(tx, r.booking_id);
  if (!due) return null;
  return { ...due, payBy: iso(r.hold_expires_at) ?? new Date().toISOString() };
}

const moveDraws = (
  r: Pick<FundingRow, "draws">,
  move: (g: string, n: number) => ReturnType<typeof unitMoves.reserve>,
) => r.draws.flatMap((d) => move(d.grantId, d.units));

async function setStatus(
  tx: Tx,
  r: FundingRow,
  status: FundingWire["status"],
): Promise<FundingRow> {
  await tx.em.execute(
    `UPDATE booking_fundings SET status = ?, hold_expires_at = NULL, updated_at = ?
      WHERE tenant_id = ${T} AND id = ?`,
    [status, tx.now.toISOString(), r.id],
  );
  return { ...r, status, hold_expires_at: null };
}

/** The session a funding is for (public id) and its start, read with the funding's other facts. */
async function sessionOf(
  tx: Tx,
  fundingUuid: string,
): Promise<{ sessionId: string; sessionStartsAt: string | null }> {
  const rows = await tx.em.execute<{ s: string; starts: string | Date | null }[]>(
    `SELECT session_id::text AS s, session_starts_at AS starts FROM booking_fundings
      WHERE tenant_id = ${T} AND id = ?`,
    [fundingUuid],
  );
  const starts = rows[0]!.starts;
  return {
    sessionId: toPublicId("event", rows[0]!.s),
    sessionStartsAt: starts === null ? null : new Date(starts).toISOString(),
  };
}

/**
 * E.29: tell the payer what happened to a confirmed booking — confirmed (source + deadline), or
 * cancelled with its units released or forfeited. Keyed per booking, so the direct cancel and the
 * `session-booking-changed` path (which posts the same unit keys) notify once between them. This
 * is the family's ONLY notice for a funded booking: scheduling's seat notice is skipped for it.
 */
export async function noticeBooking(
  tx: Tx,
  r: Pick<
    FundingRow,
    "id" | "booking_id" | "athlete_id" | "payer_user_id" | "source" | "units" | "draws"
  > & {
    amount_minor: string | number | null;
    currency: string | null;
    cancel_deadline: string | Date;
  },
  what: "confirmed" | "released" | "forfeited",
): Promise<void> {
  const base = {
    bookingId: toPublicId("sessionBooking", r.booking_id),
    ...(await sessionOf(tx, r.id)),
    units: r.units,
  };
  if (what === "confirmed")
    await stageNotice(tx, r.payer_user_id, r.athlete_id, {
      kind: "booking_confirmed",
      dedupeKey: `booking_confirmed:${r.booking_id}`,
      ...base,
      source: r.source === "payg" ? "payg" : r.source === "allowance" ? "allowance" : "credits",
      amountMinor: r.amount_minor === null ? null : Number(r.amount_minor),
      currency: r.currency,
      cancelDeadline: new Date(r.cancel_deadline).toISOString(),
    });
  else
    await stageNotice(tx, r.payer_user_id, r.athlete_id, {
      kind: "booking_cancelled",
      dedupeKey: `booking_cancelled:${r.booking_id}`,
      ...base,
      outcome: what,
    });
}

/** Units back to available (`release:<booking>`, so a retry restores once). */
async function releaseUnits(tx: Tx, r: FundingRow) {
  if (!r.draws.length) return;
  await postUnits(tx, {
    kind: "release",
    key: entitlementKeys.release(r.booking_id),
    athleteUuid: r.athlete_id,
    bookingUuid: r.booking_id,
    entries: moveDraws(r, unitMoves.release),
  });
}

// ─── endpoints ───────────────────────────────────────────────────────────────────────────────

/** Internal: what would fund this booking, before the parent confirms (AC-10). Writes nothing. */
export const quoteFunding = api(
  { expose: false, auth: true, method: "POST", path: "/internal/commerce/funding/quote" },
  async (req: FundingQuoteRequest): Promise<FundingQuote> =>
    guard(async () => {
      const a = tenantCaller();
      // Review H1: a quote names the same payer a booking may name.
      await checkPayer(a, req);
      const billing = await mayIssueNewInvoices(a.tenantID);
      const quote = await withTenant(await getOrm(), a, async (em) => {
        const policy = await currentPolicy(em, a.tenantID, req.session.scopePath);
        return quoteWire(
          await quoteWith(em, a.tenantID, req, policy, false, billing),
          req.session.startsAt,
          policy,
        );
      });
      // Item 9: the price as the family sees it (outside the read: it asks tenancy).
      if (quote.source === "payg" && quote.amountMinor !== null && quote.currency)
        quote.familyPrice = await familyPriceAt(
          userActor(a),
          { path: req.session.scopePath },
          quote.amountMinor,
          quote.currency,
        ).catch(() => null);
      return quote;
    }),
);

export interface ReserveFundingRequest extends FundingQuoteRequest {
  /** Scheduling's booking (sbk_…); the reserve is idempotent on it. */
  bookingId: string;
  /**
   * Spec 058 E.39: a waitlist offer holds the funding until the offer expires (at most 48 h out)
   * instead of the policy's hold minutes.
   */
  holdUntil?: string | null;
}

const MAX_OFFER_HOLD_MS = 48 * 3_600_000;

/**
 * Internal: hold the funding for a booking. Two bookings spending the athlete's last unit
 * serialise on the athlete lock; the loser gets `failed_precondition` with the reason (AC-06).
 */
export const reserveFunding = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/commerce/funding/reserve",
    tags: ["writes-as-caller"],
  },
  async (req: ReserveFundingRequest): Promise<FundingWire> =>
    guard(async () => {
      const a = tenantCaller();
      const bookingUuid = fromPublicId("sessionBooking", req.bookingId);
      const athleteUuid = fromPublicId("athlete", req.athleteId);
      const holdUntil = req.holdUntil ? Date.parse(req.holdUntil) : null;
      if (
        holdUntil !== null &&
        (Number.isNaN(holdUntil) ||
          holdUntil <= Date.now() ||
          holdUntil > Date.now() + MAX_OFFER_HOLD_MS)
      )
        throw coded.invalidArgument(
          "commerce_holduntil_must_be_within_next_48",
          "holdUntil must be within the next 48 hours",
        );
      // Read before the transaction (no service call while a connection is held): may a NEW
      // charge be raised now (waitlist gate, item 6; D6)?
      const billing = await mayIssueNewInvoices(a.tenantID);
      // Item 7 / review H1: the payer is the caller, or a desk PAYG booking's checked guardian.
      await checkPayer(a, req);
      return writeOp(
        userActor(a),
        {
          op: "reserveFunding",
          // A waitlist offer's hold and the booking that later accepts it are two requests for
          // one funding: the second finds the held row and answers it.
          key: `${entitlementKeys.fund(bookingUuid)}${holdUntil !== null ? ":offer" : ""}`,
          request: req,
        },
        async (tx) => {
          // Review fix 2: the funding row locked, so the hold sweeper and this acceptance never
          // both act on the same hold.
          const existing = await fundingOf(tx.em, bookingUuid, true);
          if (existing && existing.status !== "held" && existing.status !== "reserved")
            throw coded.failedPrecondition(
              "commerce_this_offer_has_expired_join_waitlist",
              "This offer has expired; join the waitlist again",
            );
          if (existing) {
            // A waitlist offer's hold accepted by the booking (D4): an online PAYG offer raised no
            // invoice while it was only an offer; the family's booking raises it now and the hold
            // becomes the payment window.
            if (holdUntil === null && existing.status === "held" && waitsForPayment(existing)) {
              // The offer's time ran out (the sweeper just hasn't got to it): too late to accept.
              if (
                !existing.hold_expires_at ||
                new Date(existing.hold_expires_at).getTime() <= tx.now.getTime()
              )
                throw coded.failedPrecondition(
                  "commerce_this_offer_has_expired_join_waitlist",
                  "This offer has expired; join the waitlist again",
                );
              if (!billing)
                throw coded.failedPrecondition(
                  "commerce_payg_unavailable_while_paused",
                  "This academy can't take payments for sessions right now; book with plan sessions or credits",
                );
              const policy = bookingPolicy(existing.policy_terms);
              if (!(req.clientCaps ?? []).includes(PAY_SHEET)) throw PAYG_BLOCK_ERROR.update_app();
              if (
                existing.session_starts_at &&
                !paymentWindowOpen(existing.session_starts_at, policy)
              )
                throw PAYG_BLOCK_ERROR.too_soon();
              await raisePaygInvoice(tx, {
                bookingId: existing.booking_id,
                athleteId: existing.athlete_id,
                payerUserId: existing.payer_user_id,
                amountMinor: existing.amount_minor === null ? null : Number(existing.amount_minor),
                currency: existing.currency,
                sessionScopePath: existing.session_scope_path,
              });
              await tx.em.execute(
                `UPDATE booking_fundings SET hold_expires_at = ?, updated_at = ?
                  WHERE tenant_id = ${T} AND id = ? AND status = 'held'`,
                [
                  paymentHoldEnd(tx.now.toISOString(), existing.session_starts_at, policy),
                  tx.now.toISOString(),
                  existing.id,
                ],
              );
              const again = (await fundingOf(tx.em, bookingUuid))!;
              return fundingWire(again, await paymentDueOf(tx, again));
            }
            return fundingWire(existing);
          }
          await tx.em.execute(`SELECT pg_advisory_xact_lock(hashtextextended(?, 0))`, [
            `${tx.tenantID}|athlete-units|${athleteUuid}`,
          ]);
          // A code's total limit spans families: serialise its redemptions per code too.
          if (req.promoCode?.trim())
            await tx.em.execute(`SELECT pg_advisory_xact_lock(hashtextextended(?, 0))`, [
              `${tx.tenantID}|promo|${normalizePromoCode(req.promoCode)}`,
            ]);
          const { id: policyId, policy } = await lockedPolicy(tx, req.session.scopePath);
          const q = await quoteWith(
            tx.em,
            tx.tenantID,
            req,
            policy,
            true,
            billing,
            holdUntil !== null,
          );
          const c = q.choice;
          // B2 / S2: the family asked to pay as you go, the academy takes it online, but this app
          // can't pay or the session starts too soon — say so instead of "no sessions left".
          if (c.source === "none" && req.paygAuthorized === true && q.paygBlocked)
            throw PAYG_BLOCK_ERROR[q.paygBlocked]();
          if (c.source === "none")
            throw coded.failedPrecondition(
              "commerce_funding_not_allowed_now",
              c.reason === "payg_not_allowed"
                ? "No sessions left to fund this booking, and pay-as-you-go isn't authorised"
                : "No sessions left that can fund this booking",
            );
          const draws = c.source === "payg" ? [] : c.draws;
          const source =
            c.source === "payg"
              ? "payg"
              : c.source === "allowance"
                ? "allowance"
                : (q.grants.find((g) => g.id === draws[0]!.grantId)?.source ?? "pack");
          // A desk booking names no payer: the lot's payer owns it; PAYG needs a named payer.
          // Item 7: a visitor paying on the spot at the desk, with no guardian named: the walk-in payer.
          const walkIn =
            c.source === "payg" && req.paygCollect === "desk" && !req.payerUserId
              ? await ensureWalkInPayer(tx.em)
              : null;
          const payerUuid = req.payerUserId
            ? fromPublicId("user", req.payerUserId)
            : walkIn
              ? fromPublicId("user", walkIn)
              : draws.length
                ? (
                    await tx.em.execute<{ p: string }[]>(
                      `SELECT payer_user_id::text AS p FROM entitlement_grants
                      WHERE tenant_id = ${T} AND id = ?`,
                      [draws[0]!.grantId],
                    )
                  )[0]?.p
                : undefined;
          if (!payerUuid)
            throw coded.failedPrecondition(
              "commerce_pay_as_you_go_needs_family",
              "Pay-as-you-go needs the family to book, so they can agree to pay",
            );
          const id = fromPublicId("bookingFunding", newPublicId("bookingFunding"));
          const now = tx.now.toISOString();
          await tx.em.execute(
            `INSERT INTO booking_fundings (id, tenant_id, booking_id, session_id, athlete_id,
               payer_user_id, status, source, draws, units, amount_minor, currency, payg_rate_id,
               policy_version_id, cancel_deadline, hold_expires_at, parent_override, created_at,
               updated_at, list_minor, sibling_minor, promotion_id, promotion_minor, session_kind,
               session_scope_path, session_coach_ids, session_resource_ids, session_starts_at,
               session_ends_at, payg_collect)
             VALUES (?, ${T}, ?, ?, ?, ?, 'held', ?, ?::jsonb, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
               ?, ?, ?, ?, ?, ?::ltree, ?::text[], ?::text[], ?, ?, ?)`,
            [
              id,
              bookingUuid,
              fromPublicId("event", req.session.sessionId),
              athleteUuid,
              payerUuid,
              source,
              JSON.stringify(draws),
              q.units,
              c.source === "payg" ? (q.price?.amountMinor ?? c.amountMinor) : null,
              c.source === "payg" ? c.currency : null,
              c.source === "payg" ? c.rateId : null,
              policyId,
              cancellationDeadline(new Date(req.session.startsAt).toISOString(), policy),
              holdUntil !== null
                ? new Date(holdUntil).toISOString()
                : c.source === "payg" && !req.paygCollect && paygInvoiceMoment(policy) === "booking"
                  ? paymentHoldEnd(now, req.session.startsAt, policy)
                  : holdExpiresAt(now, policy),
              c.override,
              now,
              now,
              q.price?.listMinor ?? null,
              q.price?.siblingMinor ?? 0,
              q.price?.promotionId ? fromPublicId("discount", q.price.promotionId) : null,
              q.price?.promotionMinor ?? 0,
              // E.41: the session's facts, for utilisation and revenue reports.
              q.facts.kind,
              q.facts.scopePath,
              `{${q.facts.coachIds.join(",")}}`,
              `{${q.facts.resourceIds.join(",")}}`,
              new Date(req.session.startsAt).toISOString(),
              req.session.endsAt && !Number.isNaN(Date.parse(req.session.endsAt))
                ? new Date(req.session.endsAt).toISOString()
                : null,
              c.source === "payg" ? (req.paygCollect ?? null) : null,
            ],
          );
          // The code is spent on this booking (one redemption per booking, whatever the retries).
          if (q.price?.promotionId)
            await tx.em.execute(
              `INSERT INTO discount_redemptions (id, tenant_id, discount_id, payer_user_id, booking_id, at)
               VALUES (gen_random_uuid(), ${T}, ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
              [fromPublicId("discount", q.price.promotionId), payerUuid, bookingUuid, now],
            );
          if (draws.length)
            await postUnits(tx, {
              kind: "reserve",
              key: entitlementKeys.reserve(bookingUuid),
              athleteUuid,
              bookingUuid,
              entries: draws.flatMap((d) => unitMoves.reserve(d.grantId, d.units)),
            });
          // E.29: this booking may have taken the family down to the academy's low mark.
          if (draws.length)
            await noticeLowUnits(tx, athleteUuid, payerUuid, q.units, `reserve:${bookingUuid}`);
          // E.22 online: the invoice exists with the funding, for the family to pay before the
          // booking is confirmed (D4). A waitlist offer's hold raises none: the offer is not a
          // booking yet (and no charge is raised by a job while the academy is paused, item 6).
          const moment = fundingInvoiceMoment(policy, c.source === "payg" ? req.paygCollect : null);
          if (c.source === "payg" && moment === "booking" && holdUntil === null)
            await raisePaygInvoice(tx, {
              bookingId: bookingUuid,
              athleteId: athleteUuid,
              payerUserId: payerUuid,
              amountMinor: q.price?.amountMinor ?? c.amountMinor,
              currency: c.currency,
              sessionScopePath: q.facts.scopePath,
            });
          const row = (await fundingOf(tx.em, bookingUuid))!;
          return fundingWire(row, await paymentDueOf(tx, row), await toCollectOf(tx, row));
        },
      );
    }),
);

interface BookingRef {
  bookingId: string;
}

/** Internal: scheduling committed the seat — the hold becomes a reservation. */
export const confirmFunding = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/commerce/funding/confirm",
    tags: ["writes-as-caller"],
  },
  async (req: BookingRef): Promise<FundingWire> =>
    guard(async () => {
      const a = tenantCaller();
      const bookingUuid = fromPublicId("sessionBooking", req.bookingId);
      return writeOp(
        userActor(a),
        { op: "confirmFunding", key: `confirm:${bookingUuid}`, request: req, actorKey: DERIVED },
        async (tx) => {
          const r = await fundingOf(tx.em, bookingUuid, true);
          if (!r)
            throw coded.notFound("commerce_booking_funding_not_found", "booking funding not found");
          if (r.status === "reserved") return fundingWire(r);
          if (r.status !== "held")
            throw coded.failedPrecondition(
              "commerce_funding_is",
              `The funding is ${r.status}; book again`,
            );
          // D4: online pay as you go is confirmed by its payment, never before it.
          if (waitsForPayment(r) && !(await paygPaid(tx, r.booking_id)))
            return fundingWire(r, await paymentDueOf(tx, r));
          const reserved = await setStatus(tx, r, "reserved");
          await noticeBooking(tx, reserved, "confirmed");
          return fundingWire(reserved);
        },
      );
    }),
);

interface ReleaseRequest extends BookingRef {
  /**
   * The family or desk cancelled a booking scheduling had committed. A hold still waiting for its
   * confirmation is then released WITH the cancel notice, since the family hears about a funded
   * booking only from commerce (#828: one notice per booking). Unset for a waitlist offer's hold,
   * which was never a booking.
   */
  cancelled?: boolean;
}

/**
 * Internal: the booking was cancelled (or never committed). A hold, or a cancel before the
 * deadline locked on the booking, releases the units; after it the locked policy's late-cancel
 * outcome applies (AC-07). An already-settled funding answers as it is.
 */
export const releaseFunding = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/commerce/funding/release",
    tags: ["writes-as-caller"],
  },
  async (req: ReleaseRequest): Promise<FundingWire> =>
    guard(async () => {
      const a = tenantCaller();
      const bookingUuid = fromPublicId("sessionBooking", req.bookingId);
      // The pause state at the cancel (R10, D5 / D6): a late cancel while paused raises no new
      // charge (a pay-as-you-go session is held for staff). Read before the transaction.
      const billing = await mayIssueNewInvoices(a.tenantID);
      return writeOp(
        userActor(a),
        { op: "releaseFunding", key: `release:${bookingUuid}`, request: req, actorKey: DERIVED },
        async (tx) => {
          // B1: invoice lock before the funding row, as a payment takes them.
          await lockPaygInvoice(tx, bookingUuid);
          const r = await fundingOf(tx.em, bookingUuid, true);
          if (!r)
            throw coded.notFound("commerce_booking_funding_not_found", "booking funding not found");
          if (r.status === "held") {
            await releaseUnits(tx, r);
            if (r.source === "payg")
              await settlePaygOnCancel(tx, r.booking_id, "family", "release");
            // The confirmation was missed (its retry rides the booked event, which now finds the
            // funding settled): the cancel notice is still the family's one notice.
            if (req.cancelled === true) await noticeBooking(tx, r, "released");
            return fundingWire(await setStatus(tx, r, "released"));
          }
          if (r.status !== "reserved") return fundingWire(r);
          const policy = bookingPolicy(r.policy_terms);
          const out = cancellationOutcome(iso(r.cancel_deadline)!, tx.now.toISOString(), policy);
          if (out.units === "release") {
            await releaseUnits(tx, r);
            if (r.source === "payg")
              await settlePaygOnCancel(tx, r.booking_id, "family", "release");
            await noticeBooking(tx, r, "released");
            return fundingWire(await setStatus(tx, r, "released"));
          }
          // A forfeit uses the session up: its pack revenue is earned, its PAYG money is kept.
          if (r.draws.length) await recogniseDraws(tx, r.draws, `recognise:forfeit:${bookingUuid}`);
          if (r.source === "payg") {
            if (fundingInvoiceMoment(policy, r.payg_collect) === "attendance")
              await ensurePaygCharge(
                tx,
                {
                  bookingId: r.booking_id,
                  sessionId: await sessionUuidOf(tx, r.id),
                  athleteId: r.athlete_id,
                  payerUserId: r.payer_user_id,
                  amountMinor: r.amount_minor === null ? null : Number(r.amount_minor),
                  currency: r.currency,
                  sessionScopePath: r.session_scope_path,
                },
                { billing },
                null,
              );
            await settlePaygOnCancel(tx, r.booking_id, "family", "forfeit");
          }
          if (r.draws.length)
            await postUnits(tx, {
              kind: "forfeit",
              key: entitlementKeys.forfeit(bookingUuid),
              athleteUuid: r.athlete_id,
              bookingUuid,
              entries: moveDraws(r, unitMoves.forfeit),
            });
          await noticeBooking(tx, r, "forfeited");
          return fundingWire(await setStatus(tx, r, "forfeited"));
        },
      );
    }),
);

// ─── hold sweeper ────────────────────────────────────────────────────────────────────────────

/**
 * Expire one tenant's holds past `hold_expires_at` and release their units. An online
 * pay-as-you-go hold that was never paid (D4) also gives its invoice back (voided, or credited when
 * part was paid — R5) and has scheduling cancel the booking, so its seat goes back.
 */
export async function expireHolds(tenantId: string, now = new Date()): Promise<number> {
  // Review M5: a hold kept for a present / late mark (its `payment_pending` raised) waits for the
  // payment or a corrected mark; the sweeper doesn't look at it again while that exception is
  // open. Once staff resolve it (re-review L3), the next sweep ends the hold as an attended
  // session with the invoice still owed (final review 1, `expireHold`).
  const due = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.execute<
      {
        booking_id: string;
        hold_expires_at: string | Date;
        pending_revision: number | null;
        pending_resolved: boolean;
      }[]
    >(
      `SELECT f.booking_id::text AS booking_id, f.hold_expires_at, f.pending_revision,
              EXISTS (SELECT 1 FROM entitlement_exceptions r
                       WHERE r.tenant_id = f.tenant_id AND r.status = 'resolved'
                         AND r.exception_key = 'payment_pending:' || f.booking_id::text)
                AS pending_resolved
         FROM booking_fundings f
        WHERE f.tenant_id = ${T} AND f.status = 'held' AND f.hold_expires_at < ?
          AND NOT (f.pending_mark IN ('present', 'late') AND EXISTS (
                SELECT 1 FROM entitlement_exceptions e
                 WHERE e.tenant_id = f.tenant_id AND e.status = 'open'
                   AND e.exception_key = 'payment_pending:' || f.booking_id::text))`,
      [now.toISOString()],
    ),
  );
  let n = 0;
  for (const d of due)
    if (
      await expireHold(
        tenantId,
        d.booking_id,
        now,
        new Date(d.hold_expires_at),
        d.pending_revision,
        d.pending_resolved,
      )
    )
      n++;
  return n;
}

/**
 * One hold, as the sweeper found it. Review fix 2: re-checked after the funding row's lock — a
 * hold the family's acceptance (or a payment) renewed since the scan is left alone.
 */
export async function expireHold(
  tenantId: string,
  booking_id: string,
  now: Date,
  /** The hold's end as the sweeper saw it: the write is keyed on it, so a renewed hold is
   * looked at again when its new end passes (a skipped run is never replayed as "skip"). */
  seenHoldEnd: Date,
  /** The pending register mark's revision as seen (review M5): a corrected mark is a new look. */
  seenMarkRevision: number | null = null,
  /** Re-review L3: staff resolved the hold's `payment_pending`: a new look (see below). */
  seenPendingResolved = false,
): Promise<boolean> {
  return writeOp(
    systemActor(tenantId, "Booking hold expiry"),
    {
      op: "expireFundingHold",
      key: `hold-expiry:${booking_id}:${seenHoldEnd.toISOString()}${seenMarkRevision === null ? "" : `:m${seenMarkRevision}`}${seenPendingResolved ? ":resolved" : ""}`,
      request: { booking_id },
    },
    async (tx) => {
      // B1: the invoice lock first — a payment in flight finishes (and confirms) before we look.
      await lockPaygInvoice(tx, booking_id);
      const r = await fundingOf(tx.em, booking_id, true);
      // Confirmed (or settled) since the scan, or renewed: nothing to do.
      if (!r || r.status !== "held") return false;
      if (!r.hold_expires_at || new Date(r.hold_expires_at).getTime() >= now.getTime())
        return false;
      // Review M5: the child is on the register (present or late) — they had the session. The seat
      // and the invoice stay; staff see `payment_pending` and take the payment at the desk (the
      // payment confirms the booking and applies the mark). A mark corrected to absent / excused
      // lets the next sweep expire the hold as usual.
      const [pp] = await tx.em.execute<{ status: string }[]>(
        `SELECT status FROM entitlement_exceptions WHERE tenant_id = ${T} AND exception_key = ?`,
        [entitlementExceptionKeys.paymentPending(r.booking_id)],
      );
      const staffResolved = pp?.status === "resolved";
      const attended = r.pending_mark === "present" || r.pending_mark === "late";
      // Final review 1: staff kept it and the child attended — the fee is still owed. The hold
      // ends as an attended session (`consumed`, the register mark applied), the invoice stays
      // open and collectable (online or at the desk, under the usual reminders and grace), no
      // "place released" notice goes out and no second payment_pending is raised. A later
      // payment settles that same live invoice (`confirmPaidPaygBooking` finds no held row, so
      // nothing is confirmed or charged twice).
      if (staffResolved && attended && waitsForPayment(r)) {
        await tx.em.execute(
          `UPDATE booking_fundings SET status = 'consumed', hold_expires_at = NULL,
                  attendance_event_id = pending_attendance_event_id,
                  attendance_revision = pending_revision, applied_txn_id = NULL,
                  pending_mark = NULL, pending_attendance_event_id = NULL,
                  pending_revision = NULL, updated_at = ?
            WHERE tenant_id = ${T} AND id = ?`,
          [tx.now.toISOString(), r.id],
        );
        return true;
      }
      if (!staffResolved && attended && waitsForPayment(r)) {
        await raisePaymentPending(
          tx,
          {
            bookingId: r.booking_id,
            athleteId: r.athlete_id,
            sessionId: await sessionUuidOf(tx, r.id),
            amountMinor: r.amount_minor === null ? null : Number(r.amount_minor),
            currency: r.currency,
          },
          r.pending_mark,
        );
        return false;
      }
      await releaseUnits(tx, r);
      // An unpaid online PAYG invoice dies with its hold; anything paid on it comes back.
      if (r.source === "payg") await settlePaygOnCancel(tx, booking_id, "family", "release");
      if (waitsForPayment(r)) {
        // Review fix 1: a register mark that waited on this payment goes to staff now (not again
        // when staff already resolved it).
        if (r.pending_mark && !staffResolved)
          await raisePaymentPending(
            tx,
            {
              bookingId: r.booking_id,
              athleteId: r.athlete_id,
              sessionId: await sessionUuidOf(tx, r.id),
              amountMinor: r.amount_minor === null ? null : Number(r.amount_minor),
              currency: r.currency,
            },
            r.pending_mark,
          );
        // D4 / S4: the seat of an unpaid online booking goes back. Staged in the outbox with this
        // write, so scheduling's subscriber retries until it is done (a no-op for a booking that
        // never committed or a waitlist offer, which has no booking row).
        await tx.emit({
          topic: "session-booking-release",
          message: {
            version: 1,
            dedupeKey: `session-booking-release:${booking_id}`,
            tenantId,
            bookingId: toPublicId("sessionBooking", booking_id),
            reason: "Payment wasn't completed in time",
            occurredAt: tx.now.toISOString(),
          },
        });
      }
      await setStatus(tx, r, "expired");
      return true;
    },
  );
}

/**
 * Item 12 / C-08: online PAYG bookings still held for payment, or attended sessions kept by
 * staff whose invoice is still owed. The optional `attended` flag distinguishes the latter.
 */
export const bookingsAwaitingPayment = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/commerce/funding/awaiting-payment",
  },
  async (req: {
    bookingIds: string[];
  }): Promise<{ waiting: (FundingPaymentDueWire & { bookingId: string })[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const ids = [...new Set(req.bookingIds)].slice(0, 500).flatMap((b) => {
        const u = tryFromPublicId("sessionBooking", b);
        return u ? [u] : [];
      });
      if (!ids.length) return { waiting: [] };
      return withTenant(await getOrm(), a, async (em) => {
        const rows = await em.execute<FundingRow[]>(
          `${FUNDING_SELECT} AND f.source = 'payg' AND f.booking_id = ANY(?::uuid[])
             AND (f.status = 'held' OR (f.status = 'consumed' AND EXISTS (
               SELECT 1 FROM entitlement_exceptions e
                WHERE e.tenant_id = f.tenant_id
                  AND e.exception_key = 'payment_pending:' || f.booking_id::text
                  AND e.status = 'resolved' AND e.resolution = 'keep'
                  AND e.resolved_by IS NOT NULL)))`,
          [`{${ids.join(",")}}`],
        );
        const out: (FundingPaymentDueWire & { bookingId: string })[] = [];
        for (const r of rows) {
          if (r.status === "consumed") {
            if (!waitsForPayment(r)) continue;
            const due = await paygInvoiceDue({ em }, r.booking_id);
            if (!due) continue;
            const invoice = await em.findOne(
              InvoiceRow,
              { id: due.invoiceId as never },
              { filters: { scope: false } },
            );
            if (!invoice || !["issued", "overdue", "partially_paid"].includes(invoice.status))
              continue;
            out.push({
              ...due,
              bookingId: toPublicId("sessionBooking", r.booking_id),
              payBy: iso(invoice.dueOn)!,
              attended: true,
            });
            continue;
          }
          const due = await paymentDueOf({ em }, r);
          if (due) out.push({ ...due, bookingId: toPublicId("sessionBooking", r.booking_id) });
        }
        return { waiting: out };
      });
    }),
);

/**
 * S9: the payment a booking waits for (D4), read-only — what `bookSession` answers again when a
 * retried request finds its booking already made (the `confirm:<booking>` result may be older).
 */
export const bookingPaymentDue = api(
  { expose: false, auth: true, method: "POST", path: "/internal/commerce/funding/payment-due" },
  async (req: BookingRef): Promise<{ paymentDue: FundingPaymentDueWire | null }> =>
    guard(async () => {
      const a = tenantCaller();
      const bookingUuid = fromPublicId("sessionBooking", req.bookingId);
      return withTenant(await getOrm(), a, async (em) => {
        const r = await fundingOf(em, bookingUuid);
        return { paymentDue: r ? await paymentDueOf({ em }, r) : null };
      });
    }),
);

async function sessionUuidOf(tx: Tx, fundingUuid: string): Promise<string> {
  const rows = await tx.em.execute<{ s: string }[]>(
    `SELECT session_id::text AS s FROM booking_fundings WHERE tenant_id = ${T} AND id = ?`,
    [fundingUuid],
  );
  return rows[0]!.s;
}

/** Cron target: expire unconfirmed holds for every tenant. */
export const sweepFundingHolds = api(
  { expose: false, method: "POST", path: "/internal/commerce/funding/sweep-holds" },
  async (): Promise<{ expired: number }> => {
    let expired = 0;
    for (const t of await knownTenants())
      try {
        expired += await expireHolds(t);
      } catch (e) {
        error("funding hold sweep failed for a tenant", {
          tenant: t,
          error: e instanceof Error ? e.message : "unknown",
        });
      }
    return { expired };
  },
);

export const _fundingHolds = new CronJob("commerce-funding-holds", {
  title: "Release booking funding holds nobody confirmed",
  every: "1m",
  endpoint: sweepFundingHolds,
});

/**
 * Review H1: who may be the payer of a booking. A family books as itself (the payer is the caller);
 * only a desk pay-as-you-go booking names another payer, and then only after `checkDeskPayg`. Any
 * other named payer is refused — a staff member can't make someone the payer of a child's booking.
 */
async function checkPayer(
  a: ReturnType<typeof tenantCaller>,
  req: FundingQuoteRequest,
): Promise<void> {
  if (req.paygCollect) return checkDeskPayg(a, req);
  if (!req.payerUserId) return;
  if (req.payerUserId !== a.userID)
    throw coded.permissionDenied(
      "commerce_payer_must_be_caller",
      "Only the family books as the payer; the desk names a payer only for pay as you go collected at the desk or on arrival",
    );
  // Re-review M: paying as yourself needs a guardian link to the child (active or pending) or
  // being the athlete — a staff member (e.g. one who joined a child to a waitlist) never becomes
  // the payer this way.
  if (!(await mayPayFor(a.tenantID, req.payerUserId, req.athleteId)))
    throw coded.permissionDenied(
      "commerce_payer_not_family",
      "Only the child's guardian, or the athlete themself, pays for this booking; book it at the desk instead",
    );
}

/**
 * Item 7: a desk pay-as-you-go booking — staff only (`orders.manage`), and the named payer must be a
 * guardian of the athlete (people's links, active or still pending). `arrival` always needs a named
 * payer (the invoice follows the register); `desk` without one is a visitor paying on the spot.
 */
async function checkDeskPayg(
  a: ReturnType<typeof tenantCaller>,
  req: FundingQuoteRequest,
): Promise<void> {
  if (req.paygCollect !== "desk" && req.paygCollect !== "arrival")
    throw coded.invalidArgument(
      "commerce_payg_collect_desk_or_arrival",
      "paygCollect is desk or arrival",
    );
  if (!holds(a, "orders.manage"))
    throw coded.permissionDenied(
      "commerce_missing_permission_orders_manage",
      "missing permission orders.manage",
    );
  if (!req.payerUserId) {
    if (req.paygCollect === "arrival")
      throw coded.failedPrecondition(
        "commerce_desk_payg_needs_payer",
        "Name the paying guardian to collect when the child arrives",
      );
    return;
  }
  // Review M1: active or pending links only, never a suspended one.
  if (!(await isPayingGuardian(a.tenantID, req.payerUserId, req.athleteId)))
    throw coded.failedPrecondition(
      "commerce_desk_payg_payer_not_guardian",
      "The payer must be a guardian of this child: find the guardian, or take payment on the spot",
    );
}
