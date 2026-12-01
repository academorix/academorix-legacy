import { randomUUID } from "node:crypto";

import {
  asRecord,
  type ApiClient,
  type ApiResponse,
  type CallOptions,
  type Method,
} from "../support/api-client";
import { unique } from "../support/create";
import type { Cleanup } from "../support/create";
import { record, type Severity } from "../support/findings";
import { expect, test } from "../support/fixtures";
import { PERSONAS, type PersonaKey } from "../support/personas";
import type { IdPool } from "../support/synth";

/*
 * Commerce API scenarios: invoices, orders, refunds, returns, wallets, discounts, payment plans,
 * disputes, cases, memberships, membership plans, settings, payment methods + Stripe Connect (demo
 * mode), role matrix, idempotency and tenant isolation. Money is integer minor units.
 *
 * Roles (packages/figentra/iam roles.ts): finance.manage = owner/admin/finance; orders.manage, refunds.request,
 * returns.manage, cases.manage also front desk; invoices.refund (decide) = owner/admin/finance.
 * Coach, guardian, athlete and medical hold none of the console money permissions.
 *
 * Every wrong answer is recorded in report/FINDINGS.md AND fails the test (see the helpers).
 * Writes persist in the local database; each test names its records e2e-* and undoes what the
 * domain allows (void, cancel, deactivate, reverse wallet movements). Paid invoices/orders and
 * processed refunds cannot be undone (the ledger is append-only) and stay behind.
 */
const SERVICE = "commerce";
// One worker per file, in order: these scenarios share wallet balances and settings, so they must not
// run in parallel with each other (the project default is fullyParallel). A failure does not skip the rest.
test.describe.configure({ mode: "default", timeout: 180_000 });

/* -------------------------------------------------------------------------------------------
 * Local scenario helpers (the shared support/ files are not edited by scenario authors).
 *
 * `actor(client, label)` wraps an ApiClient: any 5xx is recorded as a finding automatically.
 * `ok` / `check` / `refused` / `clientError` assert AND record a finding when the expectation fails,
 * so a wrong answer is both a failing test and a line in report/FINDINGS.md.
 * ------------------------------------------------------------------------------------------- */
const R = asRecord;
const arr = (v: unknown): Rec[] => (Array.isArray(v) ? v.map(R) : []);
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const num = (v: unknown): number => (typeof v === "number" ? v : Number.NaN);
const minor = (m: unknown): number => num(R(m).amountMinor);
const day = (plus = 0): string =>
  new Date(Date.now() + plus * 86_400_000).toISOString().slice(0, 10);
const ghost = (prefix: string): string => `${prefix}_${"0".repeat(26)}`;
type Rec = Record<string, unknown>;

const why = (r: ApiResponse): string =>
  `${r.method} ${r.path} -> ${r.status} ${r.code ?? ""} ${r.message ?? r.text.slice(0, 160)}`;

function flag(
  r: ApiResponse,
  who: string,
  summary: string,
  severity: Severity,
  req?: { body?: unknown; query?: unknown },
): void {
  record({
    severity,
    check: "scenario",
    service: SERVICE,
    endpoint: `${r.method} ${r.path.replace(/[a-z]{2,5}_[0-9a-z]{26}/g, ":id")}`,
    method: r.method,
    path: r.path,
    persona: who,
    summary,
    request: {
      ...(req?.body !== undefined ? { body: req.body } : {}),
      ...(req?.query ? { query: req.query } : {}),
    },
    res: r,
  });
}

interface Actor {
  label: string;
  call(m: Method, p: string, o?: CallOptions): Promise<ApiResponse>;
  get(p: string, o?: CallOptions): Promise<ApiResponse>;
  post(p: string, b?: unknown, o?: CallOptions): Promise<ApiResponse>;
  put(p: string, b?: unknown, o?: CallOptions): Promise<ApiResponse>;
  patch(p: string, b?: unknown, o?: CallOptions): Promise<ApiResponse>;
}

function actor(c: ApiClient, label: string): Actor {
  const call = async (m: Method, p: string, o?: CallOptions): Promise<ApiResponse> => {
    const r = await c.call(m, p, o);
    // A webhook without its signing secret answers 503 "webhook not configured" on purpose (Stripe
    // retries until a human sets the secret); that is the documented not-configured state, not a crash.
    const notConfigured =
      r.status === 503 && p.startsWith("/webhooks/") && r.text.includes("webhook not configured");
    if (r.status >= 500 && !notConfigured)
      flag(r, label, `server error ${r.status} on ${m} ${p}`, "5xx", o);
    return r;
  };
  return {
    label,
    call,
    get: (p, o) => call("GET", p, o),
    post: (p, b, o) => call("POST", p, { ...o, body: b }),
    put: (p, b, o) => call("PUT", p, { ...o, body: b }),
    patch: (p, b, o) => call("PATCH", p, { ...o, body: b }),
  };
}

/** Soft check: records a finding and fails the test (without stopping it) when `cond` is false. */
function check(
  cond: boolean,
  r: ApiResponse,
  who: Actor,
  what: string,
  severity: Severity = "wrong-status",
): void {
  if (!cond && r.status < 500) flag(r, who.label, what, severity);
  expect.soft(cond, `${what}: ${why(r)}`).toBe(true);
}

/** Hard check for steps later steps depend on: 2xx, else a finding and a stop. */
function ok(r: ApiResponse, who: Actor, what: string): ApiResponse {
  const good = r.status >= 200 && r.status < 300;
  if (!good && r.status < 500) flag(r, who.label, `${what}: expected 2xx`, "wrong-status");
  expect(good, `${what}: ${why(r)}`).toBe(true);
  return r;
}

/** Refused with one of `statuses` (default 401/403/404): never 2xx, never 5xx. */
function refused(
  r: ApiResponse,
  who: Actor,
  what: string,
  statuses: readonly number[] = [401, 403, 404],
  severity: Severity = "wrong-status",
): void {
  check(statuses.includes(r.status), r, who, `${what}: expected ${statuses.join("/")}`, severity);
}

/** A 4xx with a stable Encore error code (optionally a specific one). */
function clientError(r: ApiResponse, who: Actor, what: string, code?: string): void {
  const good = r.status >= 400 && r.status < 500 && !!r.code && (!code || r.code === code);
  check(good, r, who, `${what}: expected 4xx${code ? ` ${code}` : ""} with an error code`);
}

/** A bulk endpoint answers 200 with ok/failed lists: `id` must be in `failed` (with a message). */
function bulkFailed(r: ApiResponse, who: Actor, id: string, what: string): string {
  const body = R(r.json);
  const failed = arr(body.failed).find((f) => f.id === id);
  const inOk = (Array.isArray(body.ok) ? body.ok : []).includes(id);
  check(r.status === 200 && !!failed && !inOk, r, who, `${what}: expected ${id} in failed[]`);
  return str(failed?.message);
}

function bulkOk(r: ApiResponse, who: Actor, id: string, what: string): void {
  const body = R(r.json);
  const inOk = (Array.isArray(body.ok) ? body.ok : []).includes(id);
  const msg = str(arr(body.failed).find((f) => f.id === id)?.message);
  check(r.status === 200 && inOk, r, who, `${what}: expected ${id} in ok[] ${msg}`);
}

const idsOf = (list: unknown, key: string): string[] =>
  arr(list)
    .map((x) => str(x[key]))
    .filter(Boolean);

type Cast = Record<PersonaKey, Actor>;
async function cast(as: (p: PersonaKey) => Promise<ApiClient>): Promise<Cast> {
  const keys = Object.keys(PERSONAS) as PersonaKey[];
  const pairs = await Promise.all(keys.map(async (k) => [k, actor(await as(k), k)] as const));
  return Object.fromEntries(pairs) as Cast;
}

interface Ctx {
  P: Cast;
  cleanup: Cleanup;
  /** The guardian persona's user id: the payer of every record these scenarios make. */
  payerId: string;
  athleteId: string;
  currency: string;
  /** Refund approval threshold, minor units. */
  threshold: number;
}

async function context(
  P: Cast,
  ids: IdPool,
  cleanup: Cleanup,
  need: { athlete?: boolean } = {},
): Promise<Ctx> {
  const me = R(R((await P.guardian.get("/identity/me")).json).user);
  const settings = ok(await P.owner.get("/commerce/admin/settings"), P.owner, "settings");
  const athleteId = ids.ath?.[0] ?? "";
  if (need.athlete)
    test.skip(!athleteId, "no seeded athlete id (run POST /dev/seed, then harvest)");
  return {
    P,
    cleanup,
    payerId: str(me.id),
    athleteId,
    currency: str(R(settings.json).currency) || "AED",
    threshold: minor(R(settings.json).refundApprovalThreshold),
  };
}

const bulkVoid = (who: Actor, invoiceIds: string[], reason = "e2e cleanup") =>
  who.post("/commerce/admin/invoices/void", { invoiceIds, reason });

async function newInvoice(
  c: Ctx,
  amountMinor = 25_000,
  description = unique("invoice"),
): Promise<Rec> {
  const who = c.P.finance;
  const r = ok(
    await who.post("/commerce/admin/invoices", {
      athleteId: c.athleteId,
      payerUserId: c.payerId,
      description,
      amountMinor,
      dueOn: day(7),
    }),
    who,
    "issue invoice",
  );
  const inv = R(r.json);
  c.cleanup.add(`void ${str(inv.id)}`, () => bulkVoid(c.P.owner, [str(inv.id)]));
  return inv;
}

const productBody = (
  name: string,
  priceMinor: number,
  currency: string,
  active = true,
  id?: string,
) => ({
  ...(id ? { id } : {}),
  kind: "kit",
  name,
  description: "e2e product",
  priceMinor,
  currency,
  returnWindowDays: 30,
  variants: ["S", "M"],
  sessions: null,
  active,
});

async function newKit(c: Ctx, priceMinor: number): Promise<string> {
  const r = ok(
    await c.P.owner.post(
      "/commerce/admin/products",
      productBody(unique("kit"), priceMinor, c.currency),
    ),
    c.P.owner,
    "create product",
  );
  const id = str(R(r.json).id);
  c.cleanup.add(`deactivate product ${id}`, () =>
    c.P.owner.post(
      "/commerce/admin/products",
      productBody("e2e-retired", priceMinor, c.currency, false, id),
    ),
  );
  return id;
}

const linesOf = (productId: string, quantity = 1) => [{ productId, quantity, variant: "M" }];

/** A kit order for the guardian, submitted, paid at the desk in cash and (optionally) fulfilled. */
async function paidKitOrder(
  c: Ctx,
  opts: { priceMinor: number; quantity?: number; fulfil?: boolean },
): Promise<{ id: string; total: number; lineId: string; invoiceId: string; productId: string }> {
  const { owner } = c.P;
  const productId = await newKit(c, opts.priceMinor);
  const created = ok(
    await owner.post("/commerce/admin/orders", {
      payerUserId: c.payerId,
      lines: linesOf(productId, opts.quantity ?? 1),
      submit: true,
    }),
    owner,
    "create + submit order",
  );
  const o = R(created.json);
  const id = str(o.id);
  ok(
    await owner.post(`/commerce/admin/orders/${id}/desk-payment`, {
      method: "cash",
      reference: unique("rcpt"),
    }),
    owner,
    "desk payment",
  );
  if (opts.fulfil)
    bulkOk(
      await owner.post("/commerce/admin/orders/transition", { orderIds: [id], to: "fulfilled" }),
      owner,
      id,
      "fulfil",
    );
  const fresh = R(ok(await owner.get(`/commerce/admin/orders/${id}`), owner, "read order").json);
  return {
    id,
    total: minor(fresh.total),
    lineId: str(arr(fresh.lines)[0]?.id),
    invoiceId: str(fresh.invoiceId),
    productId,
  };
}

const walletOf = async (who: Actor, path = "/commerce/wallet"): Promise<number> =>
  minor(R((await who.get(path)).json).balance);

const adjust = (
  who: Actor,
  payerUserId: string,
  amountMinor: number,
  source = "manual_adjustment",
  extra: Rec = {},
) =>
  who.post("/commerce/admin/wallets/adjust", {
    payerUserId,
    amountMinor,
    source,
    reason: "e2e scenario",
    ...extra,
  });

