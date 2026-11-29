import { createHash } from "node:crypto";

import {
  addDaysIso,
  addMonthsIso,
  cadenceMonths,
  type CycleAnchor,
  dunningSchedule,
  firstAutopayOffset,
  firstCycle,
  firstCycleWorking,
  type LedgerAccount,
  type LedgerTxnKind,
  payByDate,
  PLAN_CADENCE_MONTHS,
  prorateFirstCycle,
  refreshPlan,
} from "@academorix/domain";
import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import { error, warn } from "encore.dev/log";
import { tenancy } from "~encore/clients";

import { tenantCaller } from "../../../../../../lib/authz";
import { withoutDemoTenants } from "../../../../../../lib/demo-tenants";
import { guard, coded } from "../../../../../../lib/errors";
import {
  invoiceEvent,
  invoiceDueMinor,
  issueInvoice,
  linkFamilyInvoice,
  membershipsOfInvoice,
  type IssueLine,
} from "../../billing/functions/billing";
import {
  InvoiceRow,
  MembershipRow,
  PaymentMethodRow,
  PaymentPlanRow,
  PlanRow,
  type Membership,
} from "../../../database/entities/entities";
import { backfillFxFor } from "../functions/fx-backfill";
import { raiseIssuingBlockedAlert, resolveIssuer } from "../services/issuer";
import { runLateFeesFor } from "../services/late-fee";
import { RESIDENT_PRICE_LABEL, residentPriceFor } from "../listeners/resident-pricing";
import { lockInvoice, post, transactions, type LedgerTxnRow } from "../services/ledger";
import {
  DERIVED,
  systemActor,
  tenantRoot,
  userActor,
  writeOp,
  type Actor,
  type Tx,
} from "../services/op";
import { getOrm } from "../../../database/orm";
import { recordMembershipRedemption, registrationPromo } from "../functions/orders";
import { walkInPayerOf } from "./walk-in";
import { knownTenants } from "./outbox";
import { loadSettings } from "../../settings/functions/settings";
import { moveTenantSettings } from "../../settings/services/settings-move";
import { chargeAccount, chargeAccountRef } from "./api-connect";
import { chargeIntent, createIntentRow, type ChargeParams } from "../services/intents";
import { customerRefOf } from "../services/stripe-customers";
import { planWire } from "../functions/views";
import { reconcileTenant } from "../services/reconcile";
import { regionalPlanPrice } from "../functions/region-price";
import { loadNames } from "../services/names";
import { familyInvoicesOn, autopayAllowedFor } from "../../settings/listeners/settings-read";
import { expireCredit } from "../functions/wallet";
import { mayIssueNewInvoices } from "../../billing/services/billing-pause";
import { releaseSuspendedReservations } from "../../entitlements/services/suspension";
import { expireUnits, noticeExpiringUnits } from "../../entitlements/functions/expiry";
import {
  allowanceUnitsFor,
  grantAllowanceForCycle,
  priceInEffect,
} from "../../entitlements/services/units";
import { submitDue } from "../../zatca/services/einvoice";
import type { MembershipWire } from "../functions/wire";
import { membershipWire } from "./api-family";

/*
 * Internal endpoints (expose: false) — the finance service posts to the ONE ledger and reads it
 * for the P&L; people's athlete-registered flow starts a membership. Plus the crons: membership
 * billing, dunning (reminders, autopay retries, final notice, suspension) and wallet-credit expiry.
 */

// --- ledger access for finance ------------------------------------------------------------------

const FINANCE_KINDS = new Set<LedgerTxnKind>([
  "expense_accrued",
  "expense_paid",
  "payroll_accrued",
  "payroll_paid",
]);
const FINANCE_ACCOUNT =
  /^(expense:[a-z_]+|vat_input|payable:(ven|stf)_[0-9a-z]+|payroll_expense|wages_payable:stf_[0-9a-z]+|payroll_withholdings|bank)$/;

export interface PostLedgerRequest {
  kind: string;
  memo: string;
  entries: { account: string; amountMinor: number; currency: string }[];
  expenseId?: string | null;
  payRunId?: string | null;
  costCentre?: string | null;
  /** Posting key (finance's own id-derived key): the same key posts once. */
  key: string;
}

/**
 * Internal: finance's accruals / payments on the shared ledger. Only finance kinds and finance
 * accounts; balanced or refused; idempotent on `key`; audited through commerce's outbox with the
 * caller's AuthData.
 */
export const postLedger = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/commerce/ledger/post",
    tags: ["writes-as-caller"],
  },
  async (req: PostLedgerRequest): Promise<{ id: string; created: boolean }> =>
    guard(async () => {
      const a = tenantCaller();
      if (!FINANCE_KINDS.has(req.kind as LedgerTxnKind))
        throw coded.invalidArgument(
          "commerce_not_finance_posting_kind",
          "not a finance posting kind",
        );
      for (const e of req.entries)
        if (!FINANCE_ACCOUNT.test(e.account))
          throw coded.invalidArgument(
            "commerce_account",
            `account ${e.account} is not a finance account`,
          );
      return writeOp(
        userActor(a),
        { op: "postLedger", key: req.key, request: req, actorKey: DERIVED },
        async (tx) =>
          post(tx.em, {
            kind: req.kind as LedgerTxnKind,
            memo: req.memo,
            entries: req.entries.map((e) => ({ ...e, account: e.account as LedgerAccount })),
            ref: { expenseId: req.expenseId ?? null, payRunId: req.payRunId ?? null },
            costCentre: req.costCentre ?? null,
            actorUserId: a.userID,
            key: `finance:${req.key}`,
            at: tx.now,
          }),
      );
    }),
);

