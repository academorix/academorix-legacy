import { fromPublicId, toPublicId } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header } from "encore.dev/api";

import { coded, guard } from "../../../../../../platform/service-kit/errors";
import { schoolAccount, schoolStaff, type SchoolAccount } from "./api-schools";
import { issueInvoice, money, type IssueLine } from "../../billing/functions/billing.function";
import { resolveIssuer, type Issuer } from "../services/issuer.service";
import { invoicePayments } from "../services/ledger.service";
import { loadNames } from "../services/names.service";
import { tenantRoot, userActor, writeOp, type Tx } from "../services/op.service";
import { assertMayRaiseInvoice } from "../functions/raise-while-paused.function";
import {
  addressLine,
  isIsoDay,
  MAX_CHARGE_MINOR,
  poProblem,
  sharesOn,
  splitCharge,
  type ChargeSplit,
  type DatedShare,
  type PoProblem,
  type PurchaseOrderState,
} from "./school-split";
import { loadSettings } from "../../settings/functions/settings.function";
import { me, read, staff, type Caller } from "../services/shared.service";
import { ensureWalkInPayer } from "./walk-in.action";
import type {
  SchoolInvoiceWire,
  SchoolSplitAthleteWire,
  SchoolSplitQuoteWire,
  SchoolSplitResultWire,
} from "../functions/wire.function";

/*
 * School invoices and split charges (ACA-783, P33 / R1-67 "Schools that pay", slice 2).
 *
 * A school invoice is an ordinary invoice: numbered, taxed by the issuing branch's regime, posted
 * to the ledger, a ZATCA document in KSA, payable through a pay link or a recorded transfer, and
 * voidable, with every existing invoice action. Like a guest invoice (V21) it is billed to the
 * academy's walk-in payer (a school is not an identity user; dunning, reminders and late fees skip
 * that payer), and its snapshot names the SCHOOL as the buyer: legal name, tax number and address.
 * A KSA school with a Saudi VAT number and an address gets a standard (B2B, cleared) tax invoice.
 *
 *   schoolInvoices         an account's invoices with what is still due on each
 *   issueSchoolInvoice     lines typed for the school, optionally drawing down a purchase order
 *   quoteSchoolSplit       how a charge divides between the schools' shares and each family
 *   issueSchoolSplitCharge the same charge issued: one invoice per account with a line per
 *                          athlete, and a family invoice per athlete for the rest
 *
 * Purchase orders are a hard cap (owner question answered by the recommendation, README): the
 * invoice total, VAT included, plus what the order already drew may reach the limit, never pass
 * it; a closed order or one outside its dates is refused. What an order drew is derived from its
 * invoices that are not void, so voiding an invoice gives the amount back.
 *
 * `finance.manage` at the academy root (as every school billing endpoint) and at the issuing
 * branch; writes carry an Idempotency-Key. Audit: ids, counts and amounts, never the contact.
 * Money is integer minor units; the split is pure maths in `school-split.ts`.
 */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

const T = "NULLIF(current_setting('app.tenant_id', true), '')::uuid";
const MAX_LINES = 50;
const MAX_SPLIT_ATHLETES = 100;

const addDays = (d: string, n: number) =>
  new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

const pgArray = (ids: readonly string[]) => `{${ids.join(",")}}`;

// --- reads ---------------------------------------------------------------------------------------

interface SchoolInvoiceRow {
  invoice_id: string;
  number: string;
  kind: "direct" | "split";
  status: string;
  issued_on: string;
  due_on: string;
  total_minor: string;
  currency: string;
  purchase_order_id: string | null;
  purchase_order_number: string | null;
  athlete_count: string;
}

const SCHOOL_INVOICE_SELECT = `si.invoice_id::text AS invoice_id, i.number, si.kind, i.status,
  i.issued_on::text AS issued_on, i.due_on::text AS due_on, i.total_minor::text AS total_minor,
  i.currency, si.purchase_order_id::text AS purchase_order_id, p.number AS purchase_order_number,
  (SELECT count(*) FROM school_invoice_shares s
    WHERE s.school_invoice_id = si.invoice_id AND s.tenant_id = ${T})::text AS athlete_count
  FROM school_invoices si
  JOIN invoices i ON i.id = si.invoice_id AND i.tenant_id = ${T}
  LEFT JOIN purchase_orders p ON p.id = si.purchase_order_id AND p.tenant_id = ${T}`;