// ===== invoices ==================================================================================
test.describe("commerce: invoices", () => {
  test("lifecycle: issue, filter, family view, remind, part-pay, void rules, pay in full", async ({
    as,
    ids,
    cleanup,
  }) => {
    const c = await context(await cast(as), ids, cleanup, { athlete: true });
    const { owner, finance, frontDesk, coach, guardian, athlete } = c.P;
    const desc = unique("invoice");
    const inv = await newInvoice(c, 25_000, desc);
    const id = str(inv.id);

    await test.step("response shape", () => {
      expect.soft(id).toMatch(/^inv_/);
      expect.soft(str(inv.number), "invoice number").not.toBe("");
      expect.soft(inv.payerUserId).toBe(c.payerId);
      expect.soft(inv.athleteId).toBe(c.athleteId);
      expect.soft(inv.dueOn).toBe(day(7));
      expect.soft(str(arr(inv.lines)[0]?.description)).toBe(desc);
      expect.soft(minor(inv.total), "total includes the net amount").toBeGreaterThanOrEqual(25_000);
      expect.soft(minor(inv.amountDue), "unpaid: amount due = total").toBe(minor(inv.total));
      expect.soft(inv.paidOn).toBeNull();
    });

    await test.step("visible to staff with filters; hidden by a non-matching filter", async () => {
      const mine = await owner.get("/commerce/admin/invoices", {
        query: { payerUserId: c.payerId },
      });
      check(
        idsOf(R(mine.json).invoices, "id").includes(id),
        mine,
        owner,
        "owner list has the new invoice",
      );
      const byStatus = await finance.get("/commerce/admin/invoices", {
        query: { status: str(inv.status) },
      });
      check(
        idsOf(R(byStatus.json).invoices, "id").includes(id),
        byStatus,
        finance,
        "status filter finds it",
      );
      const paid = await finance.get("/commerce/admin/invoices", { query: { status: "paid" } });
      check(
        !idsOf(R(paid.json).invoices, "id").includes(id),
        paid,
        finance,
        "status=paid must not list an unpaid invoice",
      );
      refused(
        await frontDesk.get("/commerce/admin/invoices"),
        frontDesk,
        "front desk lacks finance.manage",
        [403],
      );
    });

    await test.step("the payer sees it; another user does not", async () => {
      const one = await guardian.get(`/commerce/invoices/${id}`);
      check(one.status === 200 && R(one.json).id === id, one, guardian, "payer reads own invoice");
      const list = await guardian.get("/commerce/invoices");
      check(idsOf(R(list.json).invoices, "id").includes(id), list, guardian, "payer list has it");
      const fam = await guardian.get(`/commerce/family/invoices/${id}`);
      check(fam.status === 200, fam, guardian, "family invoice view");
      refused(
        await athlete.get(`/commerce/invoices/${id}`),
        athlete,
        "non-payer reads the invoice",
        [403, 404],
        "isolation",
      );
      refused(
        await athlete.get(`/commerce/family/invoices/${id}`),
        athlete,
        "non-payer family view",
        [403, 404],
        "isolation",
      );
    });

    await test.step("remind", async () => {
      const r = await finance.post("/commerce/admin/invoices/remind", { invoiceIds: [id] });
      check(r.status === 200, r, finance, "remind answers 200 with ok/failed");
      refused(
        await coach.post("/commerce/admin/invoices/remind", { invoiceIds: [id] }),
        coach,
        "coach remind",
        [403],
      );
      clientError(
        await finance.post("/commerce/admin/invoices/remind", { invoiceIds: [] }),
        finance,
        "remind needs at least one",
      );
    });

    const total = minor(inv.total);
    await test.step("manual payment rules", async () => {
      const pay = (body: Rec, who: Actor = finance) =>
        who.post(`/commerce/admin/invoices/${id}/payments`, body);
      clientError(
        await pay({ method: "card", amountMinor: 100, reference: "R-1" }),
        finance,
        "method must be cash or transfer",
      );
      clientError(
        await pay({ method: "cash", amountMinor: 100, reference: "  " }),
        finance,
        "reference is required",
      );
      clientError(
        await pay({ method: "cash", amountMinor: 100, reference: "r".repeat(81) }),
        finance,
        "reference max 80",
      );
      clientError(
        await pay({ method: "cash", amountMinor: 0, reference: "R-1" }),
        finance,
        "zero payment",
      );
      clientError(
        await pay({ method: "cash", amountMinor: -5, reference: "R-1" }),
        finance,
        "negative payment",
      );
      clientError(
        await pay({ method: "cash", amountMinor: 10.5, reference: "R-1" }),
        finance,
        "fractional payment",
      );
      const over = await pay({ method: "cash", amountMinor: total + 1, reference: "R-2" });
      check(
        over.status === 412,
        over,
        finance,
        "paying more than the amount due is failed_precondition",
      );
      refused(
        await pay({ method: "cash", amountMinor: 100, reference: "R-3" }, coach),
        coach,
        "coach records a payment",
        [403],
      );
      refused(
        await pay({ method: "cash", amountMinor: 100, reference: "R-3" }, guardian),
        guardian,
        "guardian records a staff payment",
        [403],
      );
    });

    await test.step("part payment, then void is refused", async () => {
      const part = ok(
        await finance.post(`/commerce/admin/invoices/${id}/payments`, {
          method: "transfer",
          amountMinor: 10_000,
          reference: unique("trf"),
        }),
        finance,
        "part payment",
      );
      expect
        .soft(minor(R(part.json).amountDue), "amount due falls by the payment")
        .toBe(total - 10_000);
      const v = await bulkVoid(owner, [id], "e2e should be refused");
      const msg = bulkFailed(v, owner, id, "an invoice with payments cannot be voided");
      expect.soft(msg.length, "failure carries a message").toBeGreaterThan(0);
    });

    await test.step("pay the rest; a paid invoice is closed", async () => {
      const rest = ok(
        await finance.post(`/commerce/admin/invoices/${id}/payments`, {
          method: "cash",
          amountMinor: total - 10_000,
          reference: unique("cash"),
        }),
        finance,
        "settle",
      );
      expect.soft(str(R(rest.json).status)).toBe("paid");
      expect.soft(minor(R(rest.json).amountDue)).toBe(0);
      expect.soft(R(rest.json).paidOn, "paidOn is set").toBeTruthy();
      const again = await finance.post(`/commerce/admin/invoices/${id}/payments`, {
        method: "cash",
        amountMinor: 1,
        reference: "late",
      });
      check(again.status === 412, again, finance, "paying a paid invoice is failed_precondition");
      const g = await guardian.get(`/commerce/invoices/${id}`);
      check(str(R(g.json).status) === "paid", g, guardian, "payer sees it paid");
    });
  });

  test("void: reason, double void, unknown id, bulk limits, roles", async ({
    as,
    ids,
    cleanup,
  }) => {
    const c = await context(await cast(as), ids, cleanup, { athlete: true });
    const { owner, finance, coach, guardian } = c.P;
    const inv = await newInvoice(c, 9_000);
    const id = str(inv.id);

    clientError(await bulkVoid(owner, [id], "  "), owner, "a reason is required");
    clientError(await bulkVoid(owner, [], "e2e"), owner, "at least one invoice");
    clientError(
      await bulkVoid(
        owner,
        Array.from({ length: 500 }, () => ghost("inv")),
        "e2e",
      ),
      owner,
      "bulk upper bound",
    );
    refused(await bulkVoid(coach, [id]), coach, "coach void", [403]);
    refused(await bulkVoid(guardian, [id]), guardian, "guardian void", [403]);

    bulkOk(await bulkVoid(owner, [id], "e2e duplicate billing"), owner, id, "void");
    const row = arr(
      R((await finance.get("/commerce/admin/invoices", { query: { status: "void" } })).json)
        .invoices,
    ).find((x) => x.id === id);
    check(
      !!row && row.voidReason === "e2e duplicate billing",
      await finance.get("/commerce/admin/invoices"),
      finance,
      "void row keeps its reason",
    );
    bulkFailed(await bulkVoid(owner, [id]), owner, id, "voiding twice");
    bulkFailed(
      await bulkVoid(owner, [ghost("inv")]),
      owner,
      ghost("inv"),
      "voiding an unknown invoice",
    );
    const pay = await finance.post(`/commerce/admin/invoices/${id}/payments`, {
      method: "cash",
      amountMinor: 100,
      reference: "R-void",
    });
    check(pay.status === 412, pay, finance, "paying a void invoice is failed_precondition");
  });

  test("validation: every bad body is a 4xx with a code, never a 5xx", async ({
    as,
    ids,
    cleanup,
  }) => {
    const c = await context(await cast(as), ids, cleanup, { athlete: true });
    const { finance } = c.P;
    const base = {
      athleteId: c.athleteId,
      payerUserId: c.payerId,
      description: unique("bad"),
      amountMinor: 1_000,
      dueOn: day(3),
    };
    const cases: [string, Rec][] = [
      ["zero amount", { amountMinor: 0 }],
      ["negative amount", { amountMinor: -5 }],
      ["fractional amount", { amountMinor: 10.5 }],
      ["amount beyond safe integer", { amountMinor: 1e20 }],
      ["amount as string", { amountMinor: "1000" }],
      ["blank description", { description: "   " }],
      ["201-char description", { description: "x".repeat(201) }],
      ["due date in the past", { dueOn: day(-2) }],
      ["due date not ISO", { dueOn: "31/12/2030" }],
      ["notes over 1000 chars", { notes: "n".repeat(1_001) }],
      ["athlete id of the wrong kind", { athleteId: ghost("ord") }],
      ["payer id of the wrong kind", { payerUserId: ghost("ath") }],
      ["athlete id missing", { athleteId: undefined }],
      ["description missing", { description: undefined }],
    ];
    for (const [name, patch] of cases)
      clientError(
        await finance.post("/commerce/admin/invoices", { ...base, ...patch }),
        finance,
        name,
      );
    const unknown = await finance.post("/commerce/admin/invoices", {
      ...base,
      athleteId: ghost("ath"),
    });
    check(unknown.status === 404, unknown, finance, "unknown athlete is not_found");
    const malformed = await finance.post("/commerce/admin/invoices", undefined, {
      rawBody: "{not json",
    });
    clientError(malformed, finance, "malformed JSON");
    const list = await finance.get("/commerce/admin/invoices", {
      query: { payerUserId: c.payerId },
    });
    check(
      !arr(R(list.json).invoices).some((x) =>
        str(arr(x.lines)[0]?.description).startsWith("e2e-bad-"),
      ),
      list,
      finance,
      "a rejected invoice must not exist",
    );
  });
});

// ===== orders ====================================================================================
test.describe("commerce: orders and catalogue", () => {
  test("quote, draft, submit, desk payment, fulfil, complete; cancel path; paging", async ({
    as,
    ids,
    cleanup,
  }) => {
    const c = await context(await cast(as), ids, cleanup);
    const { owner, frontDesk, coach, guardian, athlete } = c.P;
    const productId = await newKit(c, 12_000);

    await test.step("catalogue: staff list it, others cannot", async () => {
      const r = await frontDesk.get("/commerce/admin/products");
      check(
        idsOf(R(r.json).products, "id").includes(productId),
        r,
        frontDesk,
        "front desk sees the product",
      );
      refused(
        await guardian.get("/commerce/admin/products"),
        guardian,
        "guardian admin catalogue",
        [403],
      );
      const p = arr(R((await owner.get("/commerce/admin/products")).json).products).find(
        (x) => x.id === productId,
      );
      expect.soft(minor(p?.price)).toBe(12_000);
      expect.soft(p?.returnWindowDays).toBe(30);
    });

    await test.step("product validation", async () => {
      const b = productBody(unique("badkit"), 100, c.currency);
      clientError(
        await owner.post("/commerce/admin/products", { ...b, kind: "spaceship" }),
        owner,
        "unknown kind",
      );
      clientError(
        await owner.post("/commerce/admin/products", { ...b, priceMinor: -1 }),
        owner,
        "negative price",
      );
      clientError(
        await owner.post("/commerce/admin/products", { ...b, priceMinor: 1.5 }),
        owner,
        "fractional price",
      );
      clientError(
        await owner.post("/commerce/admin/products", { ...b, currency: "aed" }),
        owner,
        "lower-case currency",
      );
      const gone = await owner.post("/commerce/admin/products", { ...b, id: ghost("prd") });
      check(gone.status === 404, gone, owner, "updating an unknown product is not_found");
      refused(
        await coach.post("/commerce/admin/products", b),
        coach,
        "coach creates a product",
        [403],
      );
    });

    const draftBody = { payerUserId: c.payerId, lines: linesOf(productId, 2) };
    let quoteTotal = 0;
    await test.step("quote prices without saving", async () => {
      const before = (await owner.get("/commerce/admin/orders")).json;
      const q = ok(await owner.post("/commerce/admin/orders/quote", draftBody), owner, "quote");
      expect.soft(minor(R(q.json).subtotal), "2 x 12000").toBe(24_000);
      quoteTotal = minor(R(q.json).total);
      expect.soft(quoteTotal).toBeGreaterThanOrEqual(24_000 - minor(R(q.json).discount));
      expect.soft(arr(R(q.json).lines)[0]?.quantity).toBe(2);
      const after = (await owner.get("/commerce/admin/orders")).json;
      expect
        .soft(idsOf(R(after).orders, "id"), "a quote creates nothing")
        .toEqual(idsOf(R(before).orders, "id"));
      for (const [name, lines] of [
        ["zero quantity", linesOf(productId, 0)],
        ["negative quantity", linesOf(productId, -1)],
        ["fractional quantity", linesOf(productId, 1.5)],
        ["unknown product", linesOf(ghost("prd"), 1)],
        ["unknown variant", [{ productId, quantity: 1, variant: "XXL" }]],
        ["no lines", []],
      ] as const)
        clientError(
          await owner.post("/commerce/admin/orders/quote", { ...draftBody, lines }),
          owner,
          `quote: ${name}`,
        );
      clientError(
        await owner.post("/commerce/admin/orders/quote", {
          ...draftBody,
          payerUserId: ghost("ath"),
        }),
        owner,
        "quote: payer id of the wrong kind",
      );
      refused(
        await coach.post("/commerce/admin/orders/quote", draftBody),
        coach,
        "coach quote",
        [403],
      );
    });

    let orderId = "";
    await test.step("draft -> pending_payment (submit creates the invoice)", async () => {
      const d = ok(
        await owner.post("/commerce/admin/orders", { ...draftBody, submit: false }),
        owner,
        "create draft",
      );
      orderId = str(R(d.json).id);
      cleanup.add(`cancel ${orderId}`, () =>
        owner.post("/commerce/admin/orders/transition", { orderIds: [orderId], to: "cancelled" }),
      );
      expect.soft(R(d.json).status).toBe("draft");
      expect.soft(minor(R(d.json).total), "draft total = quote").toBe(quoteTotal);
      expect.soft(arr(R(d.json).history).length).toBeGreaterThanOrEqual(1);
      const l = await owner.get("/commerce/admin/orders", {
        query: { status: "draft", payerUserId: c.payerId },
      });
      check(
        idsOf(R(l.json).orders, "id").includes(orderId),
        l,
        owner,
        "status+payer filter finds the draft",
      );
      const wrongKind = await owner.get("/commerce/admin/orders", {
        query: { kind: "membership", payerUserId: c.payerId },
      });
      check(
        !idsOf(R(wrongKind.json).orders, "id").includes(orderId),
        wrongKind,
        owner,
        "kind filter excludes a kit order",
      );
      bulkOk(
        await owner.post("/commerce/admin/orders/transition", {
          orderIds: [orderId],
          to: "pending_payment",
        }),
        owner,
        orderId,
        "submit",
      );
      const g = R((await owner.get(`/commerce/admin/orders/${orderId}`)).json);
      expect.soft(g.status).toBe("pending_payment");
      expect.soft(str(g.invoiceId), "an invoice exists").toMatch(/^inv_/);
    });

    await test.step("transition rules", async () => {
      const t = (to: string, who: Actor = owner) =>
        who.post("/commerce/admin/orders/transition", { orderIds: [orderId], to });
      clientError(await t("paid"), owner, "paid is not a manual target");
      clientError(await t("bogus"), owner, "unknown status");
      bulkFailed(await t("fulfilled"), owner, orderId, "an unpaid order cannot be fulfilled");
      refused(await t("cancelled", coach), coach, "coach transition", [403]);
    });

    await test.step("desk payment validation, then cash payment", async () => {
      const pay = (b: Rec, who: Actor = owner) =>
        who.post(`/commerce/admin/orders/${orderId}/desk-payment`, b);
      clientError(await pay({ method: "bitcoin", reference: "R-123" }), owner, "unknown method");
      clientError(await pay({ method: "cash", reference: "x" }), owner, "reference too short");
      clientError(
        await pay({ method: "cash", reference: "r".repeat(65) }),
        owner,
        "reference too long",
      );
      refused(
        await pay({ method: "cash", reference: "R-123" }, coach),
        coach,
        "coach desk payment",
        [403],
      );
      refused(
        await pay({ method: "cash", reference: "R-123" }, guardian),
        guardian,
        "guardian desk payment",
        [403],
      );
      const done = ok(
        await pay({ method: "cash", reference: unique("rcpt") }),
        owner,
        "desk payment",
      );
      expect.soft(R(done.json).status).toBe("paid");
      expect.soft(minor(R(done.json).paidAtDesk), "paid at desk = total").toBe(quoteTotal);
      const again = await pay({ method: "cash", reference: unique("rcpt") });
      check(again.status === 412, again, owner, "paying a paid order is failed_precondition");
    });

    await test.step("the payer sees it, others do not", async () => {
      const l = await guardian.get("/commerce/orders");
      check(idsOf(R(l.json).orders, "id").includes(orderId), l, guardian, "payer list");
      const one = await guardian.get(`/commerce/orders/${orderId}`);
      check(one.status === 200 && R(one.json).id === orderId, one, guardian, "payer read");
      refused(
        await athlete.get(`/commerce/orders/${orderId}`),
        athlete,
        "non-payer reads the order",
        [403, 404],
        "isolation",
      );
    });

    await test.step("paid -> fulfilled -> completed; completed cannot be cancelled", async () => {
      const t = (to: string) =>
        owner.post("/commerce/admin/orders/transition", { orderIds: [orderId], to, note: "e2e" });
      bulkOk(await t("fulfilled"), owner, orderId, "fulfil");
      expect
        .soft(
          R((await owner.get(`/commerce/admin/orders/${orderId}`)).json).fulfilledOn,
          "fulfilledOn",
        )
        .toBeTruthy();
      bulkOk(await t("completed"), owner, orderId, "complete");
      bulkFailed(await t("cancelled"), owner, orderId, "completed -> cancelled");
      const h = arr(R((await owner.get(`/commerce/admin/orders/${orderId}`)).json).history).map(
        (x) => x.status,
      );
      expect
        .soft(h, "history records every step in order")
        .toEqual(
          expect.arrayContaining(["draft", "pending_payment", "paid", "fulfilled", "completed"]),
        );
    });

    await test.step("cancel path: draft -> cancelled is terminal", async () => {
      const d = ok(
        await owner.post("/commerce/admin/orders", { ...draftBody, submit: false }),
        owner,
        "draft 2",
      );
      const id = str(R(d.json).id);
      bulkOk(
        await owner.post("/commerce/admin/orders/transition", { orderIds: [id], to: "cancelled" }),
        owner,
        id,
        "cancel draft",
      );
      bulkFailed(
        await owner.post("/commerce/admin/orders/transition", { orderIds: [id], to: "fulfilled" }),
        owner,
        id,
        "cancelled -> fulfilled",
      );
      const pay = await owner.post(`/commerce/admin/orders/${id}/desk-payment`, {
        method: "cash",
        reference: unique("rcpt"),
      });
      check(pay.status === 412, pay, owner, "desk payment on a cancelled order");
    });

    await test.step("unknown order: 404 / 400, never 5xx", async () => {
      const g = await owner.get(`/commerce/admin/orders/${ghost("ord")}`);
      check(g.status === 404, g, owner, "unknown order id");
      clientError(await owner.get("/commerce/admin/orders/not-an-id"), owner, "malformed order id");
      bulkFailed(
        await owner.post("/commerce/admin/orders/transition", {
          orderIds: [ghost("ord")],
          to: "cancelled",
        }),
        owner,
        ghost("ord"),
        "transition of unknown order",
      );
    });

    await test.step("cursor paging", async () => {
      const p1 = await owner.get("/commerce/admin/orders", { query: { limit: 1 } });
      const first = idsOf(R(p1.json).orders, "id");
      check(p1.status === 200 && first.length === 1, p1, owner, "limit=1 returns one order");
      const cursor = str(R(p1.json).nextCursor);
      check(!!cursor, p1, owner, "a nextCursor when more orders exist");
      if (cursor) {
        const p2 = await owner.get("/commerce/admin/orders", { query: { limit: 1, cursor } });
        check(
          p2.status === 200 && !first.includes(idsOf(R(p2.json).orders, "id")[0] ?? ""),
          p2,
          owner,
          "page 2 differs from page 1",
        );
      }
      for (const limit of [0, -1, 101, 100_000])
        check(
          (await owner.get("/commerce/admin/orders", { query: { limit } })).status < 500,
          p1,
          owner,
          `limit=${limit} is not a server error`,
        );
      check(
        (await owner.get("/commerce/admin/orders", { query: { cursor: "garbage" } })).status < 500,
        p1,
        owner,
        "garbage cursor is not a server error",
      );
      const big = await owner.get("/commerce/admin/orders", { query: { limit: 100_000 } });
      check(
        big.status >= 400 || arr(R(big.json).orders).length <= 100,
        big,
        owner,
        "limit is clamped to 100",
      );
    });
  });
});