/**
 * Internal: ledger transactions (with entries) in [from, to) — finance's P&L reads this. The
 * journal export pages through a long period with `limit` + the last row's `at` / `id`.
 */
export const ledgerTransactions = api(
  { expose: false, auth: true, method: "POST", path: "/internal/commerce/ledger/transactions" },
  async (req: {
    from?: string | null;
    to?: string | null;
    limit?: number | null;
    afterAt?: string | null;
    /** The last row's public id (ltx_…) from the previous page. */
    afterId?: string | null;
  }): Promise<{ transactions: LedgerTxnRow[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const after =
        req.afterAt && req.afterId
          ? { at: req.afterAt, id: fromPublicId("ledgerTxn", req.afterId) }
          : null;
      const limit = req.limit ? Math.min(Math.max(1, Math.trunc(req.limit)), 10_000) : undefined;
      return withTenant(await getOrm(), a, async (em) => ({
        transactions: await transactions(em, { from: req.from, to: req.to, limit, after }),
      }));
    }),
);

// --- memberships ---------------------------------------------------------------------------------

export interface StartMembershipRequest {
  athleteId: string;
  payerUserId: string;
  scopeId: string;
  planName: string;
  /** Per-period price before VAT, minor units. */
  priceMinor: number;
  cadence: "monthly" | "termly" | "annual";
  startsOn: string;
  siblingDiscountBps?: number;
  /** The membership plan (pln_…) it was started from, when there is one. */
  planId?: string | null;
  /** A promo code for the first invoice (a discount that targets `registration`, row 12.17). */
  promoCode?: string | null;
  /** Dedupe key (the registering event's dedupeKey): the same key starts one membership. */
  sourceKey: string;
  /**
   * Start without the first invoice (backlog J4: a member migrating from another system, already
   * paid up). The period that contains today becomes the current one — a start date in the past
   * never bills a backlog — and the first bill is the next renewal. No promo code, no invoice.
   * Always audited as "first invoice skipped", with `note` as the reason.
   */
  skipFirstInvoice?: boolean;
  note?: string | null;
}