async function schoolInvoiceWires(
  em: EntityManager,
  rows: readonly SchoolInvoiceRow[],
): Promise<SchoolInvoiceWire[]> {
  return Promise.all(
    rows.map(async (r) => {
      const invoiceId = toPublicId("invoice", r.invoice_id);
      const total = Number(r.total_minor);
      const due =
        r.status === "void"
          ? 0
          : Math.max(0, total - (await invoicePayments(em, invoiceId)).settled);
      return {
        invoiceId,
        number: r.number,
        kind: r.kind,
        status: r.status,
        issuedOn: r.issued_on,
        dueOn: r.due_on,
        total: money(total, r.currency),
        amountDue: money(due, r.currency),
        purchaseOrderId: r.purchase_order_id
          ? toPublicId("purchaseOrder", r.purchase_order_id)
          : null,
        purchaseOrderNumber: r.purchase_order_number,
        athleteCount: Number(r.athlete_count),
      };
    }),
  );
}

/** `GET /commerce/admin/billing-accounts/:id/invoices` — an account's invoices, newest first. */
export const schoolInvoices = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/commerce/admin/billing-accounts/:id/invoices",
  },
  async (req: {
    id: string;
  }): Promise<{
    invoices: SchoolInvoiceWire[];
    outstanding: { amountMinor: number; currency: string };
  }> =>
    guard(async () => {
      const a = me();
      schoolStaff(a);
      const uuid = fromPublicId("billingAccount", req.id);
      return read(a, async (em) => {
        const account = await schoolAccount(em, uuid);
        const rows = await em.execute<SchoolInvoiceRow[]>(
          `SELECT ${SCHOOL_INVOICE_SELECT}
            WHERE si.account_id = ?::uuid AND si.tenant_id = ${T}
            ORDER BY i.issued_on DESC, i.number DESC
            LIMIT 500`,
          [uuid],
        );
        const invoices = await schoolInvoiceWires(em, rows);
        const owed = invoices
          .filter((x) => x.amountDue.currency === account.currency)
          .reduce((sum, x) => sum + x.amountDue.amountMinor, 0);
        return { invoices, outstanding: money(owed, account.currency) };
      });
    }),
);

// --- shared write steps ---------------------------------------------------------------------------

interface PurchaseOrderLock extends PurchaseOrderState {
  uuid: string;
  number: string;
}

/** Lock one of the account's purchase orders and read what its invoices already drew. */
async function lockPurchaseOrder(
  em: EntityManager,
  accountUuid: string,
  poUuid: string,
): Promise<PurchaseOrderLock> {
  const [row] = await em.execute<
    {
      number: string;
      status: "open" | "closed";
      valid_from: string;
      valid_to: string | null;
      cap_minor: string | null;
    }[]
  >(
    `SELECT number, status, valid_from::text AS valid_from, valid_to::text AS valid_to,
            cap_minor::text AS cap_minor
       FROM purchase_orders
      WHERE id = ?::uuid AND account_id = ?::uuid AND tenant_id = ${T}
      FOR UPDATE`,
    [poUuid, accountUuid],
  );
  if (!row) throw coded.notFound("commerce_purchase_order_not_found", "purchase order not found");
  const [drawn] = await em.execute<{ n: string }[]>(
    `SELECT COALESCE(sum(i.total_minor), 0)::text AS n
       FROM school_invoices si
       JOIN invoices i ON i.id = si.invoice_id AND i.tenant_id = ${T}
      WHERE si.purchase_order_id = ?::uuid AND si.tenant_id = ${T} AND i.status <> 'void'`,
    [poUuid],
  );
  return {
    uuid: poUuid,
    number: row.number,
    status: row.status,
    validFrom: row.valid_from,
    validTo: row.valid_to,
    capMinor: row.cap_minor === null ? null : Number(row.cap_minor),
    drawnMinor: Number(drawn?.n ?? 0),
  };
}