/**
 * A quote is the order form's live preview: a promo code that can't apply is reported in `promo`
 * (applied false, with the reason) and the quote still prices, so the form can show both.
 */
const promoRefused = (r: ApiResponse): boolean =>
  r.status === 200 &&
  R(R(r.json).promo).applied === false &&
  str(R(R(r.json).promo).message) !== "";

// ===== refunds ===================================================================================
test.describe("commerce: refunds", () => {
  test("staff refund: below threshold is processed, above needs a second person, four eyes, caps", async ({
    as,
    ids,
    cleanup,
  }) => {
    const c = await context(await cast(as), ids, cleanup);
    const { owner, finance, frontDesk, coach, guardian, athlete } = c.P;
    // Big enough that "the rest" (after the small and the over-threshold refund) is itself over the
    // threshold, so it waits for a decision the reject step can make.
    const o = await paidKitOrder(c, { priceMinor: 2 * c.threshold + 30_000 });
    const refundsOf = async () =>
      arr(R((await owner.get("/commerce/admin/refunds")).json).refunds).filter(
        (r) => r.orderId === o.id,
      );
    const orderNow = async () => R((await owner.get(`/commerce/admin/orders/${o.id}`)).json);
    const ask = (amountMinor: number, extra: Rec = {}, who: Actor = finance) =>
      who.post("/commerce/admin/refunds", {
        orderId: o.id,
        amountMinor,
        destination: "wallet",
        reason: "e2e",
        note: "",
        ...extra,
      });
    const wallet0 = await walletOf(guardian);

    const small = 1_000;
    await test.step("a small staff refund to the wallet is processed at once", async () => {
      const r = ok(await ask(small), finance, "small refund");
      const want = small > c.threshold ? "pending_approval" : "processed";
      expect.soft(R(r.json).status).toBe(want);
      expect.soft(str(R(r.json).id)).toMatch(/^rfd_/);
      if (want === "processed") {
        expect.soft(R(r.json).creditNote, "a credit note is issued").toBeTruthy();
        await expect
          .poll(() => walletOf(guardian), { message: "wallet credited by the refund" })
          .toBe(wallet0 + small);
        const n = await orderNow();
        expect.soft(minor(n.refunded)).toBe(small);
        expect.soft(n.status).toBe("partially_refunded");
      }
    });

    const big = c.threshold + 1;
    let pendingId = "";
    await test.step("over the threshold: pending, four eyes, then approved by someone else", async () => {
      const r = ok(await ask(big), finance, "over-threshold refund");
      pendingId = str(R(r.json).id);
      expect.soft(R(r.json).status).toBe("pending_approval");
      expect.soft(R(r.json).overThreshold).toBe(true);
      expect.soft(R(R(r.json).can).decide, "requester cannot decide").toBe(false);
      const self = await finance.post("/commerce/admin/refunds/decide", {
        refundIds: [pendingId],
        approve: true,
      });
      const msg = bulkFailed(self, finance, pendingId, "requester approves own refund");
      expect.soft(msg.toLowerCase()).toContain("someone else");
      refused(
        await frontDesk.post("/commerce/admin/refunds/decide", {
          refundIds: [pendingId],
          approve: true,
        }),
        frontDesk,
        "front desk lacks invoices.refund",
        [403],
      );
      refused(
        await coach.post("/commerce/admin/refunds/decide", {
          refundIds: [pendingId],
          approve: true,
        }),
        coach,
        "coach decide",
        [403],
      );
      bulkOk(
        await owner.post("/commerce/admin/refunds/decide", {
          refundIds: [pendingId],
          approve: true,
          note: "e2e ok",
        }),
        owner,
        pendingId,
        "owner approves",
      );
      const row = (await refundsOf()).find((x) => x.id === pendingId);
      expect.soft(row?.status).toBe("processed");
      expect.soft(row?.creditNoteId, "credit note on approval").toBeTruthy();
      bulkFailed(
        await owner.post("/commerce/admin/refunds/decide", {
          refundIds: [pendingId],
          approve: false,
        }),
        owner,
        pendingId,
        "deciding twice",
      );
      expect
        .soft(minor((await orderNow()).refunded), "refunded sums processed refunds")
        .toBe(small + big);
    });

    await test.step("reject frees the amount again", async () => {
      const left = o.total - small - big;
      const r = ok(await ask(left), finance, "refund the rest");
      const id = str(R(r.json).id);
      const over = await ask(1);
      check(over.status === 412, over, finance, "pending refunds count against what is refundable");
      bulkOk(
        await owner.post("/commerce/admin/refunds/decide", {
          refundIds: [id],
          approve: false,
          note: "e2e reject",
        }),
        owner,
        id,
        "reject",
      );
      const row = (await refundsOf()).find((x) => x.id === id);
      expect.soft(row?.status).toBe("rejected");
      expect.soft(row?.creditNoteId ?? null, "no credit note for a rejected refund").toBeNull();
      expect
        .soft(minor((await orderNow()).refunded), "a rejected refund moves no money")
        .toBe(small + big);
      const back = await ask(left + 1);
      check(back.status === 412, back, finance, "more than was paid is failed_precondition");
    });

    await test.step("validation", async () => {
      for (const [name, amount] of [
        ["zero", 0],
        ["negative", -1],
        ["fractional", 10.5],
      ] as const) {
        const r = await ask(amount);
        check([400, 412].includes(r.status) && !!r.code, r, finance, `${name} amount is rejected`);
      }
      clientError(await ask(100, { destination: "cash" }), finance, "unknown destination");
      clientError(await ask(100, { orderId: undefined }), finance, "neither order nor invoice");
      clientError(await ask(100, { note: "n".repeat(501) }), finance, "note over 500 chars");
      const ghosted = await ask(100, { orderId: ghost("ord") });
      check(ghosted.status === 404, ghosted, finance, "unknown order is not_found");
      for (const [who, name] of [
        [coach, "coach"],
        [guardian, "guardian"],
        [athlete, "athlete"],
      ] as const)
        refused(await ask(100, {}, who), who, `${name} issues a staff refund`, [403]);
    });

    await test.step("by invoice (no order)", async () => {
      const inv = await newInvoice(c, 8_000);
      const id = str(inv.id);
      const none = await finance.post("/commerce/admin/refunds", {
        invoiceId: id,
        amountMinor: 100,
        destination: "wallet",
        reason: "e2e",
        note: "",
      });
      check(none.status === 412, none, finance, "nothing paid yet: nothing to refund");
      ok(
        await finance.post(`/commerce/admin/invoices/${id}/payments`, {
          method: "cash",
          amountMinor: minor(inv.total),
          reference: unique("cash"),
        }),
        finance,
        "pay invoice",
      );
      const r = await finance.post("/commerce/admin/refunds", {
        invoiceId: id,
        amountMinor: 100,
        destination: "wallet",
        reason: "e2e",
        note: "",
      });
      check(
        r.status === 200 && R(r.json).invoiceId === id,
        r,
        finance,
        "refund against a paid invoice",
      );
    });
  });

  test("family request is always approved by staff; others cannot request on it", async ({
    as,
    ids,
    cleanup,
  }) => {
    const c = await context(await cast(as), ids, cleanup);
    const { owner, guardian, athlete, coach } = c.P;
    const o = await paidKitOrder(c, { priceMinor: 6_000 });
    const body = {
      orderId: o.id,
      amountMinor: 500,
      destination: "wallet",
      reason: "e2e",
      note: "wrong size",
    };
    refused(
      await athlete.post("/commerce/refunds/request", body),
      athlete,
      "non-payer requests a refund",
      [403, 404],
      "isolation",
    );
    refused(
      await coach.post("/commerce/refunds/request", body),
      coach,
      "coach requests a family refund",
      [403, 404],
    );
    clientError(
      await guardian.post("/commerce/refunds/request", { ...body, amountMinor: 0 }),
      guardian,
      "zero",
    );
    const over = await guardian.post("/commerce/refunds/request", {
      ...body,
      amountMinor: o.total + 1,
    });
    check(over.status === 412, over, guardian, "more than paid");
    const wallet0 = await walletOf(guardian);
    const req = ok(
      await guardian.post("/commerce/refunds/request", body),
      guardian,
      "family refund request",
    );
    const id = str(R(req.json).id);
    expect
      .soft(R(req.json).status, "a family request never auto-processes")
      .toBe("pending_approval");
    expect.soft(R(req.json).requestedBy).toBe("family");
    bulkOk(
      await owner.post("/commerce/admin/refunds/decide", { refundIds: [id], approve: true }),
      owner,
      id,
      "staff approves",
    );
    await expect.poll(() => walletOf(guardian)).toBe(wallet0 + 500);
    const listed = arr(
      R((await owner.get("/commerce/admin/refunds", { query: { status: "processed" } })).json)
        .refunds,
    );
    expect.soft(idsOf(listed, "id")).toContain(id);
  });
});

// ===== returns ===================================================================================
test.describe("commerce: returns", () => {
  test("request, validate, approve -> receive -> refund; reject is terminal", async ({
    as,
    ids,
    cleanup,
  }) => {
    const c = await context(await cast(as), ids, cleanup);
    const { owner, finance, coach, guardian, athlete } = c.P;
    const o = await paidKitOrder(c, { priceMinor: 7_000, quantity: 2, fulfil: true });
    const ret = (b: Rec, who: Actor = guardian) =>
      who.post("/commerce/returns", {
        orderId: o.id,
        lineId: o.lineId,
        quantity: 1,
        reason: "wrong_size",
        resolution: "refund",
        note: "e2e",
        ...b,
      });

    await test.step("validation", async () => {
      for (const [name, q] of [
        ["zero", 0],
        ["negative", -1],
        ["fractional", 1.5],
        ["more than bought", 3],
      ] as const) {
        const r = await ret({ quantity: q });
        check(
          r.status >= 400 && r.status < 500 && !!r.code,
          r,
          guardian,
          `quantity ${name} is rejected`,
        );
      }
      clientError(await ret({ reason: "bogus" }), guardian, "unknown reason");
      clientError(await ret({ resolution: "swap" }), guardian, "unknown resolution");
      clientError(await ret({ lineId: "not-an-id" }), guardian, "malformed line id");
      refused(
        await ret({}, athlete),
        athlete,
        "non-payer requests a return",
        [403, 404],
        "isolation",
      );
      refused(await ret({}, coach), coach, "coach requests a family return", [403, 404]);
    });

    await test.step("not handed over yet: refused", async () => {
      const unfulfilled = await paidKitOrder(c, { priceMinor: 3_000 });
      const r = await guardian.post("/commerce/returns", {
        orderId: unfulfilled.id,
        lineId: unfulfilled.lineId,
        quantity: 1,
        reason: "other",
        resolution: "refund",
        note: "",
      });
      check(
        r.status === 412,
        r,
        guardian,
        "an unfulfilled order cannot be returned (failed_precondition)",
      );
    });

    let id = "";
    await test.step("request", async () => {
      const r = ok(await ret({}), guardian, "request return");
      id = str(R(r.json).id);
      expect.soft(id).toMatch(/^rtn_/);
      expect.soft(R(r.json).status).toBe("requested");
      expect.soft(R(r.json).windowEndsOn).toBeTruthy();
      expect.soft(R(r.json).orderId).toBe(o.id);
    });

    const adv = (to: string, rid = id, who: Actor = owner) =>
      who.post("/commerce/admin/returns/advance", { returnIds: [rid], to, note: "e2e" });
    await test.step("transitions follow requested -> approved -> received -> refunded", async () => {
      refused(await adv("approved", id, coach), coach, "coach advance", [403]);
      bulkFailed(await adv("received"), owner, id, "requested -> received skips approval");
      bulkFailed(await adv("refunded"), owner, id, "requested -> refunded");
      bulkOk(await adv("approved"), owner, id, "approve");
      bulkFailed(await adv("approved"), owner, id, "approve twice");
      bulkOk(await adv("received"), owner, id, "receive");
      bulkOk(await adv("refunded"), finance, id, "refund the return");
      const row = arr(
        R((await owner.get("/commerce/admin/returns", { query: { status: "refunded" } })).json)
          .returns,
      ).find((x) => x.id === id);
      expect.soft(row?.status).toBe("refunded");
      expect.soft(row?.refundId, "a refund was created").toBeTruthy();
      const order = R((await owner.get(`/commerce/admin/orders/${o.id}`)).json);
      expect.soft(minor(order.refunded), "order records the refund").toBeGreaterThan(0);
      bulkFailed(await adv("rejected"), owner, id, "a refunded return is terminal");
    });

    await test.step("reject path", async () => {
      const second = ok(await ret({}), guardian, "second return");
      const rid = str(R(second.json).id);
      bulkOk(await adv("rejected", rid), owner, rid, "reject");
      bulkFailed(await adv("approved", rid), owner, rid, "rejected -> approved");
      bulkFailed(await adv("approved", ghost("rtn")), owner, ghost("rtn"), "unknown return");
      clientError(
        await owner.post("/commerce/admin/returns/advance", { returnIds: [rid], to: "bogus" }),
        owner,
        "unknown status",
      );
    });
  });
});