export async function startMembershipCore(
  actor: Actor,
  req: StartMembershipRequest,
): Promise<MembershipWire> {
  fromPublicId("athlete", req.athleteId);
  fromPublicId("user", req.payerUserId);
  if (!Number.isSafeInteger(req.priceMinor) || req.priceMinor < 0)
    throw coded.invalidArgument(
      "commerce_price_is_whole_minor_units",
      "price is whole minor units",
    );
  const s0 = await withTenant(await getOrm(), { tenantID: actor.tenantID }, (em) =>
    loadSettings(em),
  );
  const issuer = await resolveIssuer(actor, req.scopeId, s0.currency);
  return writeOp(
    actor,
    {
      op: "startMembership",
      key: `membership:${req.sourceKey}`.slice(0, 160),
      request: req,
      actorKey: DERIVED,
    },
    async (tx) => {
      const existing = await tx.em.findOne(MembershipRow, { sourceKey: req.sourceKey });
      if (existing) return membershipWire(existing);
      const months = PLAN_CADENCE_MONTHS[req.cadence];
      // D1 (billing day 1): the plan's `cycleAnchor` (its price version on the start date). A
      // calendar-month plan starting after the 1st pays a first, partial cycle to the end of its
      // block, prorated in price and sessions; a plan without terms rolls from the start date.
      const planVersion = req.planId
        ? await priceInEffect(tx.em, "plan", fromPublicId("plan", req.planId), req.startsOn)
        : null;
      const anchor: CycleAnchor =
        planVersion?.terms.cycleAnchor === "calendar_month"
          ? "calendar_month"
          : "subscription_start";
      const first = firstCycle(req.startsOn, months, anchor);
      const prorate = first.prorated && s0.prorateFirstPeriod;
      // Skipping the first invoice: the cycle that contains today is the current one, so the
      // renewal job never bills a backlog for a start date in the past.
      let periodStart = req.startsOn;
      let nextBillOn = first.nextBillOn;
      if (req.skipFirstInvoice)
        for (let k = 0; k < 600 && nextBillOn <= tx.today; k++) {
          periodStart = nextBillOn;
          nextBillOn = addMonthsIso(nextBillOn, months);
        }
      const periodEnd = addDaysIso(nextBillOn, -1);
      // Still in the first, partial cycle: prorated (else a whole cycle).
      const partial = prorate && periodStart === req.startsOn ? first : null;
      const charge = prorateFirstCycle({
        priceMinor: req.priceMinor,
        sessionsPerCycle: null,
        days: partial?.days ?? 1,
        ofDays: partial?.ofDays ?? 1,
      });
      const m = tx.em.create(MembershipRow, {
        id: newPublicId("membership"),
        tenantId: tx.tenantID as never,
        scopeId: req.scopeId as never,
        scopePath: issuer.scopePath,
        athleteId: req.athleteId as never,
        payerUserId: req.payerUserId as never,
        planName: req.planName,
        priceMinor: req.priceMinor,
        currency: issuer.currency,
        cadence: req.cadence,
        status: "active",
        currentPeriodStart: periodStart,
        currentPeriodEnd: periodEnd,
        nextBillOn,
        siblingDiscountBps: req.siblingDiscountBps ?? 0,
        planId: (req.planId ?? null) as never,
        cancelAtPeriodEnd: false,
        pausedAt: null,
        pendingPlanId: null,
        sourceKey: req.sourceKey,
        createdAt: tx.now,
        updatedAt: tx.now,
      });
      await tx.em.flush();
      const cycleUnits = req.planId
        ? await allowanceUnitsFor(
            tx.em,
            fromPublicId("plan", req.planId),
            periodStart,
            periodEnd,
            partial && { days: partial.days, ofDays: partial.ofDays },
            true,
          )
        : null;
      // Review M3: the opening cycle — a week cut at its start is counted (no cycle before).
      await grantAllowanceForCycle(
        tx,
        m,
        periodStart,
        periodEnd,
        partial && { days: partial.days, ofDays: partial.ofDays },
        true,
      );
      const working = partial
        ? firstCycleWorking({
            days: partial.days,
            ofDays: partial.ofDays,
            sessions: cycleUnits?.units ?? null,
            ofSessions: cycleUnits?.ofUnits ?? null,
          })
        : null;
      const firstCycleWire = {
        periodStart,
        periodEnd,
        nextBillOn,
        days: partial?.days ?? first.ofDays,
        ofDays: partial?.ofDays ?? first.ofDays,
        prorated: partial !== null,
        priceMinor: charge.priceMinor,
        ofPriceMinor: req.priceMinor,
        sessions: cycleUnits?.units ?? null,
        ofSessions: cycleUnits?.ofUnits ?? null,
        working:
          working ??
          firstCycleWorking({
            days: first.ofDays,
            ofDays: first.ofDays,
            sessions: cycleUnits?.units ?? null,
            ofSessions: cycleUnits?.ofUnits ?? null,
          }),
      };
      if (req.skipFirstInvoice) {
        await tx.audit({
          action: "membership.created",
          scopePath: m.scopePath,
          target: { type: "membership", id: m.id, label: req.planName, athleteId: req.athleteId },
          changes: [
            { field: "priceMinor", after: req.priceMinor, class: "public" },
            { field: "cadence", after: req.cadence, class: "public" },
            { field: "firstInvoice", after: "skipped", class: "public" },
            { field: "startsOn", after: req.startsOn, class: "public" },
            { field: "currentPeriodStart", after: periodStart, class: "public" },
          ],
          reason: req.note?.trim() || "Started without a first invoice",
          dedupeKey: `membership.created:${req.sourceKey}`,
        });
        return { ...membershipWire(m), firstCycle: firstCycleWire };
      }
      const s = await loadSettings(tx.em);
      // The first period's price (prorated when it is a partial calendar cycle): discounts apply to it.
      const periodPrice = charge.priceMinor;
      const sibling = Math.round((periodPrice * (req.siblingDiscountBps ?? 0)) / 10_000);
      const promo = req.promoCode?.trim()
        ? await registrationPromo(tx.em, {
            code: req.promoCode,
            payerUserId: req.payerUserId,
            eligibleMinor: periodPrice - sibling,
            currency: issuer.currency,
            today: tx.today,
          })
        : null;
      // The registration already happened: a code that doesn't apply is skipped, not an error.
      if (promo && "blocked" in promo)
        warn("registration promo code not applied", { reason: promo.blocked });
      const applied = promo && !("blocked" in promo) ? promo : null;
      const resident = await residentPriceFor({
        tenantId: tx.tenantID,
        athleteId: req.athleteId,
        planId: req.planId ?? null,
        priceMinor: periodPrice,
      });
      await issueInvoice(tx, {
        issuer,
        scopeId: req.scopeId,
        payerUserId: req.payerUserId,
        athleteId: req.athleteId,
        membershipId: m.id,
        orderId: null,
        settings: s,
        lines: [
          {
            // D1: a prorated first cycle says how it was worked out.
            description: `${req.planName} · ${req.startsOn} → ${periodEnd}${working ? ` · prorated: ${working}` : ""}${resident.resident ? ` · ${RESIDENT_PRICE_LABEL}` : ""}`,
            quantity: 1,
            unitMinor: periodPrice,
            discountMinor: sibling + (applied?.amountMinor ?? 0) + resident.discountMinor,
          },
        ],
      });
      if (applied)
        await recordMembershipRedemption(tx.em, {
          discountId: applied.discountId,
          payerUserId: req.payerUserId,
          membershipId: m.id,
        });
      await tx.audit({
        action: "membership.created",
        scopePath: m.scopePath,
        target: { type: "membership", id: m.id, label: req.planName, athleteId: req.athleteId },
        changes: [
          { field: "priceMinor", after: req.priceMinor, class: "public" },
          { field: "cadence", after: req.cadence, class: "public" },
          ...(working ? [{ field: "firstCycle", after: working, class: "public" as const }] : []),
          ...(applied
            ? [{ field: "promoCode", after: applied.code, class: "public" as const }]
            : []),
        ],
        dedupeKey: `membership.created:${req.sourceKey}`,
      });
      return { ...membershipWire(m), firstCycle: firstCycleWire };
    },
  );
}