function refusePo(problem: PoProblem): never {
  switch (problem) {
    case "closed":
      throw coded.failedPrecondition(
        "commerce_purchase_order_closed",
        "This purchase order is closed. Choose an open one or none",
      );
    case "not_yet_valid":
      throw coded.failedPrecondition(
        "commerce_purchase_order_not_valid_on_day",
        "This purchase order does not start until later. Choose another one or none",
      );
    case "expired":
      throw coded.failedPrecondition(
        "commerce_purchase_order_not_valid_on_day",
        "This purchase order has ended. Choose another one or none",
      );
    case "over_cap":
      throw coded.failedPrecondition(
        "commerce_purchase_order_cap_exceeded",
        "This invoice would take the purchase order past its limit. Lower the amount, raise the limit or choose another order",
      );
  }
}

/** The school as the buyer of its invoices: snapshot fields and the ZATCA party. */
function buyerOf(account: SchoolAccount) {
  return {
    address: account.address ? addressLine(account.address) : null,
    taxNumber: account.taxNumber,
    zatca: {
      name: account.legalName,
      vatNumber: account.taxNumber,
      crNumber: null,
      address: account.address,
    },
  };
}

/** Issue one invoice to the school and record the link (and the purchase order it draws on). */
async function issueToSchool(
  tx: Tx,
  input: {
    account: SchoolAccount;
    issuer: Issuer & { scopeId: string };
    lines: IssueLine[];
    notes: string | null;
    po: PurchaseOrderLock | null;
    kind: "direct" | "split";
  },
): Promise<{ id: string; number: string; totalMinor: number }> {
  const { em } = tx;
  const inv = await issueInvoice(tx, {
    issuer: input.issuer,
    scopeId: input.issuer.scopeId,
    payerUserId: await ensureWalkInPayer(em),
    athleteId: null,
    membershipId: null,
    orderId: null,
    settings: await loadSettings(em),
    dueOn: addDays(tx.today, input.account.termsDays),
    currency: input.account.currency,
    notes: input.notes,
    lines: input.lines,
    taxEntry: "net",
    payerName: input.account.legalName,
    buyer: buyerOf(input.account),
  });
  if (input.po) {
    const problem = poProblem(input.po, inv.issuedOn, inv.totalMinor);
    // The whole write rolls back: no number, posting or document is kept.
    if (problem) refusePo(problem);
    input.po.drawnMinor += inv.totalMinor;
  }
  await em.execute(
    `INSERT INTO school_invoices (invoice_id, tenant_id, account_id, purchase_order_id, kind, created_at)
     VALUES (?::uuid, ${T}, ?::uuid, ?::uuid, ?, ?)`,
    [
      fromPublicId("invoice", inv.id),
      input.account.uuid,
      input.po?.uuid ?? null,
      input.kind,
      tx.now.toISOString(),
    ],
  );
  await tx.audit({
    action: "school_invoice.issued",
    scopePath: await tenantRoot(tx),
    target: {
      type: "invoice",
      id: inv.id,
      label: inv.number,
      parent: { type: "billing_account", id: input.account.id },
    },
    changes: [
      { field: "kind", after: input.kind, class: "public" },
      { field: "total", after: inv.totalMinor, class: "public" },
      { field: "lines", after: input.lines.length, class: "public" },
      {
        field: "purchaseOrder",
        after: input.po ? toPublicId("purchaseOrder", input.po.uuid) : null,
        class: "public",
      },
    ],
    dedupeKey: `school_invoice.issued:${inv.id}`,
  });
  return { id: inv.id, number: inv.number, totalMinor: inv.totalMinor };
}