// ===== wallets ===================================================================================
test.describe("commerce: wallets", () => {
  test("credit, debit, history, caps, expiry validation, pay an invoice from the wallet", async ({
    as,
    ids,
    cleanup,
  }) => {
    const c = await context(await cast(as), ids, cleanup, { athlete: true });
    const { owner, finance, coach, guardian, athlete } = c.P;
    const w0 = await walletOf(guardian);
    // Undo: take back whatever the scenario leaves in the wallet.
    cleanup.add("restore wallet", async () => {
      const left = (await walletOf(guardian)) - w0;
      if (left > 0) await adjust(owner, c.payerId, -left, "manual_adjustment");
    });

    await test.step("credit is visible to the payer and to staff", async () => {
      const r = ok(await adjust(finance, c.payerId, 5_000, "promo"), finance, "credit +5000");
      expect.soft(minor(R(r.json).amount)).toBe(5_000);
      expect.soft(R(r.json).source).toBe("promo");
      await expect.poll(() => walletOf(guardian)).toBe(w0 + 5_000);
      const mine = R((await guardian.get("/commerce/wallet")).json);
      expect
        .soft(arr(mine.grants).some((g) => g.source === "promo" && num(g.amountMinor) === 5_000))
        .toBe(true);
      expect.soft(arr(mine.history).length).toBeGreaterThan(0);
      const staffView = await owner.get(`/commerce/admin/wallets/${c.payerId}`);
      check(
        minor(R(staffView.json).balance) === w0 + 5_000,
        staffView,
        owner,
        "staff view = payer view",
      );
      const all = await owner.get("/commerce/admin/wallets");
      check(
        JSON.stringify(R(all.json)).includes(c.payerId),
        all,
        owner,
        "payer in the wallets list",
      );
      const act = await owner.get("/commerce/admin/wallet-activity", {
        query: { payerUserId: c.payerId },
      });
      check(arr(R(act.json).activity).length > 0, act, owner, "activity records the credit");
    });

    await test.step("debit rules", async () => {
      ok(await adjust(finance, c.payerId, -2_000), finance, "debit -2000");
      await expect.poll(() => walletOf(guardian)).toBe(w0 + 3_000);
      const below = await adjust(finance, c.payerId, -(w0 + 3_000 + 1), "manual_adjustment");
      // The wallet rules answer invalid_argument (services/academorix/money/commerce/commerce.test.ts pins it).
      check(below.status === 400, below, finance, "a debit cannot take the wallet below zero");
      expect.soft(await walletOf(guardian), "refused debit moves nothing").toBe(w0 + 3_000);
    });

    await test.step("validation", async () => {
      clientError(await adjust(finance, c.payerId, 0), finance, "zero amount");
      clientError(await adjust(finance, c.payerId, 10.5), finance, "fractional amount");
      clientError(await adjust(finance, c.payerId, 100, "bogus"), finance, "unknown source");
      clientError(
        await finance.post("/commerce/admin/wallets/adjust", {
          payerUserId: c.payerId,
          amountMinor: 100,
          source: "promo",
          reason: "  ",
        }),
        finance,
        "reason required",
      );
      clientError(
        await adjust(finance, c.payerId, 100, "promo", { expiresOn: day(-3) }),
        finance,
        "expiry in the past",
      );
      clientError(
        await adjust(finance, c.payerId, 100, "promo", { expiresOn: "tomorrow" }),
        finance,
        "expiry not a date",
      );
      clientError(
        await adjust(finance, c.payerId, 100, "promo", { currency: "aed" }),
        finance,
        "lower-case currency",
      );
      clientError(await adjust(finance, ghost("ath"), 100), finance, "payer id of the wrong kind");
      for (const [who, name] of [
        [coach, "coach"],
        [guardian, "guardian"],
        [athlete, "athlete"],
      ] as const)
        refused(await adjust(who, c.payerId, 100), who, `${name} adjusts a wallet`, [403]);
      refused(
        await guardian.get(`/commerce/admin/wallets/${c.payerId}`),
        guardian,
        "guardian reads the staff wallet view",
        [403],
      );
    });

    await test.step("make-up credit with an expiry date", async () => {
      ok(
        await adjust(finance, c.payerId, 700, "make_up", { expiresOn: day(30) }),
        finance,
        "make_up credit",
      );
      const g = arr(R((await guardian.get("/commerce/wallet")).json).grants).find(
        (x) => x.source === "make_up" && x.expiresOn === day(30),
      );
      expect.soft(g, "grant carries its expiry").toBeTruthy();
    });

    await test.step("pay an invoice from the wallet", async () => {
      const inv = await newInvoice(c, 4_000);
      const id = str(inv.id);
      const due = minor(inv.amountDue);
      await adjust(finance, c.payerId, due, "promo");
      const before = await walletOf(guardian);
      const pay = (b: Rec, who: Actor = guardian) =>
        who.post("/commerce/pay", { invoiceId: id, paymentMethodId: null, walletMinor: due, ...b });
      clientError(await pay({ walletMinor: -1 }), guardian, "negative wallet amount");
      clientError(await pay({ walletMinor: due + 1 }), guardian, "more credit than the amount due");
      refused(
        await pay({}, athlete),
        athlete,
        "non-payer pays the invoice",
        [403, 404],
        "isolation",
      );
      const r = ok(await pay({}), guardian, "pay with wallet");
      expect.soft(R(R(r.json).invoice).status).toBe("paid");
      expect.soft(await walletOf(guardian)).toBe(before - due);
      const again = await pay({});
      check(again.status === 412, again, guardian, "paying a paid invoice");
      const inv2 = await newInvoice(c, 4_000);
      const left = await walletOf(guardian);
      const broke = await guardian.post("/commerce/pay", {
        invoiceId: str(inv2.id),
        paymentMethodId: null,
        walletMinor: left + 1,
      });
      check(
        broke.status === 412 || broke.status === 400,
        broke,
        guardian,
        "more wallet than the balance",
      );
    });
  });
});

// ===== payment plans =============================================================================
test.describe("commerce: payment plans", () => {
  test("create, schedule, duplicate, validation, cancel", async ({ as, ids, cleanup }) => {
    const c = await context(await cast(as), ids, cleanup, { athlete: true });
    const { owner, finance, coach, guardian } = c.P;
    const cancel = (planIds: string[], who: Actor = finance) =>
      who.post("/commerce/admin/payment-plans/cancel", { planIds });
    const inv = await newInvoice(c, 30_000);
    const invoiceId = str(inv.id);
    const total = minor(inv.amountDue);
    const mk = (b: Rec = {}, iid = invoiceId, who: Actor = finance) =>
      who.post("/commerce/admin/payment-plans", {
        invoiceId: iid,
        count: 3,
        firstDueOn: day(7),
        interval: "monthly",
        autopay: false,
        ...b,
      });

    let planId = "";
    await test.step("monthly plan of 3", async () => {
      const r = ok(await mk(), finance, "create plan");
      planId = str(R(r.json).id);
      cleanup.add(`cancel plan ${planId}`, () => cancel([planId], owner));
      const ins = arr(R(r.json).instalments);
      expect.soft(planId).toMatch(/^ipl_/);
      expect.soft(ins).toHaveLength(3);
      expect
        .soft(
          ins.reduce((s, x) => s + minor(x.amount), 0),
          "instalments add up to the invoice",
        )
        .toBe(total);
      expect.soft(ins[0]?.dueOn).toBe(day(7));
      const dues = ins.map((x) => str(x.dueOn));
      expect.soft([...dues].sort(), "due dates ascend").toEqual(dues);
      expect.soft(R(r.json).status).toBe("active");
      const l = await owner.get("/commerce/admin/payment-plans");
      check(idsOf(R(l.json).plans, "id").includes(planId), l, owner, "plan is listed");
    });

    await test.step("a second plan on the same invoice is refused", async () => {
      const r = await mk();
      check(r.status === 412, r, finance, "one active plan per invoice");
    });

    await test.step("biweekly spacing", async () => {
      const inv2 = await newInvoice(c, 12_000);
      const r = ok(
        await mk({ interval: "biweekly", count: 2 }, str(inv2.id)),
        finance,
        "biweekly plan",
      );
      const pid = str(R(r.json).id);
      cleanup.add(`cancel plan ${pid}`, () => cancel([pid], owner));
      const ins = arr(R(r.json).instalments).map((x) => Date.parse(str(x.dueOn)));
      expect.soft((ins[1] ?? 0) - (ins[0] ?? 0), "14 days apart").toBe(14 * 86_400_000);
    });

    await test.step("validation", async () => {
      const inv3 = await newInvoice(c, 5_000);
      const i3 = str(inv3.id);
      for (const [name, b] of [
        ["one instalment", { count: 1 }],
        ["zero instalments", { count: 0 }],
        ["thirteen instalments", { count: 13 }],
        ["fractional count", { count: 2.5 }],
        ["first due date in the past", { firstDueOn: day(-3) }],
        ["first due date not ISO", { firstDueOn: "soon" }],
        ["unknown interval", { interval: "weekly" }],
      ] as const)
        clientError(await mk(b, i3), finance, name);
      const g = await mk({}, ghost("inv"));
      check(g.status === 404, g, finance, "unknown invoice");
      await bulkVoid(owner, [i3]);
      const v = await mk({}, i3);
      check(v.status === 412, v, finance, "a void invoice cannot go on a plan");
      refused(await mk({}, invoiceId, coach), coach, "coach creates a plan", [403]);
      refused(await mk({}, invoiceId, guardian), guardian, "guardian creates a plan", [403]);
    });

    await test.step("cancel", async () => {
      bulkOk(await cancel([planId]), finance, planId, "cancel plan");
      const row = arr(R((await owner.get("/commerce/admin/payment-plans")).json).plans).find(
        (x) => x.id === planId,
      );
      expect.soft(row?.status).toBe("cancelled");
      bulkFailed(await cancel([ghost("ipl")]), finance, ghost("ipl"), "unknown plan");
      const again = await mk();
      check(
        again.status === 200,
        again,
        finance,
        "a cancelled plan frees the invoice for a new one",
      );
      if (again.ok) await cancel([str(R(again.json).id)], owner);
    });
  });
});

// ===== discounts =================================================================================
test.describe("commerce: discounts", () => {
  test("create, duplicate code, edit, apply in a quote, deactivate, validation", async ({
    as,
    ids,
    cleanup,
  }) => {
    const c = await context(await cast(as), ids, cleanup);
    const { owner, finance, coach, guardian } = c.P;
    const code = `E2E${randomUUID().replace(/-/g, "").slice(0, 8)}`.toUpperCase();
    const body = (b: Rec = {}) => ({
      name: unique("promo"),
      code,
      kind: "percent",
      value: 1000, // basis points: 10%
      currency: null,
      appliesTo: ["membership", "session_pack", "camp", "event", "kit"],
      validFrom: null,
      validUntil: null,
      maxRedemptions: null,
      perPayerLimit: null,
      minSubtotalMinor: 0,
      active: true,
      ...b,
    });
    const setActive = (idList: string[], active: boolean, who: Actor = finance) =>
      who.put("/commerce/admin/discounts/active", { ids: idList, active });
    const productId = await newKit(c, 20_000);
    const quote = (promoCode?: string) =>
      owner.post("/commerce/admin/orders/quote", {
        payerUserId: c.payerId,
        lines: linesOf(productId, 1),
        ...(promoCode ? { promoCode } : {}),
      });

    const created = ok(
      await finance.post("/commerce/admin/discounts", body()),
      finance,
      "create discount",
    );
    const id = str(R(created.json).id);
    cleanup.add(`deactivate ${id}`, () => setActive([id], false, owner));
    expect.soft(id).toMatch(/^dsc_/);
    expect.soft(R(created.json).code).toBe(code);
    expect.soft(R(created.json).redemptions).toBe(0);

    await test.step("listed, duplicate code refused", async () => {
      const l = await owner.get("/commerce/admin/discounts");
      check(idsOf(R(l.json).discounts, "id").includes(id), l, owner, "listed");
      const dup = await finance.post("/commerce/admin/discounts", body({ name: unique("dup") }));
      check(
        dup.status === 409 && dup.code === "already_exists",
        dup,
        finance,
        "duplicate code is already_exists",
      );
    });

    await test.step("applies in a quote at the right percentage", async () => {
      const plain = minor(R((await quote()).json).subtotal);
      const q = ok(await quote(code), owner, "quote with promo");
      const disc = minor(R(q.json).discount);
      expect
        .soft(Math.abs(disc - Math.round(plain * 0.1)), "10% of the subtotal")
        .toBeLessThanOrEqual(1);
      const bad = await quote("NOSUCHCODE");
      check(promoRefused(bad), bad, owner, "unknown promo code is not applied, with a reason");
    });

    await test.step("edit, minimum subtotal, deactivate, reactivate", async () => {
      const e = ok(
        await finance.post("/commerce/admin/discounts", body({ id, value: 1500 })),
        finance,
        "edit value",
      );
      expect.soft(R(e.json).value).toBe(1500);
      expect.soft(R(e.json).id, "edit keeps the id").toBe(id);
      ok(
        await finance.post(
          "/commerce/admin/discounts",
          body({ id, value: 1000, minSubtotalMinor: 10_000_000 }),
        ),
        finance,
        "set minimum subtotal",
      );
      const tooSmall = await quote(code);
      check(promoRefused(tooSmall), tooSmall, owner, "code below the minimum subtotal is refused");
      ok(
        await finance.post("/commerce/admin/discounts", body({ id, minSubtotalMinor: 0 })),
        finance,
        "clear minimum",
      );
      bulkOk(await setActive([id], false), finance, id, "deactivate");
      expect
        .soft(
          arr(R((await owner.get("/commerce/admin/discounts")).json).discounts).find(
            (x) => x.id === id,
          )?.active,
        )
        .toBe(false);
      const off = await quote(code);
      check(promoRefused(off), off, owner, "inactive code is refused");
      bulkOk(await setActive([id], true), finance, id, "reactivate");
      check((await quote(code)).status === 200, off, owner, "reactivated code applies");
      bulkFailed(await setActive([ghost("dsc")], true), finance, ghost("dsc"), "unknown discount");
    });

    await test.step("validation", async () => {
      const mk = (b: Rec) =>
        finance.post(
          "/commerce/admin/discounts",
          body({ code: `E2E${randomUUID().replace(/-/g, "").slice(0, 8)}`.toUpperCase(), ...b }),
        );
      for (const [name, b] of [
        ["percent 0", { value: 0 }],
        // Percent values are basis points (10 000 = 100%).
        ["percent over 100", { value: 10_001 }],
        ["negative value", { value: -5 }],
        ["fractional value", { value: 10.5 }],
        ["fixed without currency", { kind: "fixed", value: 500, currency: null }],
        ["unknown kind", { kind: "bogus" }],
        ["valid until before valid from", { validFrom: day(10), validUntil: day(1) }],
        ["not-a-date", { validFrom: "someday" }],
        ["max redemptions negative", { maxRedemptions: -1 }],
        ["blank name", { name: "  " }],
        ["blank code", { code: "  " }],
      ] as const)
        clientError(await mk(b), finance, name);
      const gone = await finance.post(
        "/commerce/admin/discounts",
        body({ id: ghost("dsc"), code: "E2EGONE1" }),
      );
      check(gone.status === 404, gone, finance, "editing an unknown discount");
      for (const [who, name] of [
        [coach, "coach"],
        [guardian, "guardian"],
      ] as const) {
        refused(
          await who.post("/commerce/admin/discounts", body({ code: "E2EDENY1" })),
          who,
          `${name} creates a discount`,
          [403],
        );
        refused(await setActive([id], false, who), who, `${name} toggles a discount`, [403]);
      }
    });
  });
});

