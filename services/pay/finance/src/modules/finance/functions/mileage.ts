import {
  MILEAGE_DISTANCE_MAX_M,
  MILEAGE_DISTANCE_MIN_M,
  MILEAGE_RATE_MAX_MINOR,
  checkMileageClaim,
  checkMileageRate,
  mileageAmountMinor,
  type MileageProblem,
} from "@academorix/domain";
import { tryFromPublicId, withScope, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header } from "encore.dev/api";
import { config, settings, tenancy } from "~encore/clients";

import { can, requirePermission } from "../../../../../../platform/service-kit/authz";
import { coded, guard } from "../../../../../../platform/service-kit/errors";
import { announce, recordChange } from "../../../../../../platform/service-kit/realtime/changes";
import { recordChanged } from "../../../../../../platform/live/src/infra/topics";
import { notifyApprovers, presentExpenses } from "../actions/api.action";
import {
  CategoryRow,
  ExpenseMileageRow,
  ExpenseRow,
  type ExpenseMileage,
} from "../../../database/entities/entities";
import { expensesCaller } from "./gate.function";
import { writeOp, type Caller } from "../actions/op.action";
import { getOrm } from "../../../database/orm";
import { loadDirectory } from "../services/present.service";
import { createExpense } from "./records.function";
import type { ExpenseViewWire } from "./wire.function";

/*
 * ACA-1507, mileage claims from the staff app (server only: the staff app's Mileage screen and the
 * console's approval card wait for their board, design first). Every endpoint starts at the
 * `expenses` money gate (`expensesCaller`: `money_module_off` while the module is off), then the
 * capability flag `finance.mileageClaims` (off everywhere: `finance_mileage_off`; a flag that cannot
 * be read counts as off), before it reads or writes anything.
 *
 *   GET  /finance/mileage                     the academy's rate a km, the category and whether
 *                                             claims are open (expenses.submit)
 *   PUT  /finance/mileage                     set the rate (whole minor units, 0 = closed) and the
 *                                             category (expenses.manage); audited
 *   POST /finance/mileage/claims              claim a journey (expenses.submit at the branch)
 *   GET  /finance/mileage/claims/:expenseId   the journey behind a mileage expense (the claimant, or
 *                                             expenses.view in its branch)
 *
 * A claim is always the caller's own: the payee is the caller's own staff record (one of theirs when
 * they hold several), never a request's person, whatever the caller may view. The amount is worked
 * out here from the distance and the academy's rate in integer minor units (never sent by the
 * client, never a float) and becomes an ordinary staff reimbursement: approval (four-eyes: never the
 * claimant or the person reimbursed), payment and the ledger follow the expense rules. The places
 * are names (an academy venue's id when picked); the distance is one way in whole metres, never a
 * tracked route. Audit: `expense.submitted` (by `createExpense`) and `expense.mileage_claimed` with
 * the distance, the trip, the rate and the amount; `mileage_policy.set`.
 */

export const MILEAGE_FLAG = "finance.mileageClaims";

const KEYS = {
  rate: "finance.mileage.ratePerKmMinor",
  category: "finance.mileage.categoryId",
};

export interface MileagePolicyWire {
  /** Claims are open: the flag is on, a rate above 0 and a live category are set. */
  open: boolean;
  ratePerKmMinor: number;
  currency: string;
  categoryId: string | null;
  categoryName: string | null;
  distanceMinM: number;
  distanceMaxM: number;
  rateMaxMinor: number;
  canManage: boolean;
}

export interface MileageClaimWire {
  expenseId: string;
  fromLabel: string;
  toLabel: string;
  fromVenueId: string | null;
  toVenueId: string | null;
  /** One way, whole metres. */
  distanceM: number;
  returnTrip: boolean;
  ratePerKmMinor: number;
  amountMinor: number;
  createdAt: string;
}

const off = () =>
  coded.failedPrecondition(
    "finance_mileage_off",
    "Mileage claims aren't switched on for this academy",
  );

/** `finance_mileage_off` while `finance.mileageClaims` is off for the caller (fails closed). */
async function requireMileageOn(a: Caller): Promise<void> {
  const on = await config.capabilityFlag({ key: MILEAGE_FLAG }, { authData: a }).then(
    (r) => r.on,
    () => false,
  );
  if (!on) throw off();
}