/** The issuing branch for a school invoice, in the account's currency, with finance there. */
async function schoolIssuer(
  a: Caller,
  scopeId: string,
  currency: string,
): Promise<Issuer & { scopeId: string }> {
  fromPublicId("scope", scopeId);
  const issuer = await resolveIssuer(userActor(a), scopeId, currency);
  staff(a, "finance.manage", issuer.scopePath);
  if (issuer.currency !== currency)
    throw coded.failedPrecondition(
      "commerce_school_invoice_currency_mismatch",
      `This school is billed in ${currency} but that branch invoices in ${issuer.currency}. Choose a branch that invoices in ${currency}`,
    );
  return issuer;
}

// --- direct school invoice ------------------------------------------------------------------------

interface SchoolInvoiceLineInput {
  /** What is charged, at most 200 characters. */
  description: string;
  /** A whole number from 1 to 1000. */
  quantity: number;
  /** The unit price BEFORE VAT, integer minor units above zero. */
  unitMinor: number;
}

interface IssueSchoolInvoiceRequest extends Idem {
  /** The account (path). */
  id: string;
  /** The branch that issues it (its invoicing entity, VAT and numbering). */
  scopeId: string;
  lines: SchoolInvoiceLineInput[];
  /** One of the account's open purchase orders to draw down; absent: none. */
  purchaseOrderId?: string | null;
  /** A note printed on the invoice, at most 1000 characters. */
  notes?: string | null;
}

function checkLines(lines: readonly SchoolInvoiceLineInput[]): IssueLine[] {
  const bad = (message: string) =>
    coded.invalidArgument("commerce_school_invoice_input_invalid", message);
  if (!Array.isArray(lines) || lines.length < 1 || lines.length > MAX_LINES)
    throw bad(`A school invoice has 1 to ${MAX_LINES} lines`);
  return lines.map((l) => {
    const description = (l.description ?? "").trim();
    if (!description || description.length > 200)
      throw bad("Describe each line (at most 200 characters)");
    if (!Number.isSafeInteger(l.quantity) || l.quantity < 1 || l.quantity > 1000)
      throw bad("A quantity is a whole number from 1 to 1000");
    if (!Number.isSafeInteger(l.unitMinor) || l.unitMinor <= 0 || l.unitMinor > MAX_CHARGE_MINOR)
      throw bad("A price is a whole number of minor units above zero");
    return { description, quantity: l.quantity, unitMinor: l.unitMinor, discountMinor: 0 };
  });
}

/**
 * `POST /commerce/admin/billing-accounts/:id/invoices` — issue an invoice to the school: lines
 * before VAT, due after the account's payment terms, optionally drawing down a purchase order.
 */
export const issueSchoolInvoice = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/commerce/admin/billing-accounts/:id/invoices",
    tags: ["financial", "read-only-exempt"],
  },
  async (req: IssueSchoolInvoiceRequest): Promise<SchoolInvoiceWire> =>
    guard(async () => {
      const a = me();
      schoolStaff(a);
      await assertMayRaiseInvoice(a);
      const accountUuid = fromPublicId("billingAccount", req.id);
      const lines = checkLines(req.lines);
      const notes = (req.notes ?? "").trim() || null;
      if (notes && notes.length > 1000)
        throw coded.invalidArgument("commerce_school_invoice_input_invalid", "Notes are too long");
      const poUuid = req.purchaseOrderId
        ? fromPublicId("purchaseOrder", req.purchaseOrderId)
        : null;
      const account = await read(a, (em) => schoolAccount(em, accountUuid));
      const issuer = await schoolIssuer(a, req.scopeId, account.currency);

      const issued = await writeOp(
        userActor(a),
        { op: "issueSchoolInvoice", key: req.idempotencyKey, request: req },
        async (tx) => {
          const locked = await schoolAccount(tx.em, accountUuid, true);
          if (locked.status === "archived")
            throw coded.failedPrecondition(
              "commerce_billing_account_archived",
              "This account is archived. Make it active before invoicing it",
            );
          const po = poUuid ? await lockPurchaseOrder(tx.em, accountUuid, poUuid) : null;
          const inv = await issueToSchool(tx, {
            account: locked,
            issuer,
            lines,
            notes,
            po,
            kind: "direct",
          });
          return { id: inv.id };
        },
      );
      return read(a, async (em) => {
        const rows = await em.execute<SchoolInvoiceRow[]>(
          `SELECT ${SCHOOL_INVOICE_SELECT} WHERE si.invoice_id = ?::uuid AND si.tenant_id = ${T}`,
          [fromPublicId("invoice", issued.id)],
        );
        const [wire] = await schoolInvoiceWires(em, rows);
        if (!wire) throw coded.notFound("commerce_invoice_not_found", "invoice not found");
        return wire;
      });
    }),
);