// ===== disputes ==================================================================================
test.describe("commerce: disputes", () => {
  test("evidence and submission follow the dispute state; others cannot touch them", async ({
    as,
    ids,
    cleanup,
  }) => {
    const c = await context(await cast(as), ids, cleanup);
    const { owner, finance, coach, guardian } = c.P;
    const list = ok(await finance.get("/commerce/admin/disputes"), finance, "list disputes");
    const all = arr(R(list.json).disputes);
    const open = all.find((d) => d.status === "needs_response");
    refused(await coach.get("/commerce/admin/disputes"), coach, "coach lists disputes", [403]);
    refused(
      await guardian.get("/commerce/admin/disputes"),
      guardian,
      "guardian lists disputes",
      [403],
    );

    await test.step("unknown dispute", async () => {
      const ev = (b: Rec) => finance.post(`/commerce/admin/disputes/${ghost("dsp")}/evidence`, b);
      const r = await ev({ kind: "receipt", name: "receipt.pdf" });
      check(r.status === 404, r, finance, "evidence on an unknown dispute");
      const s = await finance.post(`/commerce/admin/disputes/${ghost("dsp")}/submit`, {});
      check(s.status === 404, s, finance, "submit an unknown dispute");
      bulkFailed(
        await finance.post("/commerce/admin/disputes/accept", { disputeIds: [ghost("dsp")] }),
        finance,
        ghost("dsp"),
        "accept an unknown dispute",
      );
      clientError(
        await finance.post("/commerce/admin/disputes/not-an-id/submit", {}),
        finance,
        "malformed id",
      );
    });

    test.skip(
      !open,
      "no dispute awaiting a response in the seed (disputes only come from the Stripe webhook; see the demo card-payment seed)",
    );
    if (!open) return;
    const id = str(open.id);
    await test.step("submitting without evidence is refused", async () => {
      if (arr(open.evidence).length === 0) {
        const s = await finance.post(`/commerce/admin/disputes/${id}/submit`, {});
        check(s.status === 412, s, finance, "no evidence yet: failed_precondition");
      }
    });
    await test.step("add evidence, validate, submit", async () => {
      const before = arr(open.evidence).length;
      const e = ok(
        await finance.post(`/commerce/admin/disputes/${id}/evidence`, {
          kind: "receipt",
          name: unique("receipt"),
        }),
        finance,
        "add evidence",
      );
      expect.soft(arr(R(e.json).evidence)).toHaveLength(before + 1);
      clientError(
        await finance.post(`/commerce/admin/disputes/${id}/evidence`, {
          kind: "selfie",
          name: "x",
        }),
        finance,
        "unknown evidence kind",
      );
      clientError(
        await finance.post(`/commerce/admin/disputes/${id}/evidence`, {
          kind: "receipt",
          name: "  ",
        }),
        finance,
        "blank evidence name",
      );
      refused(
        await coach.post(`/commerce/admin/disputes/${id}/evidence`, { kind: "receipt", name: "x" }),
        coach,
        "coach adds evidence",
        [403],
      );
      const s = ok(await owner.post(`/commerce/admin/disputes/${id}/submit`, {}), owner, "submit");
      expect.soft(R(s.json).status).toBe("under_review");
      const again = await owner.post(`/commerce/admin/disputes/${id}/submit`, {});
      check(again.status === 412, again, owner, "submitting twice");
      const late = await finance.post(`/commerce/admin/disputes/${id}/evidence`, {
        kind: "receipt",
        name: "late",
      });
      check(late.status === 412, late, finance, "evidence after submission");
      bulkFailed(
        await finance.post("/commerce/admin/disputes/accept", { disputeIds: [id] }),
        finance,
        id,
        "accepting a dispute that is already under review",
      );
    });
  });
});

// ===== cases =====================================================================================
test.describe("commerce: resolution cases", () => {
  test("open, reply, internal notes stay internal, assign, transition, resolve with a credit", async ({
    as,
    ids,
    cleanup,
  }) => {
    const c = await context(await cast(as), ids, cleanup);
    const { owner, finance, frontDesk, coach, guardian, athlete } = c.P;
    const subject = unique("case");
    const wallet0 = await walletOf(guardian);
    cleanup.add("restore wallet", async () => {
      const left = (await walletOf(guardian)) - wallet0;
      if (left > 0) await adjust(owner, c.payerId, -left);
    });

    const open = ok(
      await frontDesk.post("/commerce/admin/cases", {
        payerUserId: c.payerId,
        category: "billing",
        subject,
        description: "Charged twice for the same kit.",
      }),
      frontDesk,
      "open case",
    );
    const id = str(R(open.json).id);
    expect.soft(id).toMatch(/^cas_/);
    expect.soft(R(open.json).status).toBe("open");
    expect.soft(R(open.json).priority, "billing defaults to high").toBe("high");
    expect.soft(R(R(open.json).sla).dueAt).toBeTruthy();
    expect.soft(arr(R(open.json).nextStatuses).length).toBeGreaterThan(0);

    await test.step("the payer sees it and replies; an unrelated user cannot", async () => {
      const mine = await guardian.get("/commerce/cases");
      check(idsOf(R(mine.json).cases, "id").includes(id), mine, guardian, "payer lists the case");
      refused(
        await athlete.get(`/commerce/cases/${id}`),
        athlete,
        "non-payer reads the case",
        [403, 404],
        "isolation",
      );
      clientError(
        await guardian.post(`/commerce/cases/${id}/reply`, { body: "   " }),
        guardian,
        "blank reply",
      );
      const r = ok(
        await guardian.post(`/commerce/cases/${id}/reply`, { body: "Please check my statement." }),
        guardian,
        "reply",
      );
      expect
        .soft(arr(R(r.json).notes).some((n) => n.body === "Please check my statement."))
        .toBe(true);
      refused(
        await athlete.post(`/commerce/cases/${id}/reply`, { body: "hello" }),
        athlete,
        "non-payer replies",
        [403, 404],
        "isolation",
      );
    });

    await test.step("internal staff notes never reach the family", async () => {
      const secret = `sentinel-case-${randomUUID().slice(0, 8)}-never-printed`;
      ok(
        await finance.patch(`/commerce/admin/cases/${id}`, {
          note: { body: secret, internal: true },
        }),
        finance,
        "internal note",
      );
      ok(
        await finance.patch(`/commerce/admin/cases/${id}`, {
          note: { body: "We are looking into it.", internal: false },
        }),
        finance,
        "public note",
      );
      const fam = await guardian.get(`/commerce/cases/${id}`);
      check(
        !fam.text.includes(secret),
        fam,
        guardian,
        "internal note leaked to the payer",
        "isolation",
      );
      check(
        fam.text.includes("We are looking into it."),
        fam,
        guardian,
        "public note reaches the payer",
      );
      const list = await guardian.get("/commerce/cases");
      check(
        !list.text.includes(secret),
        list,
        guardian,
        "internal note leaked in the payer's case list",
        "isolation",
      );
    });

    await test.step("assign, priority and legal transitions", async () => {
      const staff = arr(R((await owner.get("/commerce/admin/assignees")).json).assignees);
      const assignee = str(staff[0]?.userId);
      const assign = (caseIds: string[], assigneeUserId: string, who: Actor = owner) =>
        who.post("/commerce/admin/cases/assign", { caseIds, assigneeUserId });
      if (assignee) {
        bulkOk(await assign([id], assignee), owner, id, "assign");
        const row = arr(R((await owner.get("/commerce/admin/cases")).json).cases).find(
          (x) => x.id === id,
        );
        expect.soft(row?.assigneeUserId).toBe(assignee);
        expect.soft(row?.status, "assigning an open case starts it").toBe("in_progress");
        const mine = await owner.get("/commerce/admin/cases", {
          query: { assigneeUserId: assignee, status: "in_progress" },
        });
        check(
          idsOf(R(mine.json).cases, "id").includes(id),
          mine,
          owner,
          "assignee + status filter",
        );
      }
      clientError(
        await assign([id], c.payerId),
        owner,
        "assign to someone who does not handle cases",
      );
      clientError(await assign([], assignee || c.payerId), owner, "assign nothing");
      clientError(
        await assign(
          Array.from({ length: 201 }, () => ghost("cas")),
          assignee || c.payerId,
        ),
        owner,
        "assign over 200",
      );
      bulkFailed(
        await assign([ghost("cas")], assignee || c.payerId),
        owner,
        ghost("cas"),
        "assign unknown case",
      );
      refused(
        await assign([id], assignee || c.payerId, coach),
        coach,
        "coach assigns cases",
        [403],
      );
      const hi = ok(
        await finance.patch(`/commerce/admin/cases/${id}`, { priority: "low" }),
        finance,
        "priority",
      );
      expect.soft(R(hi.json).priority).toBe("low");
      const bad = await finance.patch(`/commerce/admin/cases/${id}`, { status: "closed" });
      check(bad.status === 412, bad, finance, "in_progress -> closed is not allowed");
      clientError(
        await finance.patch(`/commerce/admin/cases/${id}`, { status: "bogus" }),
        finance,
        "unknown status",
      );
      clientError(
        await finance.patch(`/commerce/admin/cases/${id}`, { priority: "urgent" }),
        finance,
        "unknown priority",
      );
      ok(
        await finance.patch(`/commerce/admin/cases/${id}`, { status: "awaiting_family" }),
        finance,
        "awaiting_family",
      );
    });

    await test.step("resolve with a wallet credit, then close", async () => {
      const noOutcome = await finance.patch(`/commerce/admin/cases/${id}`, { status: "resolved" });
      check(
        noOutcome.status >= 400 && noOutcome.status < 500,
        noOutcome,
        finance,
        "resolving without an outcome is refused",
      );
      const r = ok(
        await finance.patch(`/commerce/admin/cases/${id}`, {
          status: "resolved",
          outcome: {
            kind: "credit",
            amount: { amountMinor: 1_500, currency: c.currency },
            summary: "Goodwill credit",
          },
        }),
        finance,
        "resolve",
      );
      expect.soft(R(r.json).status).toBe("resolved");
      expect.soft(R(r.json).resolvedAt).toBeTruthy();
      await expect
        .poll(() => walletOf(guardian), { message: "credit outcome reaches the wallet" })
        .toBe(wallet0 + 1_500);
      ok(
        await finance.patch(`/commerce/admin/cases/${id}`, { status: "closed" }),
        finance,
        "close",
      );
      const reply = await guardian.post(`/commerce/cases/${id}/reply`, { body: "Thanks" });
      check(reply.status === 412, reply, guardian, "reply to a closed case");
      const reopen = await finance.patch(`/commerce/admin/cases/${id}`, { status: "in_progress" });
      check(reopen.status === 412, reopen, finance, "a closed case cannot reopen");
    });

    await test.step("validation and roles", async () => {
      const mk = (b: Rec, who: Actor = finance) =>
        who.post("/commerce/admin/cases", {
          payerUserId: c.payerId,
          category: "billing",
          subject: "Valid subject",
          description: "A long enough description.",
          ...b,
        });
      clientError(await mk({ category: "weather" }), finance, "unknown category");
      clientError(await mk({ priority: "urgent" }), finance, "unknown priority");
      clientError(await mk({ subject: " " }), finance, "blank subject");
      clientError(await mk({ payerUserId: ghost("ath") }), finance, "payer id of the wrong kind");
      refused(await mk({}, coach), coach, "coach opens a case", [403]);
      refused(await mk({}, guardian), guardian, "guardian uses the staff endpoint", [403]);
      const fam = (b: Rec) =>
        guardian.post("/commerce/cases", {
          category: "billing",
          subject: "My question",
          description: "Please explain this charge.",
          ...b,
        });
      clientError(await fam({ subject: "x" }), guardian, "family: short subject");
      clientError(await fam({ description: "short" }), guardian, "family: short description");
      const other = await fam({ orderId: ghost("ord") });
      check(other.status === 404, other, guardian, "family: case about an unknown order");
    });
  });
});