/** Internal: start a membership and issue its first invoice (athlete-registered flow). */
export const startMembership = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/commerce/memberships/start",
    tags: ["writes-as-caller"],
  },
  async (req: StartMembershipRequest): Promise<MembershipWire> =>
    guard(async () => startMembershipCore(userActor(tenantCaller()), req)),
);

// --- crons -----------------------------------------------------------------------------------------

/**
 * The academies a cron visits: every academy commerce has written for, less the App Store review
 * academy (tenants.is_demo is never billed, dunned or expired). `only` narrows a run to those
 * academies (a demo seed, an operator's re-run, a test): still only ones commerce knows, never a
 * demo academy. Without it a one-academy caller would sweep every academy on the platform.
 */
async function sweepTenants(only?: readonly string[]): Promise<string[]> {
  const known = await withoutDemoTenants(await knownTenants(), () => tenancy.demoTenantRegistry());
  if (only === undefined) return known;
  const wanted = new Set(only);
  return known.filter((t) => wanted.has(t));
}

async function forEachTenant(
  name: string,
  fn: (tenantId: string) => Promise<number>,
  tenants?: readonly string[],
): Promise<number> {
  let n = 0;
  for (const t of tenants ?? (await sweepTenants()))
    try {
      n += await fn(t);
    } catch (e) {
      error(`${name} failed for a tenant`, {
        tenant: t,
        error: e instanceof Error ? e.message : "unknown",
      });
    }
  return n;
}

/**
 * The daily guarantee for the `issuing_blocked` alert: the academy's root entity and the entity of
 * every branch with a membership due today are checked, and each one that cannot issue gets its alert
 * (awaited, one per entity per day). Independent of the fast path that fires after a refusal.
 */
export async function alertBlockedIssuers(tenantId: string, day: string): Promise<void> {
  const actor = systemActor(tenantId, "Membership billing");
  try {
    const { scopeIds, root } = await withTenant(
      await getOrm(),
      { tenantID: tenantId },
      async (em) => ({
        scopeIds: (
          await em.execute<{ s: string }[]>(
            `SELECT DISTINCT scope_id::text AS s FROM memberships
            WHERE status IN ('active', 'past_due') AND next_bill_on <= ?::date`,
            [day],
          )
        ).map((r) => toPublicId("scope", r.s)),
        root: await tenantRoot({ em, actor }),
      }),
    );
    const settingsCurrency = (
      await withTenant(await getOrm(), { tenantID: tenantId }, (em) => loadSettings(em))
    ).currency;
    const seen = new Set<string>();
    for (const target of [{ path: root }, ...scopeIds]) {
      const issuer = await resolveIssuer(actor, target, settingsCurrency);
      if (!issuer.entity || seen.has(issuer.entity.id)) continue;
      seen.add(issuer.entity.id);
      await raiseIssuingBlockedAlert(tenantId, issuer, day);
    }
  } catch (e) {
    warn("issuing check failed", {
      tenant: tenantId,
      error: e instanceof Error ? e.message : "unknown",
    });
  }
}

/**
 * Renew one membership row inside a billing writeOp: apply a plan change scheduled for the period
 * end, advance the period and grant the new cycle's allowance. Answers the invoice line, or null
 * when the row isn't due (a rerun, or billed since the scan).
 */