// --- split charges --------------------------------------------------------------------------------

interface SplitAthleteInput {
  athleteId: string;
  /** Who pays the family's part; absent: the athlete's membership payer, else the registered one. */
  payerUserId?: string | null;
}

interface SplitChargeInput {
  /** What is charged (a term fee, a camp), at most 200 characters; on every invoice it makes. */
  description: string;
  /** The charge per athlete BEFORE VAT, integer minor units above zero. */
  amountMinor: number;
  /** The currency of the charge; every account and issuing branch must use it. */
  currency: string;
  athletes: SplitAthleteInput[];
  /** The day whose shares apply, `YYYY-MM-DD`; absent: today. */
  onDay?: string | null;
}

interface CheckedSplit {
  description: string;
  amountMinor: number;
  currency: string;
  day: string;
  athletes: { athleteId: string; payerUserId: string | null }[];
}

function checkSplitInput(req: SplitChargeInput, today: string): CheckedSplit {
  const bad = (message: string) =>
    coded.invalidArgument("commerce_school_split_input_invalid", message);
  const description = (req.description ?? "").trim();
  if (!description || description.length > 200)
    throw bad("Describe the charge (at most 200 characters)");
  if (
    !Number.isSafeInteger(req.amountMinor) ||
    req.amountMinor <= 0 ||
    req.amountMinor > MAX_CHARGE_MINOR
  )
    throw bad("The amount is a whole number of minor units above zero");
  const currency = (req.currency ?? "").trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) throw bad("The currency is three letters, for example AED");
  const day = req.onDay ?? today;
  if (!isIsoDay(day)) throw bad("Give the day as YYYY-MM-DD, or leave it empty");
  if (
    !Array.isArray(req.athletes) ||
    !req.athletes.length ||
    req.athletes.length > MAX_SPLIT_ATHLETES
  )
    throw bad(`Choose 1 to ${MAX_SPLIT_ATHLETES} athletes`);
  const seen = new Set<string>();
  const athletes = req.athletes.map((x) => {
    fromPublicId("athlete", x.athleteId);
    if (x.payerUserId) fromPublicId("user", x.payerUserId);
    if (seen.has(x.athleteId)) throw bad("Each athlete is listed once");
    seen.add(x.athleteId);
    return { athleteId: x.athleteId, payerUserId: x.payerUserId ?? null };
  });
  return { description, amountMinor: req.amountMinor, currency, day, athletes };
}

interface AthletePlan {
  athleteId: string;
  athleteName: string;
  scopeId: string;
  payerUserId: string | null;
  split: ChargeSplit;
}

/**
 * Who each athlete is (name, branch, payer) and how the charge divides on the day, read inside the
 * caller's academy. Only ACTIVE accounts take a share; an archived school no longer pays.
 */