/** The academy's mileage settings (defaults: rate 0, no category). */
async function loadPolicy(tenantId: string): Promise<{ rate: number; categoryId: string | null }> {
  const { entries } = await settings.tenantValuesInternal({ tenantId, prefix: "finance.mileage." });
  const v = (k: string) => entries.find((e) => e.key === k)?.value;
  const rate = checkMileageRate(v(KEYS.rate)) ?? 0;
  const cat = v(KEYS.category);
  return {
    rate,
    categoryId: typeof cat === "string" && tryFromPublicId("expenseCategory", cat) ? cat : null,
  };
}

const read = async <T>(a: Caller, fn: (em: EntityManager) => Promise<T>) =>
  withTenant(await getOrm(), a, fn);

async function policyWire(a: Caller, em: EntityManager): Promise<MileagePolicyWire> {
  const [p, d] = await Promise.all([loadPolicy(a.tenantID), loadDirectory()]);
  const cat = p.categoryId ? await em.findOne(CategoryRow, { id: p.categoryId }) : null;
  const live = cat !== null && !cat.archived;
  return {
    open: p.rate > 0 && live,
    ratePerKmMinor: p.rate,
    currency: d.currency,
    categoryId: p.categoryId,
    categoryName: cat?.name ?? null,
    distanceMinM: MILEAGE_DISTANCE_MIN_M,
    distanceMaxM: MILEAGE_DISTANCE_MAX_M,
    rateMaxMinor: MILEAGE_RATE_MAX_MINOR,
    canManage: can(a, "expenses.manage", null),
  };
}

const claimWire = (m: ExpenseMileage): MileageClaimWire => ({
  expenseId: m.expenseId,
  fromLabel: m.fromLabel,
  toLabel: m.toLabel,
  fromVenueId: m.fromVenueId ?? null,
  toVenueId: m.toVenueId ?? null,
  distanceM: m.distanceM,
  returnTrip: m.returnTrip,
  ratePerKmMinor: m.ratePerKmMinor,
  amountMinor: m.amountMinor,
  createdAt: m.createdAt.toISOString(),
});

// --- the academy's rate -----------------------------------------------------------------------

/** `GET /finance/mileage` */
export const mileagePolicy = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/finance/mileage" },
  async (): Promise<MileagePolicyWire> =>
    guard(async () => {
      const a = await expensesCaller();
      await requireMileageOn(a);
      requirePermission(a, "expenses.submit", null);
      return read(a, (em) => policyWire(a, em));
    }),
);

/** `PUT /finance/mileage` — the rate a km and the category (expenses.manage). */
export const setMileagePolicy = api(
  { expose: true, sensitive: true, auth: true, method: "PUT", path: "/finance/mileage" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    /** Whole minor units a km, 0 (closed) to 100,000. */
    ratePerKmMinor: number;
    /** The expense category claims are booked to (`exc_…`), or null. */
    categoryId: string | null;
  }): Promise<MileagePolicyWire> =>
    guard(async () => {
      const a = await expensesCaller();
      await requireMileageOn(a);
      requirePermission(a, "expenses.manage", null);
      const rate = checkMileageRate(req.ratePerKmMinor);
      if (rate === undefined)
        throw coded.invalidArgument(
          "finance_mileage_invalid",
          `The rate a km is whole minor units from 0 to ${MILEAGE_RATE_MAX_MINOR}`,
        );
      const categoryId = req.categoryId;
      if (categoryId !== null && !tryFromPublicId("expenseCategory", categoryId))
        throw coded.invalidArgument("finance_unknown_category", "Unknown category");
      return writeOp(
        a,
        { op: "setMileagePolicy", key: req.idempotencyKey, request: req },
        async (tx) => {
          if (categoryId !== null) {
            const cat = await tx.em.findOne(CategoryRow, { id: categoryId, archived: false });
            if (!cat) throw coded.invalidArgument("finance_unknown_category", "Unknown category");
          }
          const before = await loadPolicy(a.tenantID);
          await settings.importLegacyOverrides({
            rows: [
              { layer: "tenant", tenantId: a.tenantID, key: KEYS.rate, value: rate },
              {
                layer: "tenant",
                tenantId: a.tenantID,
                key: KEYS.category,
                value: categoryId ?? "",
              },
            ],
            actor: a.userID,
          });
          await tx.audit({
            action: "mileage_policy.set",
            scopePath: a.grantedPaths[0]?.split(".")[0] ?? "",
            target: { type: "settings", id: "finance.mileage", label: "Mileage" },
            changes: [
              { field: "ratePerKmMinor", before: before.rate, after: rate, class: "public" },
              {
                field: "categoryId",
                before: before.categoryId,
                after: categoryId,
                class: "internal",
              },
            ],
          });
          return policyWire(a, tx.em);
        },
      );
    }),
);