async function renewRow(
  tx: Tx,
  tenantId: string,
  id: string,
  day: string,
  issuer: Awaited<ReturnType<typeof resolveIssuer>>,
): Promise<{ row: Membership; line: IssueLine } | null> {
  const row = await tx.em.findOne(MembershipRow, { id: id as never });
  if (!row || !row.nextBillOn || row.nextBillOn > day) return null;
  // A plan change scheduled for the period end (adminUpdateMembership) takes effect now,
  // so this renewal invoice already bills the new plan at the branch's regional price.
  const pending = row.pendingPlanId
    ? await tx.em.findOne(PlanRow, { id: row.pendingPlanId as never })
    : null;
  if (row.pendingPlanId) {
    const from = { planId: row.planId ?? null, priceMinor: row.priceMinor };
    if (pending) {
      row.planId = pending.id as never;
      row.planName = pending.name;
      row.cadence = pending.cadence;
      row.priceMinor = regionalPlanPrice(pending, issuer.regionId, issuer.currency).priceMinor;
    }
    row.pendingPlanId = null;
    await tx.audit({
      action: "membership.plan_changed",
      scopePath: row.scopePath,
      target: {
        type: "membership",
        id: row.id,
        label: row.planName,
        athleteId: row.athleteId,
        parent: { type: "athlete", id: row.athleteId },
      },
      changes: [
        { field: "planId", before: from.planId, after: row.planId ?? null, class: "public" },
        {
          field: "priceMinor",
          before: from.priceMinor,
          after: row.priceMinor,
          class: "public",
        },
      ],
      // A plan deleted since the change was scheduled: keep the current plan.
      reason: pending
        ? "Scheduled plan change applied at renewal"
        : "Scheduled plan no longer exists",
    });
  }
  const months = cadenceMonths(row.cadence);
  const start = row.nextBillOn;
  const next = addMonthsIso(start, months);
  const end = new Date(Date.parse(`${next}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  // Checked for every invoice: proof that lapsed or was revoked ends the discount here.
  const resident = await residentPriceFor({
    tenantId,
    athleteId: row.athleteId,
    planId: row.planId ?? null,
    priceMinor: row.priceMinor,
  });
  const line: IssueLine = {
    description: `${row.planName} · ${start} → ${end}${resident.resident ? ` · ${RESIDENT_PRICE_LABEL}` : ""}`,
    quantity: 1,
    unitMinor: row.priceMinor,
    discountMinor:
      Math.round((row.priceMinor * row.siblingDiscountBps) / 10_000) + resident.discountMinor,
  };
  row.currentPeriodStart = start;
  row.currentPeriodEnd = end;
  row.nextBillOn = next;
  row.updatedAt = tx.now;
  // Spec 058 E.9: the new cycle's allowance (keyed per cycle, so a rerun grants once).
  await grantAllowanceForCycle(tx, row, start, end);
  return { row, line };
}

/**
 * Issue the next period's invoice for memberships whose bill date has come. With the academy's
 * `invoicing.family.consolidate` on (spec 058 E.34), a payer's children due in the same branch
 * share one invoice: one line per child (each with its own sibling discount), every membership
 * linked through `invoice_memberships`, so paying it reinstates each and dunning reaches each.
 */
/** A stable op-key part for a family's set of memberships (the key allows 160 [A-Za-z0-9_.:-]). */
const familyKey = (ids: readonly string[]) =>
  createHash("sha256").update(ids.join(",")).digest("hex").slice(0, 40);

export async function billMemberships(tenantId: string, day: string): Promise<number> {
  const actor = systemActor(tenantId, "Membership billing");
  const due = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.find(MembershipRow, { status: { $in: ["active", "past_due"] }, nextBillOn: { $lte: day } }),
  );
  const consolidate = due.length > 1 && (await familyInvoicesOn(tenantId));
  const groups = new Map<string, Membership[]>();
  for (const m of due) {
    const g = consolidate ? `${m.payerUserId}|${m.scopeId}` : m.id;
    groups.set(g, [...(groups.get(g) ?? []), m]);
  }
  let n = 0;
  for (const members of groups.values()) {
    const first = members[0]!;
    const s = await withTenant(await getOrm(), { tenantID: tenantId }, (em) => loadSettings(em));
    const issuer = await resolveIssuer(actor, first.scopeId, s.currency);
    if (members.length === 1) {
      await writeOp(
        actor,
        {
          op: "billMembership",
          key: `bill:${first.id}:${first.nextBillOn}`,
          request: { m: first.id, on: first.nextBillOn },
        },
        async (tx) => {
          const r = await renewRow(tx, tenantId, first.id, day, issuer);
          if (!r) return;
          await issueInvoice(tx, {
            issuer,
            scopeId: r.row.scopeId,
            payerUserId: r.row.payerUserId,
            athleteId: r.row.athleteId,
            membershipId: r.row.id,
            orderId: null,
            settings: s,
            lines: [r.line],
          });
          n++;
        },
      );
      continue;
    }
    const ids = members.map((m) => m.id).sort();
    const names = await loadNames(
      members.map((m) => m.athleteId),
      [],
    );
    await writeOp(
      actor,
      {
        op: "billFamily",
        key: `bill-family:${day}:${familyKey(ids)}`,
        request: { ids, day },
      },
      async (tx) => {
        const renewed: { row: Membership; line: IssueLine }[] = [];
        for (const id of ids) {
          const r = await renewRow(tx, tenantId, id, day, issuer);
          if (r) renewed.push(r);
        }
        if (!renewed.length) return;
        // One child left due: an invoice of their own, as without consolidation.
        const family = renewed.length > 1;
        const inv = await issueInvoice(tx, {
          issuer,
          scopeId: first.scopeId,
          payerUserId: first.payerUserId,
          athleteId: family ? null : renewed[0]!.row.athleteId,
          membershipId: family ? null : renewed[0]!.row.id,
          orderId: null,
          settings: s,
          lines: renewed.map((r) => ({
            ...r.line,
            description: family
              ? `${names.athleteName(r.row.athleteId).split(" ")[0]} · ${r.line.description}`
              : r.line.description,
          })),
        });
        if (family)
          await linkFamilyInvoice(
            tx,
            inv.id,
            renewed.map((r) => r.row),
          );
        n += renewed.length;
      },
    );
  }
  return n;
}

/**
 * Dunning for one tenant on `day`: open invoices past due → `overdue`; each due step of the
 * schedule taken once (dunning_steps): reminders and final notice → an invoice-changed event
 * (notifications sends them), retries → a PaymentIntent on the autopay card, suspend → the
 * membership goes past_due. Instalment plans are refreshed.
 *
 * One transaction PER INVOICE (audit 1, B1): an invoice's steps, its dunning record and our own
 * payment-intent row commit together BEFORE the provider is called; the charge then happens
 * outside any transaction (`chargeIntent`), so a decline, a 3-D Secure demand or a crash on one
 * family's card can never roll back another invoice, lose a payment record, or stop the
 * reminders and suspensions of the rest of the academy. Each invoice's key is deterministic per
 * day, each charge's provider idempotency key per invoice attempt: a re-run replays, never
 * charges twice.
 */
export async function runDunningFor(tenantId: string, day: string): Promise<number> {
  const actor = systemActor(tenantId, "Dunning");
  const orm = await getOrm();
  const ids = await withTenant(orm, { tenantID: tenantId }, async (em) => {
    const open = await em.find(InvoiceRow, {
      status: { $in: ["issued", "partially_paid", "overdue"] },
    });
    const walkIn = await walkInPayerOf(em); // the desk's walk-in payer is never chased
    return open.filter((i) => i.payerUserId !== walkIn).map((i) => i.id as string);
  });
  // `payments.autopay.allowed` off (the default until an operator or the academy turns it on):
  // reminders only, no card is charged.
  const autopayOn = await autopayAllowedFor(tenantId);
  let n = 0;
  for (const id of ids) {
    try {
      const r = await writeOp(
        actor,
        { op: "dunningInvoice", key: `dunning:${day}:${id}`, request: { day, id } },
        (tx) => dunningInvoiceStep(tx, id, day, autopayOn),
      );
      n += r.steps;
      if (r.charge) {
        const out = await chargeIntent(tenantId, r.charge);
        if (out.failureCode)
          warn("autopay charge not taken", {
            tenant: tenantId,
            invoice: id,
            code: out.failureCode,
          });
      }
    } catch (e) {
      // One invoice failing never stops the others (it is retried by tomorrow's run).
      error("dunning invoice failed", {
        tenant: tenantId,
        invoice: id,
        error: e instanceof Error ? e.message : "unknown",
      });
    }
  }
  await writeOp(
    actor,
    { op: "dunningPlans", key: `dunning-plans:${day}:${tenantId}`, request: { day } },
    async (tx) => {
      for (const p of await tx.em.find(PaymentPlanRow, { status: "active" })) {
        const fresh = refreshPlan(planWire(p) as never, day);
        p.instalments = fresh.instalments.map((i) => ({ ...i, amount: { ...i.amount } }));
        p.status = fresh.status;
      }
    },
  );
  return n;
}

/** One invoice's dunning on `day`, in its own transaction; returns the charge to make after commit. */
async function dunningInvoiceStep(
  tx: Tx,
  invoiceId: string,
  day: string,
  autopayOn: boolean,
): Promise<{ steps: number; charge: ChargeParams | null }> {
  const { em } = tx;
  const tenantId = tx.tenantID;
  await lockInvoice(em, tenantId, invoiceId);
  const inv = await em.findOne(InvoiceRow, { id: invoiceId as never });
  if (!inv || !["issued", "partially_paid", "overdue"].includes(inv.status))
    return { steps: 0, charge: null };
  const s = await loadSettings(em);
  let n = 0;
  let charge: ChargeParams | null = null;
  const due = await invoiceDueMinor(em, inv);
  if (due === 0) return { steps: 0, charge: null };
  if (inv.dueOn < day && inv.status !== "overdue") {
    inv.status = "overdue";
    await tx.emit({
      topic: "invoice-changed",
      message: await invoiceEvent(tx, inv, "overdue", due),
    });
    for (const mid of await membershipsOfInvoice(em, inv)) {
      const m = await em.findOne(MembershipRow, { id: mid as never });
      if (m && m.status === "active") m.status = "past_due";
    }
  }
  // Direct charges: only a card saved on the account the retry is charged on can be used.
  const onAccountRef = await chargeAccountRef(em).catch(() => undefined);
  const card =
    onAccountRef === undefined || !autopayOn
      ? null
      : await em.findOne(PaymentMethodRow, {
          userId: inv.payerUserId as never,
          autopay: true,
          removedAt: null,
          accountRef: onAccountRef,
        });
  const dueSteps = dunningSchedule(inv.dueOn, s.dunning, !!card).filter((x) => x.on <= day);
  const latest = dueSteps.at(-1);
  const firstCharge = firstAutopayOffset(s.dunning, !!card);
  for (const step of dueSteps) {
    const taken = await em.execute<{ n: number }[]>(
      `INSERT INTO dunning_steps (tenant_id, invoice_id, action, day_offset, taken_on)
           VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?, ?, ?::date)
           ON CONFLICT DO NOTHING RETURNING 1 AS n`,
      [fromPublicId("invoice", inv.id), step.action, step.dayOffset, day],
    );
    if (taken.length === 0) continue;
    // Only the latest due step acts (a missed older step is recorded, not replayed late),
    // except suspension, which always applies once reached.
    if (step !== latest && step.action !== "suspend") continue;
    n++;
    if (step.action === "reminder" || step.action === "final_notice")
      await tx.emit({
        topic: "invoice-changed",
        message: await invoiceEvent(
          tx,
          inv,
          "reminder",
          due,
          step.dayOffset,
          `invoice-reminder:${inv.id}:${step.action}:${step.dayOffset}`,
          firstCharge !== null && step.dayOffset < firstCharge
            ? addDaysIso(inv.dueOn, firstCharge)
            : undefined,
          // Item 10: "Pay by" = due date + the renewal grace (the suspension day).
          payByDate(inv.dueOn, s.graceDays),
        ),
      });
    else if (step.action === "retry" && card) {
      const onAccount = await chargeAccount(em, tx.tenantID, due, inv.currency);
      // Our row first: it commits with this step, before the provider is called.
      const row = createIntentRow(tx, {
        invoiceId: inv.id,
        payerUserId: inv.payerUserId,
        amountMinor: due,
        currency: inv.currency,
        paymentMethodId: card.id,
        onAccount,
      });
      charge = {
        rowId: row.id,
        invoiceId: inv.id,
        amountMinor: due,
        currency: inv.currency,
        paymentMethodRef: card.providerRef,
        customerRef: await customerRefOf(em, inv.payerUserId, onAccount?.accountRef ?? null),
        onAccount,
        metadata: {
          tenant_id: tenantId,
          invoice_id: inv.id,
          payment_intent_id: row.id,
          dunning: String(step.dayOffset),
        },
        // One provider key per invoice attempt: a retry can never charge twice.
        idempotencyKey: `${tenantId}:dunning:${inv.id}:${step.dayOffset}`,
        offSession: true,
      };
    } else if (step.action === "suspend") {
      for (const mid of await membershipsOfInvoice(em, inv)) {
        const m = await em.findOne(MembershipRow, { id: mid as never });
        if (!m || m.status === "cancelled" || m.status === "paused") continue;
        m.status = "paused";
        await tx.audit({
          action: "membership.suspended",
          scopePath: m.scopePath,
          target: { type: "membership", id: m.id, athleteId: m.athleteId, label: m.planName },
          changes: [{ field: "status", after: "paused", class: "public" }],
          reason: `Invoice ${inv.number} unpaid ${step.dayOffset} days`,
          dedupeKey: `membership.suspended:${m.id}:${inv.id}`,
        });
      }
    }
  }
  return { steps: n, charge };
}

/**
 * Internal: run membership billing + dunning (the daily cron's body). Every academy commerce knows
 * by default; `tenantIds` runs it for those academies only (a demo seed, an operator's re-run of
 * one academy, a test), so a one-academy run never bills, dunns or charges anyone else.
 */
export const runDunning = api(
  { expose: false, method: "POST", path: "/internal/commerce/dunning/run" },
  async (req: {
    day?: string;
    tenantIds?: string[];
  }): Promise<{ invoicesBilled: number; stepsTaken: number; lateFees: number }> => {
    const day = req.day ?? new Date().toISOString().slice(0, 10);
    // One list for all four passes.
    const tenants = await sweepTenants(req.tenantIds);
    // A suspended, read-only or unpaid academy is never stopped from RECEIVING money (reminders,
    // retries, payments, refunds go on); only NEW invoicing is paused: renewals and late fees.
    const invoicesBilled = await forEachTenant(
      "membership billing",
      async (t) => {
        if (!(await mayIssueNewInvoices(t))) return 0;
        // A blocked academy always gets its alert at least once a day, whether or not anything was due.
        await alertBlockedIssuers(t, day);
        return billMemberships(t, day);
      },
      tenants,
    );
    const stepsTaken = await forEachTenant("dunning", (t) => runDunningFor(t, day), tenants);
    const lateFees = await forEachTenant(
      "late fees",
      async (t) => ((await mayIssueNewInvoices(t)) ? runLateFeesFor(t, day) : 0),
      tenants,
    );
    // Spec 058 E.40: suspended memberships give up the sessions they had reserved.
    await forEachTenant("suspension release", (t) => releaseSuspendedReservations(t, day), tenants);
    return { invoicesBilled, stepsTaken, lateFees };
  },
);

/** Cron target (no parameters): today's membership billing + dunning. */
export const dunningDaily = api(
  { expose: false, method: "POST", path: "/internal/commerce/dunning/daily" },
  async (): Promise<{ invoicesBilled: number; stepsTaken: number; lateFees: number }> =>
    runDunning({}),
);

export const _dunning = new CronJob("commerce-dunning", {
  title: "Membership billing + dunning (reminders, autopay retries, final notice, suspension)",
  schedule: "0 5 * * *",
  endpoint: dunningDaily,
});

/** Internal: post breakage for expired wallet credit, every tenant (the daily cron's body). */
export const runCreditExpiry = api(
  { expose: false, method: "POST", path: "/internal/commerce/credit-expiry/run" },
  async (req: { day?: string }): Promise<{ expired: number }> => {
    const day = req.day ?? new Date().toISOString().slice(0, 10);
    const expired = await forEachTenant("credit expiry", (t) =>
      writeOp(
        systemActor(t, "Credit expiry"),
        {
          op: "creditExpiry",
          // Deterministic: a replayed cron run for the same day + tenant replays, never re-expires
          // (each lot's posting is also keyed `credit_expiry:<grant id>`, wallet.ts).
          key: `credit-expiry:${day}:${t}`,
          request: { day },
        },
        (tx) => expireCredit({ ...tx, today: day }),
      ),
    );
    return { expired };
  },
);

/** Cron target (no parameters): today's wallet-credit expiry. */
export const creditExpiryDaily = api(
  { expose: false, method: "POST", path: "/internal/commerce/credit-expiry/daily" },
  async (): Promise<{ expired: number }> => runCreditExpiry({}),
);

export const _creditExpiry = new CronJob("commerce-credit-expiry", {
  title: "Expire wallet credit past its last day (breakage posting)",
  schedule: "15 0 * * *",
  endpoint: creditExpiryDaily,
});

/** Internal: expire session-unit lots past their last day + 7 / 1-day notices (spec 058 E.18). */
export const runUnitExpiry = api(
  { expose: false, method: "POST", path: "/internal/commerce/unit-expiry/run" },
  async (req: { day?: string }): Promise<{ expired: number; notices: number }> => {
    const day = req.day ?? new Date().toISOString().slice(0, 10);
    let notices = 0;
    const expired = await forEachTenant("unit expiry", (t) =>
      writeOp(
        systemActor(t, "Unit expiry"),
        // Deterministic: a replayed run for the same day + tenant replays, never re-expires.
        { op: "unitExpiry", key: `unit-expiry:${day}:${t}`, request: { day } },
        async (tx) => {
          const at = { ...tx, today: day };
          const n = await expireUnits(at);
          notices += await noticeExpiringUnits(at);
          return n;
        },
      ),
    );
    return { expired, notices };
  },
);

/** Cron target (no parameters): today's session-unit expiry + notices. */
export const unitExpiryDaily = api(
  { expose: false, method: "POST", path: "/internal/commerce/unit-expiry/daily" },
  async (): Promise<{ expired: number; notices: number }> => runUnitExpiry({}),
);

export const _unitExpiry = new CronJob("commerce-unit-expiry", {
  title: "Expire session units past their last day; 7- and 1-day expiry notices",
  schedule: "20 0 * * *",
  endpoint: unitExpiryDaily,
});

/** Internal: clear / report the ZATCA queue for every tenant (the cron's body). */
export const runZatcaSubmissions = api(
  { expose: false, method: "POST", path: "/internal/commerce/zatca/submit" },
  async (): Promise<{ submitted: number }> => ({
    submitted: await forEachTenant("zatca submission", async (t) => (await submitDue(t)).submitted),
  }),
);

export const _zatcaSubmit = new CronJob("commerce-zatca-submit", {
  title: "ZATCA Phase 2: clear (B2B) / report (B2C) signed invoices, with retries",
  every: "5m",
  endpoint: runZatcaSubmissions,
});

/** Internal: Stripe ↔ ledger reconciliation of every connected account (row 2.46; the cron's body). */
export const runReconcile = api(
  { expose: false, method: "POST", path: "/internal/commerce/reconcile" },
  async (req: { day?: string }): Promise<{ drifted: number }> => {
    const day = req.day ?? new Date().toISOString().slice(0, 10);
    return {
      drifted: await forEachTenant("reconciliation", async (t) => {
        const r = await reconcileTenant(t, day);
        return r.lines.filter((l) => l.driftMinor !== 0 || l.unmatchedRefs.length).length;
      }),
    };
  },
);

/** Cron target (no parameters): today's reconciliation. */
export const reconcileDaily = api(
  { expose: false, method: "POST", path: "/internal/commerce/reconcile/daily" },
  async (): Promise<{ drifted: number }> => runReconcile({}),
);

export const _reconcile = new CronJob("commerce-reconcile", {
  title: "Stripe ↔ ledger reconciliation of each academy's connected account",
  schedule: "30 4 * * *",
  endpoint: reconcileDaily,
});

/**
 * Internal: convert movements with no frozen FX conversion (row 2.48; the cron's body). Every
 * academy commerce knows by default; `tenantIds` runs it for those academies only (an operator's
 * re-run of one academy, a test), the same narrowing as `runDunning`: still only academies
 * commerce knows, never a demo academy.
 */
export const runFxBackfill = api(
  { expose: false, method: "POST", path: "/internal/commerce/fx-backfill" },
  async (req: { day?: string; tenantIds?: string[] }): Promise<{ converted: number }> => {
    const day = req.day ?? new Date().toISOString().slice(0, 10);
    return {
      converted: await forEachTenant(
        "fx backfill",
        async (t) => (await backfillFxFor(t, `${day}:${t}`)).converted,
        await sweepTenants(req.tenantIds),
      ),
    };
  },
);

/** Cron target (no parameters): today's FX backfill. */
export const fxBackfillDaily = api(
  { expose: false, method: "POST", path: "/internal/commerce/fx-backfill/daily" },
  async (): Promise<{ converted: number }> => runFxBackfill({}),
);

export const _fxBackfill = new CronJob("commerce-fx-backfill", {
  title: "Convert invoices, payments and refunds that have no frozen reporting-currency rate",
  schedule: "40 4 * * *",
  endpoint: fxBackfillDaily,
});

/**
 * Internal (spec 049 task 9): copy each academy's former `commerce_settings` row (numbering
 * prefixes, due days, currency, refund threshold, sibling rule, freeze, dunning, instalments,
 * make-up expiry, plan recommendations, reporting currency) into the Settings Service. Idempotent:
 * a key the academy already holds there is never overwritten, and a moved academy is skipped.
 * Issued numbers are never touched. Runs hourly (below) and may be run by hand after a deploy.
 */
export const moveSettingsToRegistry = api(
  { expose: false, method: "POST", path: "/internal/commerce/settings/move-all" },
  async (): Promise<{ moved: number }> => ({
    moved: await forEachTenant("settings move", (t) => moveTenantSettings(t)),
  }),
);

export const _settingsMove = new CronJob("commerce-settings-move", {
  title: "Copy any not-yet-moved commerce settings row into the Settings Service",
  schedule: "17 * * * *",
  endpoint: moveSettingsToRegistry,
});