async function planSplit(
  em: EntityManager,
  input: CheckedSplit,
): Promise<{ plans: AthletePlan[]; accounts: Map<string, { name: string; currency: string }> }> {
  const ids = input.athletes.map((x) => x.athleteId);
  const names = await loadNames(ids, []);
  const uuids = ids.map((id) => fromPublicId("athlete", id));
  const memberships = await em.execute<
    { athlete_id: string; payer_user_id: string; scope_id: string }[]
  >(
    `SELECT DISTINCT ON (athlete_id) athlete_id::text AS athlete_id,
            payer_user_id::text AS payer_user_id, scope_id::text AS scope_id
       FROM memberships
      WHERE tenant_id = ${T} AND athlete_id = ANY(?::uuid[]) AND status <> 'cancelled'
      ORDER BY athlete_id, created_at DESC`,
    [pgArray(uuids)],
  );
  const shareRows = await em.execute<
    {
      account_id: string;
      athlete_id: string;
      split_kind: "percent" | "fixed_minor";
      split_value: number;
      valid_from: string;
      valid_to: string | null;
      legal_name: string;
      currency: string;
    }[]
  >(
    `SELECT b.account_id::text AS account_id, b.athlete_id::text AS athlete_id, b.split_kind,
            b.split_value, b.valid_from::text AS valid_from, b.valid_to::text AS valid_to,
            a.legal_name, a.currency
       FROM billing_account_athletes b
       JOIN billing_accounts a ON a.id = b.account_id AND a.tenant_id = ${T}
      WHERE b.tenant_id = ${T} AND b.athlete_id = ANY(?::uuid[]) AND a.status = 'active'`,
    [pgArray(uuids)],
  );
  const accounts = new Map<string, { name: string; currency: string }>();
  for (const r of shareRows)
    accounts.set(toPublicId("billingAccount", r.account_id), {
      name: r.legal_name,
      currency: r.currency,
    });
  const plans = input.athletes.map((x): AthletePlan => {
    const athlete = names.athlete(x.athleteId);
    if (!athlete)
      throw coded.notFound(
        "commerce_billing_account_athlete_unknown",
        "An athlete is not in your academy. Reload the list and choose again",
      );
    const uuid = fromPublicId("athlete", x.athleteId);
    const m = memberships.find((r) => r.athlete_id === uuid);
    const rows: DatedShare[] = shareRows
      .filter((r) => r.athlete_id === uuid)
      .map((r) => ({
        accountId: toPublicId("billingAccount", r.account_id),
        splitKind: r.split_kind,
        splitValue: Number(r.split_value),
        validFrom: r.valid_from,
        validTo: r.valid_to,
      }));
    return {
      athleteId: x.athleteId,
      athleteName: athlete.name,
      scopeId: m ? toPublicId("scope", m.scope_id) : athlete.scopeId,
      payerUserId:
        x.payerUserId ??
        (m ? toPublicId("user", m.payer_user_id) : null) ??
        athlete.payerUserId ??
        null,
      split: splitCharge(input.amountMinor, sharesOn(rows, input.day)),
    };
  });
  return { plans, accounts };
}

function quoteOf(
  input: CheckedSplit,
  plans: readonly AthletePlan[],
  accounts: Map<string, { name: string; currency: string }>,
): SchoolSplitQuoteWire {
  const c = input.currency;
  const nameOf = (id: string) => accounts.get(id)?.name ?? "";
  const athletes: SchoolSplitAthleteWire[] = plans.map((p) => ({
    athleteId: p.athleteId,
    athleteName: p.athleteName,
    charge: money(input.amountMinor, c),
    shares: p.split.shares.map((s) => ({
      accountId: s.accountId,
      accountName: nameOf(s.accountId),
      splitKind: s.splitKind,
      splitValue: s.splitValue,
      share: money(s.shareMinor, c),
    })),
    family: money(p.split.familyMinor, c),
    payerKnown: p.split.familyMinor === 0 || p.payerUserId !== null,
  }));
  const totals = new Map<string, { athletes: number; minor: number }>();
  for (const p of plans)
    for (const s of p.split.shares) {
      const t = totals.get(s.accountId) ?? { athletes: 0, minor: 0 };
      totals.set(s.accountId, { athletes: t.athletes + 1, minor: t.minor + s.shareMinor });
    }
  return {
    athletes,
    accounts: [...totals.entries()].map(([accountId, t]) => ({
      accountId,
      accountName: nameOf(accountId),
      athleteCount: t.athletes,
      total: money(t.minor, c),
    })),
    family: money(
      plans.reduce((sum, p) => sum + p.split.familyMinor, 0),
      c,
    ),
  };
}

/**
 * `POST /commerce/admin/school-split/quote` — how a charge would divide on the day: per athlete the
 * share of each school (percent first, then fixed amounts, capped at what is left) and the family's
 * part, per account the total. Amounts are before VAT. Reads only; nothing is issued.
 */