// --- claim a journey --------------------------------------------------------------------------

interface Place {
  /** The place's name as the claimant knows it. */
  label: string;
  /** An academy venue (`res_…`) when one was picked. */
  venueId?: string | null;
}

interface SubmitMileageRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  /** The branch (cost centre, `scp_…`) the journey belongs to. */
  branchScopeId: string;
  /** One of the caller's own staff records (`stf_…`) when they hold several; default: their only one. */
  staffId?: string | null;
  from: Place;
  to: Place;
  /** One way, whole metres (100 to 2,000,000). */
  distanceM: number;
  returnTrip: boolean;
  /** The day of the journey (YYYY-MM-DD), within the last year. */
  incurredOn: string;
  /** Why: the match, the event (3 to 200 characters). */
  purpose: string;
}

const PROBLEM: Record<MileageProblem, string> = {
  from: "Name where the journey started",
  to: "Name where the journey ended",
  same_place: "The journey starts and ends at the same place",
  distance: `The distance is whole metres from ${MILEAGE_DISTANCE_MIN_M} to ${MILEAGE_DISTANCE_MAX_M}`,
  trip: "Say whether it was there and back",
  date: "The day is a date (YYYY-MM-DD)",
  future: "The day can't be in the future",
  too_old: "A journey is claimed within a year",
  purpose: "Say what the journey was for (3 to 200 characters)",
};

const venueRef = (v: string | null | undefined): string | null => {
  if (v === undefined || v === null) return null;
  if (!tryFromPublicId("resource", v))
    throw coded.invalidArgument("finance_mileage_invalid", "Pick a venue of the academy");
  return v;
};