// ===== memberships ===============================================================================
test.describe("commerce: memberships", () => {
  test("payer pause/resume and cancel-at-period-end/reactivate; staff pause/resume; guards", async ({
    as,
    ids,
    cleanup,
  }) => {
    const c = await context(await cast(as), ids, cleanup);
    const { owner, finance, coach, guardian, athlete } = c.P;
    const fam = ok(await guardian.get("/commerce/family"), guardian, "family home");
    const mine = arr(R(fam.json).memberships).find(
      (m) => m.youPay === true && m.status === "active",
    );
    const board = R((await owner.get("/commerce/admin/memberships")).json);
    expect.soft(Array.isArray(board.rows) && Array.isArray(board.plans), "board shape").toBe(true);
    refused(await coach.get("/commerce/admin/memberships"), coach, "coach board", [403]);
    refused(await guardian.get("/commerce/admin/memberships"), guardian, "guardian board", [403]);
    const filtered = await owner.get("/commerce/admin/memberships", {
      query: { status: "paused" },
    });
    check(
      arr(R(filtered.json).rows).every((r) => R(r.membership).status === "paused"),
      filtered,
      owner,
      "status filter only returns paused",
    );

    await test.step("unknown membership and bad actions", async () => {
      const g = await owner.put(`/commerce/admin/memberships/${ghost("mem")}`, { kind: "pause" });
      check(g.status === 404, g, owner, "staff update of an unknown membership");
      clientError(
        await owner.put(`/commerce/admin/memberships/${ghost("mem")}`, { kind: "explode" }),
        owner,
        "unknown kind",
      );
      const ga = await guardian.put(`/commerce/memberships/${ghost("mem")}/action`, {
        action: "pause",
      });
      check(ga.status === 404, ga, guardian, "payer action on an unknown membership");
      clientError(
        await guardian.put(`/commerce/memberships/${ghost("mem")}/action`, { action: "explode" }),
        guardian,
        "unknown action",
      );
    });

    test.skip(!mine, "the guardian pays for no active membership in the seed");
    if (!mine) return;
    const id = str(mine.id);
    const status = async () =>
      str(
        arr(R((await guardian.get("/commerce/memberships")).json).memberships).find(
          (m) => m.id === id,
        )?.status,
      );
    const act = (action: string, who: Actor = guardian) =>
      who.put(`/commerce/memberships/${id}/action`, { action });

    await test.step("a non-payer cannot change it", async () => {
      refused(await act("pause", athlete), athlete, "non-payer pauses", [403, 404], "isolation");
      refused(
        await owner.put(`/commerce/memberships/${id}/action`, { action: "pause" }),
        owner,
        "staff use the payer endpoint",
        [403, 404],
      );
      refused(
        await coach.put(`/commerce/admin/memberships/${id}`, { kind: "pause" }),
        coach,
        "coach staff update",
        [403],
      );
    });

    cleanup.add("resume membership", async () => {
      await owner.put(`/commerce/admin/memberships/${id}`, { kind: "resume" });
      await act("reactivate");
    });

    await test.step("pause -> resume by the payer", async () => {
      const p = ok(await act("pause"), guardian, "pause");
      expect.soft(R(p.json).status).toBe("paused");
      expect.soft(await status()).toBe("paused");
      const again = await act("pause");
      check(again.status === 412, again, guardian, "pausing a paused membership");
      expect.soft(R(ok(await act("resume"), guardian, "resume").json).status).toBe("active");
    });

    await test.step("cancel at period end -> reactivate", async () => {
      const x = ok(await act("cancel_at_period_end"), guardian, "cancel at period end");
      expect.soft(R(x.json).cancelAtPeriodEnd).toBe(true);
      expect.soft(R(x.json).status, "still active until the period ends").toBe("active");
      const back = ok(await act("reactivate"), guardian, "reactivate");
      expect.soft(R(back.json).cancelAtPeriodEnd).toBe(false);
    });

    await test.step("staff pause -> resume with a reason", async () => {
      const p = ok(
        await owner.put(`/commerce/admin/memberships/${id}`, { kind: "pause", reason: "e2e" }),
        owner,
        "staff pause",
      );
      expect.soft(R(R(p.json).membership).status).toBe("paused");
      const r = ok(
        await finance.put(`/commerce/admin/memberships/${id}`, { kind: "resume" }),
        finance,
        "staff resume",
      );
      expect.soft(R(R(r.json).membership).status).toBe("active");
    });

    await test.step("change plan needs a plan and is reversible", async () => {
      clientError(
        await owner.put(`/commerce/admin/memberships/${id}`, { kind: "change_plan" }),
        owner,
        "change_plan without planId",
      );
      const planOf = str(R(mine).planId) || str(R(R(mine).plan).id);
      const other = arr(board.plans).find((p) => p.id !== planOf);
      if (other && planOf) {
        const r = await owner.put(`/commerce/admin/memberships/${id}`, {
          kind: "change_plan",
          planId: str(other.id),
        });
        check(r.status === 200, r, owner, "change plan");
        await owner.put(`/commerce/admin/memberships/${id}`, {
          kind: "change_plan",
          planId: planOf,
        });
      }
    });

    await test.step("freeze validation", async () => {
      const fz = (b: Rec, who: Actor = guardian) =>
        who.put(`/commerce/memberships/${id}/freeze`, {
          from: day(10),
          until: day(17),
          reason: "e2e",
          ...b,
        });
      for (const [name, b] of [
        ["until before from", { from: day(20), until: day(10) }],
        ["from in the past", { from: day(-5), until: day(2) }],
        ["too long a freeze", { from: day(10), until: day(400) }],
        ["not dates", { from: "later", until: "much later" }],
      ] as const) {
        const r = await fz(b);
        check(r.status >= 400 && r.status < 500 && !!r.code, r, guardian, `freeze: ${name}`);
      }
      refused(await fz({}, athlete), athlete, "non-payer freezes", [403, 404], "isolation");
      expect.soft(await status()).toBe("active");
    });
  });
});

// ===== membership plans + settings ================================================================
test.describe("commerce: plans and settings", () => {
  test("membership plans: create, edit, visibility, validation", async ({ as, ids, cleanup }) => {
    const c = await context(await cast(as), ids, cleanup);
    const { owner, coach, guardian } = c.P;
    const body = (b: Rec = {}) => ({
      name: unique("plan"),
      cadence: "monthly",
      priceMinor: 15_000,
      currency: c.currency,
      description: "e2e plan",
      active: true,
      ...b,
    });
    const created = ok(await owner.post("/commerce/admin/plans", body()), owner, "create plan");
    const id = str(R(created.json).id);
    cleanup.add(`retire plan ${id}`, () =>
      owner.post("/commerce/admin/plans", body({ id, active: false })),
    );
    expect.soft(id).toMatch(/^pln_/);
    expect.soft(minor(R(created.json).price)).toBe(15_000);
    const fam = await guardian.get("/commerce/plans");
    check(
      idsOf(R(fam.json).plans, "id").includes(id),
      fam,
      guardian,
      "active plan is visible to families",
    );
    const edited = ok(
      await owner.post(
        "/commerce/admin/plans",
        body({ id, priceMinor: 16_000, cadence: "termly" }),
      ),
      owner,
      "edit plan",
    );
    expect.soft(R(edited.json).id).toBe(id);
    expect.soft(minor(R(edited.json).price)).toBe(16_000);
    expect.soft(R(edited.json).cadence).toBe("termly");
    ok(
      await owner.post("/commerce/admin/plans", body({ id, active: false })),
      owner,
      "retire plan",
    );
    const after = await guardian.get("/commerce/plans");
    check(
      !idsOf(R(after.json).plans, "id").includes(id),
      after,
      guardian,
      "a retired plan is hidden from families",
    );

    clientError(
      await owner.post("/commerce/admin/plans", body({ cadence: "weekly" })),
      owner,
      "unknown cadence",
    );
    clientError(
      await owner.post("/commerce/admin/plans", body({ priceMinor: -1 })),
      owner,
      "negative price",
    );
    clientError(
      await owner.post("/commerce/admin/plans", body({ priceMinor: 9.5 })),
      owner,
      "fractional price",
    );
    clientError(
      await owner.post("/commerce/admin/plans", body({ currency: "usd" })),
      owner,
      "lower-case currency",
    );
    clientError(
      await owner.post("/commerce/admin/plans", body({ name: "  " })),
      owner,
      "blank name",
    );
    const gone = await owner.post("/commerce/admin/plans", body({ id: ghost("pln") }));
    check(gone.status === 404, gone, owner, "edit an unknown plan");
    refused(
      await coach.post("/commerce/admin/plans", body()),
      coach,
      "coach creates a plan",
      [403],
    );
    refused(
      await guardian.post("/commerce/admin/plans", body()),
      guardian,
      "guardian creates a plan",
      [403],
    );
  });

  test("settings: round-trip, validation, roles", async ({ as, ids, cleanup }) => {
    const c = await context(await cast(as), ids, cleanup);
    const { owner, coach, guardian } = c.P;
    const read = async () => R((await owner.get("/commerce/admin/settings")).json);
    const s0 = await read();
    const due0 = num(s0.invoiceDueDays);
    const patch = (p: Rec, who: Actor = owner) =>
      who.patch("/commerce/admin/settings", { patch: p });
    cleanup.add("restore settings", () =>
      patch({ invoiceDueDays: due0, maxInstalments: num(s0.maxInstalments) }),
    );

    const r = ok(await patch({ invoiceDueDays: due0 + 1 }), owner, "patch invoiceDueDays");
    expect.soft(num(R(r.json).invoiceDueDays)).toBe(due0 + 1);
    expect.soft(num((await read()).invoiceDueDays), "read-after-write").toBe(due0 + 1);
    expect.soft((await read()).currency, "untouched fields stay").toBe(s0.currency);
    const noop = await patch({});
    check(noop.status === 200, noop, owner, "an empty patch is a no-op");

    clientError(await patch({ maxInstalments: 1 }), owner, "maxInstalments below 2");
    clientError(await patch({ maxInstalments: 13 }), owner, "maxInstalments above 12");
    clientError(
      await patch({ refundApprovalThreshold: { amountMinor: -1, currency: c.currency } }),
      owner,
      "negative refund threshold",
    );
    clientError(
      await patch({ refundApprovalThreshold: { amountMinor: 10.5, currency: c.currency } }),
      owner,
      "fractional refund threshold",
    );
    expect
      .soft(num((await read()).invoiceDueDays), "refused patches change nothing")
      .toBe(due0 + 1);
    refused(await patch({ invoiceDueDays: 1 }, coach), coach, "coach patches settings", [403]);
    refused(
      await patch({ invoiceDueDays: 1 }, guardian),
      guardian,
      "guardian patches settings",
      [403],
    );
  });

  test("zatca: preview and profile guard rails", async ({ as, ids, cleanup }) => {
    const c = await context(await cast(as), ids, cleanup, { athlete: true });
    const { owner, coach, guardian } = c.P;
    const inv = await newInvoice(c, 2_000);
    const p = await owner.get("/commerce/admin/zatca/preview", {
      query: { invoiceId: str(inv.id) },
    });
    check(
      p.status === 200 || p.status === 412,
      p,
      owner,
      "preview: ready data or failed_precondition (no profile), never 5xx",
    );
    const g = await owner.get("/commerce/admin/zatca/preview", {
      query: { invoiceId: ghost("inv") },
    });
    check(g.status === 404, g, owner, "preview of an unknown invoice");
    clientError(
      await owner.get("/commerce/admin/zatca/preview"),
      owner,
      "preview needs an invoice or order",
    );
    clientError(
      await owner.put("/commerce/admin/zatca/profiles/not-an-id", { enabled: true }),
      owner,
      "malformed profile body",
    );
    refused(
      await coach.get("/commerce/admin/zatca/preview", { query: { invoiceId: str(inv.id) } }),
      coach,
      "coach preview",
      [403],
    );
    refused(
      await guardian.get("/commerce/admin/zatca/preview", { query: { invoiceId: str(inv.id) } }),
      guardian,
      "guardian preview",
      [403],
    );
  });
});

// ===== payment methods + Stripe Connect (demo mode) ===============================================
test.describe("commerce: payment methods and Connect", () => {
  test("card setup, save, default, autopay, remove, validation", async ({ as, ids, cleanup }) => {
    const c = await context(await cast(as), ids, cleanup);
    const { guardian, athlete } = c.P;
    const setup = ok(await guardian.post("/commerce/card-setup", {}), guardian, "card setup");
    expect.soft(["fake", "stripe"]).toContain(R(setup.json).provider);
    expect.soft(str(R(setup.json).setupIntentRef)).not.toBe("");
    expect
      .soft(
        str(R(setup.json).clientSecret),
        "a client secret is returned once (value not asserted or printed)",
      )
      .not.toBe("");

    const card = (b: Rec = {}) => ({
      provider: "stripe",
      providerRef: `pm_e2e${randomUUID().replace(/-/g, "").slice(0, 12)}`,
      brand: "visa",
      last4: "4242",
      expMonth: 12,
      expYear: new Date().getFullYear() + 3,
      makeDefault: false,
      ...b,
    });
    const listed = async () =>
      arr(R((await guardian.get("/commerce/payment-methods")).json).methods);
    const a = ok(await guardian.post("/commerce/payment-methods", card()), guardian, "save card A");
    const b = ok(
      await guardian.post(
        "/commerce/payment-methods",
        card({ brand: "mastercard", last4: "4444" }),
      ),
      guardian,
      "save card B",
    );
    const idA = str(R(a.json).id);
    const idB = str(R(b.json).id);
    for (const mid of [idA, idB])
      cleanup.add(`remove ${mid}`, () =>
        guardian.put(`/commerce/payment-methods/${mid}/remove`, {}),
      );
    expect.soft(idA).toMatch(/^pmt_/);
    expect.soft(R(a.json).last4).toBe("4242");
    expect
      .soft(JSON.stringify(R(a.json)), "no card number or CVC is stored or returned")
      .not.toMatch(/\b\d{13,19}\b/);

    const setDefault = await guardian.put(`/commerce/payment-methods/${idB}/default`, {});
    check(
      arr(R(setDefault.json).methods).find((m) => m.id === idB)?.isDefault === true,
      setDefault,
      guardian,
      "default switches to B",
    );
    expect
      .soft(
        (await listed()).filter((m) => m.isDefault),
        "exactly one default",
      )
      .toHaveLength(1);
    const auto = await guardian.put(`/commerce/payment-methods/${idB}/autopay`, { enabled: true });
    check(
      arr(R(auto.json).methods).find((m) => m.id === idB)?.autopay === true,
      auto,
      guardian,
      "autopay on",
    );
    ok(await guardian.put(`/commerce/payment-methods/${idA}/remove`, {}), guardian, "remove A");
    expect.soft((await listed()).map((m) => m.id)).not.toContain(idA);

    refused(
      await athlete.put(`/commerce/payment-methods/${idB}/default`, {}),
      athlete,
      "non-owner sets default",
      [403, 404],
      "isolation",
    );
    refused(
      await athlete.put(`/commerce/payment-methods/${idB}/remove`, {}),
      athlete,
      "non-owner removes a card",
      [403, 404],
      "isolation",
    );
    expect
      .soft(
        (await listed()).map((m) => m.id),
        "a refused removal leaves the card",
      )
      .toContain(idB);
    const gone = await guardian.put(`/commerce/payment-methods/${ghost("pmt")}/default`, {});
    check(gone.status === 404, gone, guardian, "default on an unknown card");

    for (const [name, b2] of [
      ["expired card", { expYear: new Date().getFullYear() - 2 }],
      ["month 13", { expMonth: 13 }],
      ["month 0", { expMonth: 0 }],
      ["short last4", { last4: "12" }],
      ["non-digit last4", { last4: "abcd" }],
      ["unknown provider", { provider: "paypal" }],
      ["blank reference", { providerRef: " " }],
    ] as const) {
      const r = await guardian.post("/commerce/payment-methods", card(b2));
      check(r.status >= 400 && r.status < 500 && !!r.code, r, guardian, `save card: ${name}`);
    }
  });

  test("Connect onboarding and payouts are staff only; webhooks reject unsigned calls", async ({
    as,
    ids,
    cleanup,
    anon,
  }) => {
    const c = await context(await cast(as), ids, cleanup);
    const { owner, coach, guardian, athlete } = c.P;
    const status = ok(await owner.get("/commerce/admin/connect"), owner, "connect status");
    expect
      .soft(["not_started", "onboarding", "restricted", "active"])
      .toContain(R(status.json).state);
    expect.soft(typeof R(status.json).chargesEnabled).toBe("boolean");
    const onboard = (b: Rec, who: Actor = owner) =>
      who.post("/commerce/admin/connect/onboarding", {
        returnUrl: "http://localhost:3000/billing",
        refreshUrl: "http://localhost:3000/billing",
        country: "AE",
        ...b,
      });
    const o = await onboard({});
    check(
      o.status === 200 && str(R(o.json).url) !== "" && !!R(R(o.json).status).state,
      o,
      owner,
      "onboarding returns a link and status",
    );
    clientError(await onboard({ returnUrl: "javascript:alert(1)" }), owner, "non-http return URL");
    clientError(await onboard({ refreshUrl: "" }), owner, "blank refresh URL");
    clientError(await onboard({ country: "XX" }), owner, "unknown country");
    const payouts = await owner.get("/commerce/admin/connect/payouts");
    check(Array.isArray(R(payouts.json).payouts), payouts, owner, "payouts list");
    for (const who of [coach, guardian, athlete]) {
      refused(await who.get("/commerce/admin/connect"), who, "connect status", [403]);
      refused(await onboard({}, who), who, "connect onboarding", [403]);
      refused(await who.get("/commerce/admin/connect/payouts"), who, "payouts", [403]);
    }

    const hook = actor(anon, "anonymous");
    // 4xx with a signing secret configured; 503 "webhook not configured" without one (local dev).
    const refusedHook = (s: number) => (s >= 400 && s < 500) || s === 503;
    for (const path of ["/webhooks/stripe", "/webhooks/stripe/connect"]) {
      const none = await hook.call("POST", path, {
        rawBody: '{"id":"evt_e2e","type":"ping"}',
        headers: { "content-type": "application/json" },
        idempotencyKey: false,
      });
      check(
        refusedHook(none.status),
        none,
        hook,
        `${path}: unsigned webhook is refused (4xx, or 503 without a local secret)`,
        "isolation",
      );
      const bad = await hook.call("POST", path, {
        rawBody: '{"id":"evt_e2e","type":"ping"}',
        headers: { "content-type": "application/json", "stripe-signature": "t=1,v1=deadbeef" },
        idempotencyKey: false,
      });
      check(
        refusedHook(bad.status),
        bad,
        hook,
        `${path}: bad signature is refused (4xx, or 503 without a local secret)`,
        "isolation",
      );
    }
  });
});