export const quoteSchoolSplit = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/commerce/admin/school-split/quote",
  },
  async (req: SplitChargeInput): Promise<SchoolSplitQuoteWire> =>
    guard(async () => {
      const a = me();
      schoolStaff(a);
      const input = checkSplitInput(req, new Date().toISOString().slice(0, 10));
      return read(a, async (em) => {
        const { plans, accounts } = await planSplit(em, input);
        return quoteOf(input, plans, accounts);
      });
    }),
);

interface SplitChargeRequest extends Idem, SplitChargeInput {
  /** The branch that issues the SCHOOL invoices; each family invoice is issued at its athlete's. */
  scopeId: string;
  /** When the families' invoices fall due, `YYYY-MM-DD` (today or later); absent: the branch default. */
  familyDueOn?: string | null;
  /** A purchase order to draw down per account (`accountId`, `purchaseOrderId`); absent: none. */
  purchaseOrders?: { accountId: string; purchaseOrderId: string }[];
}

/**
 * `POST /commerce/admin/school-split` — issue a split charge: for every account with a share, ONE
 * invoice with a line per athlete it pays for (its share, before VAT); for every athlete whose
 * family still owes a part, a family invoice to their payer. All of it in one transaction: a
 * purchase order past its limit, a missing payer or a currency that does not match issues nothing.
 */