/** `POST /finance/mileage/claims` */
export const submitMileageClaim = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/finance/mileage/claims" },
  async (
    req: SubmitMileageRequest,
  ): Promise<{ expense: ExpenseViewWire; mileage: MileageClaimWire }> =>
    guard(async () => {
      const a = await expensesCaller();
      await requireMileageOn(a);
      if (!tryFromPublicId("scope", req.branchScopeId))
        throw coded.invalidArgument("finance_api_invalid_input", "Pick the branch");
      const scope = await tenancy.resolveScope({ scopeId: req.branchScopeId });
      requirePermission(a, "expenses.submit", scope.path);
      const fromVenueId = venueRef(req.from?.venueId);
      const toVenueId = venueRef(req.to?.venueId);
      // The payee is the caller's own staff record, never a request's person.
      const d = await loadDirectory();
      const own = d.staff.filter((s) => s.userId !== null && s.userId === a.userID);
      const wanted = req.staffId ?? null;
      const payee =
        wanted === null
          ? own.length === 1
            ? own[0]
            : undefined
          : own.find((s) => s.id === wanted);
      if (!payee)
        throw coded.permissionDenied(
          "finance_claim_for_yourself_only",
          own.length === 0
            ? "You have no staff record to claim mileage for"
            : "You can only claim mileage for yourself",
        );
      const policy = await loadPolicy(a.tenantID);
      if (policy.rate <= 0 || policy.categoryId === null)
        throw coded.failedPrecondition(
          "finance_mileage_rate_unset",
          "Your academy hasn't set its mileage rate yet",
        );
      const categoryId = policy.categoryId;
      const id = await writeOp(
        a,
        { op: "submitMileageClaim", key: req.idempotencyKey, request: req },
        async (tx) => {
          const v = checkMileageClaim(
            {
              fromLabel: req.from?.label,
              toLabel: req.to?.label,
              distanceM: req.distanceM,
              returnTrip: req.returnTrip,
              incurredOn: req.incurredOn,
              purpose: req.purpose,
            },
            tx.today,
          );
          if (!v.ok) throw coded.invalidArgument("finance_mileage_invalid", PROBLEM[v.problem]);
          const j = v.journey;
          const cat = await tx.em.findOne(CategoryRow, { id: categoryId, archived: false });
          if (!cat)
            throw coded.failedPrecondition(
              "finance_mileage_rate_unset",
              "Your academy's mileage category is no longer available",
            );
          const amountMinor = mileageAmountMinor(j.distanceM, j.returnTrip, policy.rate);
          if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0)
            throw coded.invalidArgument("finance_mileage_invalid", PROBLEM.distance);
          const e = await createExpense(tx, {
            scope: { id: scope.id, path: scope.path },
            category: cat,
            payee: { kind: "staff", staffId: payee.id, userId: a.userID },
            description: j.purpose,
            incurredOn: j.incurredOn,
            currency: d.currency,
            totalMinor: amountMinor,
            vatRateBps: 0,
            receipt: null,
            taxInvoice: false,
            submittedBy: a.userID,
            submittedAt: tx.now,
          });
          tx.em.create(ExpenseMileageRow, {
            expenseId: e.id,
            tenantId: a.tenantID,
            fromLabel: j.fromLabel,
            toLabel: j.toLabel,
            fromVenueId,
            toVenueId,
            distanceM: j.distanceM,
            returnTrip: j.returnTrip,
            ratePerKmMinor: policy.rate,
            amountMinor,
            createdAt: tx.now,
          });
          await tx.em.flush();
          await tx.audit({
            action: "expense.mileage_claimed",
            scopePath: e.scopePath,
            target: { type: "expense", id: e.id, label: e.number },
            changes: [
              { field: "distanceM", after: j.distanceM, class: "internal" },
              { field: "returnTrip", after: j.returnTrip, class: "internal" },
              { field: "ratePerKmMinor", after: policy.rate, class: "public" },
              { field: "totalMinor", after: amountMinor, class: "public" },
            ],
          });
          return e.id;
        },
      );
      const out = await read(a, async (em) => ({
        e: await em.findOne(ExpenseRow, { id }),
        m: await em.findOne(ExpenseMileageRow, { expenseId: id }),
      }));
      if (!out.e || !out.m)
        throw coded.notFound("finance_mileage_claim_not_found", "mileage claim not found");
      await announce(
        recordChanged.publish(
          recordChange(a.tenantID, out.e.scopePath, "expense", out.e.id, "create"),
        ),
      );
      const [view] = await presentExpenses(a, [out.e]);
      if (!view) throw coded.notFound("finance_mileage_claim_not_found", "mileage claim not found");
      if (out.e.status === "submitted") await notifyApprovers(out.e, view.overThreshold);
      return { expense: view, mileage: claimWire(out.m) };
    }),
);

/** `GET /finance/mileage/claims/:expenseId` — the claimant, or expenses.view within its branch. */
export const mileageClaim = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/finance/mileage/claims/:expenseId",
  },
  async (req: { expenseId: string }): Promise<MileageClaimWire> =>
    guard(async () => {
      const a = await expensesCaller();
      await requireMileageOn(a);
      const all = can(a, "expenses.view", null);
      if (!all) requirePermission(a, "expenses.submit", null);
      const notFound = () =>
        coded.notFound("finance_mileage_claim_not_found", "mileage claim not found");
      if (!tryFromPublicId("expense", req.expenseId)) throw notFound();
      const orm = await getOrm();
      // With expenses.view the read runs inside the caller's granted scopes; otherwise own claims only.
      const e = all
        ? await withScope(orm, a, (em) => em.findOne(ExpenseRow, { id: req.expenseId }))
        : await withTenant(orm, a, (em) =>
            em.findOne(ExpenseRow, { id: req.expenseId, submittedBy: a.userID }),
          );
      if (!e) throw notFound();
      const m = await read(a, (em) => em.findOne(ExpenseMileageRow, { expenseId: e.id }));
      if (!m) throw notFound();
      return claimWire(m);
    }),
);