// ===== role matrix ================================================================================
const OFFICE: PersonaKey[] = ["owner", "admin", "finance"];
const DESK: PersonaKey[] = ["owner", "admin", "finance", "frontDesk"];
const NO_MONEY: PersonaKey[] = ["coach", "guardian", "athlete", "medical"];

test.describe("commerce: role matrix", () => {
  const reads: [string, PersonaKey[], string][] = [
    ["/commerce/admin/invoices", OFFICE, "invoices"],
    ["/commerce/admin/ledger/summary", OFFICE, "summaries"],
    ["/commerce/admin/dunning", OFFICE, "rows"],
    ["/commerce/admin/settings", OFFICE, "currency"],
    ["/commerce/admin/orders", DESK, "orders"],
    ["/commerce/admin/products", DESK, "products"],
    ["/commerce/admin/memberships", DESK, "rows"],
    ["/commerce/admin/payers", DESK, "payers"],
    ["/commerce/admin/refunds", DESK, "refunds"],
    ["/commerce/admin/returns", DESK, "returns"],
    ["/commerce/admin/cases", DESK, "cases"],
    ["/commerce/admin/assignees", DESK, "assignees"],
    ["/commerce/admin/disputes", OFFICE, "disputes"],
    ["/commerce/admin/discounts", OFFICE, "discounts"],
    ["/commerce/admin/payment-plans", OFFICE, "plans"],
    ["/commerce/admin/wallets", OFFICE, "wallets"],
    ["/commerce/admin/wallet-activity", OFFICE, "activity"],
  ];

  test("console reads: allowed roles get 200 with the documented key; money-less roles get 403", async ({
    as,
    ids,
    cleanup,
  }) => {
    const c = await context(await cast(as), ids, cleanup);
    for (const [path, allowed, key] of reads)
      for (const k of Object.keys(PERSONAS) as PersonaKey[]) {
        const who = c.P[k];
        const r = await who.get(path);
        if (allowed.includes(k))
          check(r.status === 200 && key in R(r.json), r, who, `${k} reads ${path}`);
        else if (NO_MONEY.includes(k)) refused(r, who, `${k} reads ${path}`, [403]);
        else check(r.status < 500, r, who, `${k} reads ${path} (unspecified: only no 5xx)`);
      }
  });

  test("console writes: money-less roles are refused before anything changes", async ({
    as,
    ids,
    cleanup,
  }) => {
    const c = await context(await cast(as), ids, cleanup);
    const writes: [Method, string, Rec][] = [
      [
        "POST",
        "/commerce/admin/invoices",
        { athleteId: ghost("ath"), description: "x", amountMinor: 100, dueOn: day(2) },
      ],
      ["POST", "/commerce/admin/invoices/void", { invoiceIds: [ghost("inv")], reason: "x" }],
      ["POST", "/commerce/admin/invoices/remind", { invoiceIds: [ghost("inv")] }],
      [
        "POST",
        `/commerce/admin/invoices/${ghost("inv")}/payments`,
        { method: "cash", amountMinor: 1, reference: "R-1" },
      ],
      ["POST", "/commerce/admin/orders", { payerUserId: c.payerId, lines: [], submit: false }],
      ["POST", "/commerce/admin/orders/transition", { orderIds: [ghost("ord")], to: "cancelled" }],
      [
        "POST",
        `/commerce/admin/orders/${ghost("ord")}/desk-payment`,
        { method: "cash", reference: "R-12" },
      ],
      [
        "POST",
        "/commerce/admin/refunds",
        { orderId: ghost("ord"), amountMinor: 100, destination: "wallet", reason: "x", note: "" },
      ],
      ["POST", "/commerce/admin/refunds/decide", { refundIds: [ghost("rfd")], approve: true }],
      ["POST", "/commerce/admin/returns/advance", { returnIds: [ghost("rtn")], to: "approved" }],
      ["POST", `/commerce/admin/disputes/${ghost("dsp")}/submit`, {}],
      ["POST", "/commerce/admin/disputes/accept", { disputeIds: [ghost("dsp")] }],
      [
        "POST",
        "/commerce/admin/cases",
        { payerUserId: c.payerId, category: "billing", subject: "abc", description: "abcdefghijk" },
      ],
      [
        "POST",
        "/commerce/admin/cases/assign",
        { caseIds: [ghost("cas")], assigneeUserId: c.payerId },
      ],
      [
        "POST",
        "/commerce/admin/wallets/adjust",
        { payerUserId: c.payerId, amountMinor: 1, source: "promo", reason: "x" },
      ],
      [
        "POST",
        "/commerce/admin/discounts",
        {
          name: "x",
          code: "E2EROLE1",
          kind: "percent",
          value: 5,
          currency: null,
          appliesTo: ["membership", "session_pack", "camp", "event", "kit"],
          validFrom: null,
          validUntil: null,
          maxRedemptions: null,
          perPayerLimit: null,
          minSubtotalMinor: 0,
          active: true,
        },
      ],
      ["PUT", "/commerce/admin/discounts/active", { ids: [ghost("dsc")], active: false }],
      [
        "POST",
        "/commerce/admin/payment-plans",
        {
          invoiceId: ghost("inv"),
          count: 2,
          firstDueOn: day(5),
          interval: "monthly",
          autopay: false,
        },
      ],
      ["POST", "/commerce/admin/payment-plans/cancel", { planIds: [ghost("ipl")] }],
      ["POST", "/commerce/admin/products", productBody("e2e-role", 100, c.currency)],
      [
        "POST",
        "/commerce/admin/plans",
        {
          name: "x",
          cadence: "monthly",
          priceMinor: 1,
          currency: c.currency,
          description: "x",
          active: false,
        },
      ],
      ["PUT", `/commerce/admin/memberships/${ghost("mem")}`, { kind: "pause" }],
      ["PATCH", "/commerce/admin/settings", { patch: {} }],
    ];
    for (const [method, path, body] of writes)
      for (const k of NO_MONEY) {
        const who = c.P[k];
        refused(await who.call(method, path, { body }), who, `${k} ${method} ${path}`, [403]);
      }
  });

  test("family endpoints: the guardian reads 200; anonymous callers get 401 on every money endpoint", async ({
    as,
    ids,
    cleanup,
    anon,
  }) => {
    const c = await context(await cast(as), ids, cleanup);
    const family = [
      "/commerce/family",
      "/commerce/wallet",
      "/commerce/payment-methods",
      "/commerce/invoices",
      "/commerce/orders",
      "/commerce/memberships",
      "/commerce/cases",
      "/commerce/plans",
      "/commerce/family/invoices",
    ];
    for (const path of family) {
      const r = await c.P.guardian.get(path);
      check(r.status === 200, r, c.P.guardian, `guardian reads ${path}`);
      for (const k of ["owner", "coach", "athlete", "medical"] as const) {
        const o = await c.P[k].get(path);
        check(o.status < 500, o, c.P[k], `${k} reads ${path} (no 5xx)`);
      }
    }
    const a = actor(anon, "anonymous");
    for (const path of [...family, ...reads.map((r) => r[0])]) {
      const r = await a.get(path);
      check(r.status === 401, r, a, `anonymous GET ${path} is 401`, "isolation");
    }
    for (const path of [
      "/commerce/pay",
      "/commerce/returns",
      "/commerce/cases",
      "/commerce/admin/invoices",
      "/commerce/admin/wallets/adjust",
    ]) {
      const r = await a.post(path, {});
      check(r.status === 401, r, a, `anonymous POST ${path} is 401`, "isolation");
    }
  });
});

// ===== idempotency ================================================================================
test.describe("commerce: idempotency", () => {
  test("same key + same body replays; same key + other body is refused; no key is a 400", async ({
    as,
    ids,
    cleanup,
  }) => {
    const c = await context(await cast(as), ids, cleanup, { athlete: true });
    const { owner, finance, guardian } = c.P;
    const key = `e2e-${randomUUID()}`;
    const desc = unique("idem");
    const body = {
      athleteId: c.athleteId,
      payerUserId: c.payerId,
      description: desc,
      amountMinor: 3_300,
      dueOn: day(5),
    };

    const first = ok(
      await finance.post("/commerce/admin/invoices", body, { idempotencyKey: key }),
      finance,
      "first call",
    );
    const id = str(R(first.json).id);
    cleanup.add(`void ${id}`, () => bulkVoid(owner, [id]));
    const second = ok(
      await finance.post("/commerce/admin/invoices", body, { idempotencyKey: key }),
      finance,
      "replay",
    );
    expect.soft(R(second.json).id, "replay returns the same invoice").toBe(id);
    const rows = arr(
      R((await finance.get("/commerce/admin/invoices", { query: { payerUserId: c.payerId } })).json)
        .invoices,
    ).filter((x) => str(arr(x.lines)[0]?.description) === desc);
    expect.soft(rows, "exactly one invoice exists").toHaveLength(1);
    const clash = await finance.post(
      "/commerce/admin/invoices",
      { ...body, amountMinor: 3_400 },
      { idempotencyKey: key },
    );
    check(clash.status === 412, clash, finance, "same key, different body is failed_precondition");
    clientError(
      await finance.post("/commerce/admin/invoices", body, { idempotencyKey: false }),
      finance,
      "missing Idempotency-Key",
    );
    clientError(
      await finance.post("/commerce/admin/invoices", body, { idempotencyKey: "short" }),
      finance,
      "Idempotency-Key too short",
    );
    clientError(
      await finance.post("/commerce/admin/invoices", body, {
        idempotencyKey: "has spaces in the key!",
      }),
      finance,
      "Idempotency-Key bad characters",
    );

    await test.step("manual payment applies once", async () => {
      const k = `e2e-${randomUUID()}`;
      const pay = { method: "cash", amountMinor: 1_000, reference: unique("cash") };
      ok(
        await finance.post(`/commerce/admin/invoices/${id}/payments`, pay, { idempotencyKey: k }),
        finance,
        "pay",
      );
      ok(
        await finance.post(`/commerce/admin/invoices/${id}/payments`, pay, { idempotencyKey: k }),
        finance,
        "pay replay",
      );
      const row = arr(
        R(
          (await finance.get("/commerce/admin/invoices", { query: { payerUserId: c.payerId } }))
            .json,
        ).invoices,
      ).find((x) => x.id === id);
      expect.soft(minor(row?.total) - minor(row?.amountDue), "paid exactly once").toBe(1_000);
    });

    await test.step("wallet credit applies once", async () => {
      const w0 = await walletOf(guardian);
      cleanup.add("restore wallet", async () => {
        const left = (await walletOf(guardian)) - w0;
        if (left > 0) await adjust(owner, c.payerId, -left);
      });
      const k = `e2e-${randomUUID()}`;
      const b = { payerUserId: c.payerId, amountMinor: 900, source: "promo", reason: "e2e idem" };
      ok(
        await finance.post("/commerce/admin/wallets/adjust", b, { idempotencyKey: k }),
        finance,
        "credit",
      );
      ok(
        await finance.post("/commerce/admin/wallets/adjust", b, { idempotencyKey: k }),
        finance,
        "credit replay",
      );
      expect.soft(await walletOf(guardian), "credited once").toBe(w0 + 900);
    });

    await test.step("order create, desk payment and refund apply once", async () => {
      const productId = await newKit(c, c.threshold + 20_000);
      const k = `e2e-${randomUUID()}`;
      const ob = { payerUserId: c.payerId, lines: linesOf(productId), submit: true };
      const a = ok(
        await owner.post("/commerce/admin/orders", ob, { idempotencyKey: k }),
        owner,
        "order",
      );
      const b = ok(
        await owner.post("/commerce/admin/orders", ob, { idempotencyKey: k }),
        owner,
        "order replay",
      );
      const oid = str(R(a.json).id);
      expect.soft(R(b.json).id).toBe(oid);
      // List rows carry a summary, not lines: the new kit's unique name identifies its orders.
      const summary = str(arr(R(a.json).lines)[0]?.description);
      const mine = arr(
        R(
          (
            await owner.get("/commerce/admin/orders", {
              query: { payerUserId: c.payerId, kind: "kit" },
            })
          ).json,
        ).orders,
      ).filter((x) => x.summary === summary);
      expect.soft(summary, "order line description").not.toBe("");
      expect.soft(mine, "one order").toHaveLength(1);

      const dk = `e2e-${randomUUID()}`;
      const dp = { method: "cash", reference: unique("rcpt") };
      ok(
        await owner.post(`/commerce/admin/orders/${oid}/desk-payment`, dp, { idempotencyKey: dk }),
        owner,
        "desk payment",
      );
      const dp2 = await owner.post(`/commerce/admin/orders/${oid}/desk-payment`, dp, {
        idempotencyKey: dk,
      });
      check(dp2.status === 200, dp2, owner, "desk payment replay answers the recorded result");
      const total = minor(R((await owner.get(`/commerce/admin/orders/${oid}`)).json).paidAtDesk);
      expect.soft(total, "paid once").toBe(minor(R(a.json).total));

      const rk = `e2e-${randomUUID()}`;
      const rb = { orderId: oid, amountMinor: 700, destination: "wallet", reason: "e2e", note: "" };
      const r1 = ok(
        await finance.post("/commerce/admin/refunds", rb, { idempotencyKey: rk }),
        finance,
        "refund",
      );
      const r2 = ok(
        await finance.post("/commerce/admin/refunds", rb, { idempotencyKey: rk }),
        finance,
        "refund replay",
      );
      expect.soft(R(r2.json).id).toBe(R(r1.json).id);
      const n = arr(R((await owner.get("/commerce/admin/refunds")).json).refunds).filter(
        (x) => x.orderId === oid,
      );
      expect.soft(n, "one refund").toHaveLength(1);
      expect
        .soft(minor(R((await owner.get(`/commerce/admin/orders/${oid}`)).json).refunded))
        .toBe(700);
    });
  });
});