export const issueSchoolSplitCharge = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/commerce/admin/school-split",
    tags: ["financial", "read-only-exempt"],
  },
  async (req: SplitChargeRequest): Promise<SchoolSplitResultWire> =>
    guard(async () => {
      const a = me();
      schoolStaff(a);
      await assertMayRaiseInvoice(a);
      const input = checkSplitInput(req, new Date().toISOString().slice(0, 10));
      const familyDueOn = req.familyDueOn ?? null;
      if (
        familyDueOn !== null &&
        (!isIsoDay(familyDueOn) || familyDueOn < new Date().toISOString().slice(0, 10))
      )
        throw coded.invalidArgument(
          "commerce_school_split_input_invalid",
          "The families' due date is today or later (YYYY-MM-DD), or empty",
        );
      const poByAccount = new Map<string, string>();
      for (const p of req.purchaseOrders ?? []) {
        fromPublicId("billingAccount", p.accountId);
        poByAccount.set(p.accountId, fromPublicId("purchaseOrder", p.purchaseOrderId));
      }

      // Read and resolve outside the transaction (network calls): the plan, then every issuer.
      const first = await read(a, (em) => planSplit(em, input));
      for (const p of first.plans)
        if (p.split.familyMinor > 0 && !p.payerUserId)
          throw coded.invalidArgument(
            "commerce_choose_who_pays_this_invoice",
            `Choose who pays the family's part for ${p.athleteName}`,
          );
      const schoolIssuerFor = first.plans.some((p) => p.split.shares.length)
        ? await schoolIssuer(a, req.scopeId, input.currency)
        : null;
      const familyIssuers = new Map<string, Issuer & { scopeId: string }>();
      for (const p of first.plans) {
        if (p.split.familyMinor <= 0 || familyIssuers.has(p.scopeId)) continue;
        const issuer = await resolveIssuer(userActor(a), p.scopeId, input.currency);
        staff(a, "finance.manage", issuer.scopePath);
        if (issuer.currency !== input.currency)
          throw coded.failedPrecondition(
            "commerce_school_invoice_currency_mismatch",
            `${p.athleteName}'s branch invoices in ${issuer.currency}, not ${input.currency}`,
          );
        familyIssuers.set(p.scopeId, issuer);
      }

      return writeOp(
        userActor(a),
        { op: "issueSchoolSplitCharge", key: req.idempotencyKey, request: req },
        async (tx): Promise<SchoolSplitResultWire> => {
          const { em } = tx;
          // One writer per athlete (as attaching a share), so the shares cannot change mid-split.
          for (const id of input.athletes.map((x) => x.athleteId).sort())
            await em.execute(`SELECT pg_advisory_xact_lock(hashtextextended(?, 0))`, [
              `${tx.tenantID}|school-split|${fromPublicId("athlete", id)}`,
            ]);
          const { plans } = await planSplit(em, input);
          // The plan under the locks must be the one the issuers were resolved for.
          if (JSON.stringify(plans) !== JSON.stringify(first.plans))
            throw coded.aborted(
              "commerce_school_split_changed",
              "A share changed while this charge was being issued. Look at the split again and retry",
            );
          const settings = await loadSettings(em);
          const out: SchoolSplitResultWire = { schoolInvoices: [], familyInvoices: [] };
          const familyOf = new Map<string, string>();

          for (const p of plans) {
            if (p.split.familyMinor <= 0 || !p.payerUserId) continue;
            const issuer = familyIssuers.get(p.scopeId);
            if (!issuer) throw coded.aborted("commerce_school_split_changed", "Retry the charge");
            const inv = await issueInvoice(tx, {
              issuer,
              scopeId: issuer.scopeId,
              payerUserId: p.payerUserId,
              athleteId: p.athleteId,
              membershipId: null,
              orderId: null,
              settings,
              ...(familyDueOn ? { dueOn: familyDueOn } : {}),
              currency: input.currency,
              taxEntry: "net",
              lines: [
                {
                  description: input.description,
                  quantity: 1,
                  unitMinor: p.split.familyMinor,
                  discountMinor: 0,
                },
              ],
            });
            familyOf.set(p.athleteId, inv.id);
            out.familyInvoices.push({
              athleteId: p.athleteId,
              invoiceId: inv.id,
              number: inv.number,
              total: money(inv.totalMinor, input.currency),
            });
          }

          const accountIds = [
            ...new Set(plans.flatMap((p) => p.split.shares.map((s) => s.accountId))),
          ].sort();
          for (const accountId of accountIds) {
            if (!schoolIssuerFor)
              throw coded.aborted("commerce_school_split_changed", "Retry the charge");
            const accountUuid = fromPublicId("billingAccount", accountId);
            const account = await schoolAccount(em, accountUuid, true);
            if (account.currency !== input.currency)
              throw coded.failedPrecondition(
                "commerce_school_invoice_currency_mismatch",
                `${account.legalName} is billed in ${account.currency}, not ${input.currency}`,
              );
            const covered = plans.flatMap((p) =>
              p.split.shares
                .filter((s) => s.accountId === accountId)
                .map((s) => ({ plan: p, share: s })),
            );
            const poUuid = poByAccount.get(accountId) ?? null;
            const po = poUuid ? await lockPurchaseOrder(em, accountUuid, poUuid) : null;
            const inv = await issueToSchool(tx, {
              account,
              issuer: schoolIssuerFor,
              notes: null,
              po,
              kind: "split",
              lines: covered.map(({ plan, share }) => ({
                // The school pays for these pupils: the line says which one and the rule applied.
                description: `${input.description} · ${plan.athleteName} · ${
                  share.splitKind === "percent" ? `${share.splitValue}%` : "fixed share"
                }`,
                quantity: 1,
                unitMinor: share.shareMinor,
                discountMinor: 0,
              })),
            });
            for (const { plan, share } of covered) {
              const familyInvoice = familyOf.get(plan.athleteId);
              await em.execute(
                `INSERT INTO school_invoice_shares
                   (tenant_id, school_invoice_id, athlete_id, split_kind, split_value, charge_minor,
                    share_minor, family_invoice_id, created_at)
                 VALUES (${T}, ?::uuid, ?::uuid, ?, ?, ?, ?, ?::uuid, ?)`,
                [
                  fromPublicId("invoice", inv.id),
                  fromPublicId("athlete", plan.athleteId),
                  share.splitKind,
                  share.splitValue,
                  input.amountMinor,
                  share.shareMinor,
                  familyInvoice ? fromPublicId("invoice", familyInvoice) : null,
                  tx.now.toISOString(),
                ],
              );
            }
            out.schoolInvoices.push({
              accountId,
              invoiceId: inv.id,
              number: inv.number,
              total: money(inv.totalMinor, input.currency),
            });
          }
          return out;
        },
      );
    }),
);