// ===== tenant isolation ===========================================================================
test.describe("commerce: tenant isolation (tenant B = the seeded owner acting in Ace Tennis Club)", () => {
  test("B lists none of A's rows and cannot read or change A's records", async ({
    as,
    ids,
    cleanup,
    tenantB,
  }) => {
    const c = await context(await cast(as), ids, cleanup, { athlete: true });
    const { owner, finance, guardian } = c.P;
    const B = actor(tenantB, "tenantB");
    const w0 = await walletOf(guardian);
    cleanup.add("restore wallet", async () => {
      const left = (await walletOf(guardian)) - w0;
      if (left > 0) await adjust(owner, c.payerId, -left);
    });

    // Tenant A's records.
    const inv = await newInvoice(c, 6_000);
    const invId = str(inv.id);
    const order = await paidKitOrder(c, { priceMinor: c.threshold + 25_000, fulfil: true });
    const kitId = order.productId;
    const pending = ok(
      await finance.post("/commerce/admin/refunds", {
        orderId: order.id,
        amountMinor: c.threshold + 1,
        destination: "wallet",
        reason: "e2e",
        note: "",
      }),
      finance,
      "pending refund",
    );
    const refundId = str(R(pending.json).id);
    const ret = ok(
      await guardian.post("/commerce/returns", {
        orderId: order.id,
        lineId: order.lineId,
        quantity: 1,
        reason: "other",
        resolution: "refund",
        note: "",
      }),
      guardian,
      "return",
    );
    const returnId = str(R(ret.json).id);
    const cs = ok(
      await finance.post("/commerce/admin/cases", {
        payerUserId: c.payerId,
        category: "other",
        subject: unique("case"),
        description: "isolation probe case",
      }),
      finance,
      "case",
    );
    const caseId = str(R(cs.json).id);
    const code = `E2E${randomUUID().replace(/-/g, "").slice(0, 8)}`.toUpperCase();
    const disc = ok(
      await finance.post("/commerce/admin/discounts", {
        name: unique("promo"),
        code,
        kind: "percent",
        value: 5,
        currency: null,
        appliesTo: ["membership", "session_pack", "camp", "event", "kit"],
        validFrom: null,
        validUntil: null,
        maxRedemptions: null,
        perPayerLimit: null,
        minSubtotalMinor: 0,
        active: true,
      }),
      finance,
      "discount",
    );
    const discId = str(R(disc.json).id);
    cleanup.add("deactivate discount", () =>
      finance.put("/commerce/admin/discounts/active", { ids: [discId], active: false }),
    );
    await adjust(finance, c.payerId, 777, "promo");
    const plan = ok(
      await finance.post("/commerce/admin/payment-plans", {
        invoiceId: invId,
        count: 2,
        firstDueOn: day(5),
        interval: "monthly",
        autopay: false,
      }),
      finance,
      "plan",
    );
    const planId = str(R(plan.json).id);
    cleanup.add("cancel plan", () =>
      finance.post("/commerce/admin/payment-plans/cancel", { planIds: [planId] }),
    );
    const memRow = arr(R((await owner.get("/commerce/admin/memberships")).json).rows)[0];
    const memId = str(R(memRow?.membership).id);
    const probe = [invId, order.id, refundId, returnId, caseId, discId, planId, kitId, c.payerId];

    await test.step("every admin list is free of A's ids", async () => {
      for (const path of [
        "invoices",
        "orders",
        "refunds",
        "returns",
        "cases",
        "discounts",
        "payment-plans",
        "products",
        "memberships",
        "disputes",
        "wallets",
        "wallet-activity",
        "dunning",
      ]) {
        const r = await B.get(`/commerce/admin/${path}`);
        check(r.status === 200 || r.status === 403, r, B, `B lists ${path}`);
        const leaked = probe.filter((x) => r.text.includes(x));
        check(
          leaked.length === 0,
          r,
          B,
          `B's ${path} list leaks A's ids: ${leaked.join(",")}`,
          "isolation",
        );
      }
      const w = await B.get(`/commerce/admin/wallets/${c.payerId}`);
      check(
        w.status < 500 && minor(R(w.json).balance) === 0 && arr(R(w.json).grants).length === 0,
        w,
        B,
        "A's payer wallet is empty in B",
        "isolation",
      );
      const ledger = await B.get("/commerce/admin/ledger/summary");
      check(ledger.status < 500, ledger, B, "B ledger summary");
    });

    await test.step("reads by id are misses", async () => {
      for (const path of [
        `/commerce/admin/orders/${order.id}`,
        `/commerce/orders/${order.id}`,
        `/commerce/invoices/${invId}`,
        `/commerce/family/invoices/${invId}`,
        `/commerce/cases/${caseId}`,
      ]) {
        const r = await B.get(path);
        check(r.status === 404, r, B, `B reads ${path}`, "isolation");
      }
      const z = await B.get("/commerce/admin/zatca/preview", { query: { invoiceId: invId } });
      check(z.status === 404, z, B, "B previews A's invoice", "isolation");
    });

    await test.step("writes by id are misses and change nothing", async () => {
      const miss = async (r: ApiResponse, what: string) =>
        check([404, 403].includes(r.status), r, B, `${what}: expected a miss`, "isolation");
      await miss(
        await B.post(`/commerce/admin/invoices/${invId}/payments`, {
          method: "cash",
          amountMinor: 100,
          reference: "R-B",
        }),
        "B records a payment on A's invoice",
      );
      await miss(
        await B.post(`/commerce/admin/orders/${order.id}/desk-payment`, {
          method: "cash",
          reference: "R-BB",
        }),
        "B desk-pays A's order",
      );
      await miss(
        await B.post("/commerce/admin/refunds", {
          orderId: order.id,
          amountMinor: 100,
          destination: "wallet",
          reason: "x",
          note: "",
        }),
        "B refunds A's order",
      );
      await miss(
        await B.patch(`/commerce/admin/cases/${caseId}`, { status: "in_progress" }),
        "B updates A's case",
      );
      await miss(
        await B.put(`/commerce/admin/memberships/${memId}`, { kind: "pause" }),
        "B pauses A's membership",
      );
      await miss(
        await B.post(`/commerce/admin/disputes/${ghost("dsp")}/submit`, {}),
        "B submits a dispute",
      );
      bulkFailed(
        await B.post("/commerce/admin/invoices/void", { invoiceIds: [invId], reason: "B says so" }),
        B,
        invId,
        "B voids A's invoice",
      );
      bulkFailed(
        await B.post("/commerce/admin/invoices/remind", { invoiceIds: [invId] }),
        B,
        invId,
        "B reminds A's invoice",
      );
      bulkFailed(
        await B.post("/commerce/admin/orders/transition", {
          orderIds: [order.id],
          to: "cancelled",
        }),
        B,
        order.id,
        "B cancels A's order",
      );
      bulkFailed(
        await B.post("/commerce/admin/refunds/decide", { refundIds: [refundId], approve: true }),
        B,
        refundId,
        "B approves A's refund",
      );
      bulkFailed(
        await B.post("/commerce/admin/returns/advance", { returnIds: [returnId], to: "approved" }),
        B,
        returnId,
        "B advances A's return",
      );
      // A valid assignee in B, so the only thing wrong is that the case is A's.
      const bAssignee = str(
        arr(R((await B.get("/commerce/admin/assignees")).json).assignees)[0]?.userId,
      );
      bulkFailed(
        await B.post("/commerce/admin/cases/assign", {
          caseIds: [caseId],
          assigneeUserId: bAssignee || c.payerId,
        }),
        B,
        caseId,
        "B assigns A's case",
      );
      bulkFailed(
        await B.put("/commerce/admin/discounts/active", { ids: [discId], active: false }),
        B,
        discId,
        "B deactivates A's discount",
      );
      bulkFailed(
        await B.post("/commerce/admin/payment-plans/cancel", { planIds: [planId] }),
        B,
        planId,
        "B cancels A's plan",
      );
      const edit = await B.post("/commerce/admin/discounts", {
        id: discId,
        name: "hijacked",
        code,
        kind: "percent",
        value: 99,
        currency: null,
        appliesTo: ["membership", "session_pack", "camp", "event", "kit"],
        validFrom: null,
        validUntil: null,
        maxRedemptions: null,
        perPayerLimit: null,
        minSubtotalMinor: 0,
        active: true,
      });
      await miss(edit, "B edits A's discount");
      const prod = await B.post(
        "/commerce/admin/products",
        productBody("hijacked", 1, c.currency, true, kitId),
      );
      await miss(prod, "B edits A's product");
    });

    await test.step("A's records are unchanged", async () => {
      const row = arr(
        R(
          (await finance.get("/commerce/admin/invoices", { query: { payerUserId: c.payerId } }))
            .json,
        ).invoices,
      ).find((x) => x.id === invId);
      check(
        !!row && row.status === inv.status && minor(row.amountDue) === minor(inv.amountDue),
        await finance.get("/commerce/admin/invoices"),
        finance,
        "A's invoice is unchanged",
        "isolation",
      );
      const o = R((await owner.get(`/commerce/admin/orders/${order.id}`)).json);
      expect.soft(o.status, "A's order is not cancelled").not.toBe("cancelled");
      const rf = arr(R((await owner.get("/commerce/admin/refunds")).json).refunds).find(
        (x) => x.id === refundId,
      );
      expect.soft(rf?.status, "A's refund is still pending").toBe("pending_approval");
      const d = arr(R((await owner.get("/commerce/admin/discounts")).json).discounts).find(
        (x) => x.id === discId,
      );
      expect.soft([d?.active, d?.value], "A's discount is untouched").toEqual([true, 5]);
      const pl = arr(R((await owner.get("/commerce/admin/payment-plans")).json).plans).find(
        (x) => x.id === planId,
      );
      expect.soft(pl?.status).toBe("active");
      const cc = arr(R((await owner.get("/commerce/admin/cases")).json).cases).find(
        (x) => x.id === caseId,
      );
      expect.soft(cc?.status).toBe("open");
      expect.soft(await walletOf(guardian), "A's wallet is untouched").toBe(w0 + 777);
    });
  });

  test("a tenant or scope id sent by the client is ignored; idempotency keys do not cross tenants", async ({
    as,
    ids,
    cleanup,
    tenantB,
  }) => {
    const c = await context(await cast(as), ids, cleanup, { athlete: true });
    const { owner, finance } = c.P;
    const B = actor(tenantB, "tenantB");
    const aTenant = str(R((await owner.get("/identity/me")).json).activeTenantId);
    const bTenant = str(R((await tenantB.get("/identity/me")).json).activeTenantId);
    expect(aTenant && bTenant && aTenant !== bTenant, "two different academies").toBe(true);
    const code = `E2E${randomUUID().replace(/-/g, "").slice(0, 8)}`.toUpperCase();
    const disc = {
      name: unique("promo"),
      code,
      kind: "percent",
      value: 7,
      currency: null,
      appliesTo: ["membership", "session_pack", "camp", "event", "kit"],
      validFrom: null,
      validUntil: null,
      maxRedemptions: null,
      perPayerLimit: null,
      minSubtotalMinor: 0,
      active: true,
    };

    await test.step("tenant id in body, query and headers does not move a write into A", async () => {
      const sneaky = await B.post(
        "/commerce/admin/discounts",
        { ...disc, tenantId: aTenant, tenant_id: aTenant, scopeId: aTenant },
        {
          headers: { "X-Tenant-Id": aTenant, "X-Scope-Path": "elite" },
          query: { tenantId: aTenant },
        },
      );
      if (sneaky.ok)
        cleanup.add("deactivate B discount", () =>
          B.put("/commerce/admin/discounts/active", {
            ids: [str(R(sneaky.json).id)],
            active: false,
          }),
        );
      const inA = arr(R((await owner.get("/commerce/admin/discounts")).json).discounts).some(
        (d) => d.code === code,
      );
      check(!inA, sneaky, B, "a write by B with A's tenant id must not appear in A", "isolation");
      const read = await B.get("/commerce/admin/invoices", {
        query: { tenantId: aTenant, payerUserId: c.payerId },
        headers: { "X-Tenant-Id": aTenant },
      });
      check(
        read.status === 200 && !read.text.includes(c.payerId),
        read,
        B,
        "a read by B with A's tenant id sees B's data only",
        "isolation",
      );
    });

    await test.step("B cannot create an invoice for A's athlete", async () => {
      const before = arr(
        R(
          (await finance.get("/commerce/admin/invoices", { query: { payerUserId: c.payerId } }))
            .json,
        ).invoices,
      ).length;
      const r = await B.post("/commerce/admin/invoices", {
        athleteId: c.athleteId,
        payerUserId: c.payerId,
        description: unique("cross"),
        amountMinor: 1_000,
        dueOn: day(3),
        tenantId: aTenant,
      });
      check(
        r.status >= 400 && r.status < 500,
        r,
        B,
        "invoice for another academy's athlete is a client error",
        "isolation",
      );
      const after = arr(
        R(
          (await finance.get("/commerce/admin/invoices", { query: { payerUserId: c.payerId } }))
            .json,
        ).invoices,
      ).length;
      expect.soft(after, "A has no new invoice").toBe(before);
    });

    await test.step("the same Idempotency-Key in two tenants never replays across them", async () => {
      const key = `e2e-${randomUUID()}`;
      const a = ok(
        await finance.post(
          "/commerce/admin/discounts",
          { ...disc, name: unique("promoA"), code: `${code}A` },
          { idempotencyKey: key },
        ),
        finance,
        "A creates",
      );
      cleanup.add("deactivate A discount", () =>
        finance.put("/commerce/admin/discounts/active", {
          ids: [str(R(a.json).id)],
          active: false,
        }),
      );
      const b = await B.post(
        "/commerce/admin/discounts",
        { ...disc, name: unique("promoA"), code: `${code}A` },
        { idempotencyKey: key },
      );
      if (b.ok)
        cleanup.add("deactivate B discount", () =>
          B.put("/commerce/admin/discounts/active", { ids: [str(R(b.json).id)], active: false }),
        );
      check(
        !(b.ok && R(b.json).id === R(a.json).id),
        b,
        B,
        "B received A's recorded response for the same key",
        "isolation",
      );
    });
  });
});
