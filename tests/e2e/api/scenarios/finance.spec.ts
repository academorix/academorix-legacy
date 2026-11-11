import { createHash, randomUUID } from "node:crypto";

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

/*
 * Finance API scenarios: expenses (categories, vendors, submit, approve, reject, pay, reimbursements,
 * recurring), finance settings, payroll (pay profiles, pay runs: prepare, adjust, approve, export,
 * mark paid), overview and P&L invariants, role matrix, idempotency and tenant isolation.
 *
 * Roles (packages/figentra/iam roles.ts): finance holds expenses.* (not approve_large) and payroll.view /
 * prepare / export / manage but NOT payroll.approve; owner and admin hold everything; front desk and
 * branch manager can submit expenses; coach, guardian, athlete and medical hold nothing here.
 * Four-eyes rules: nobody approves what they submitted; the preparer of a pay run does not approve it.
 *
 * Every wrong answer is recorded in report/FINDINGS.md AND fails the test (see the helpers).
 * Approved/paid expenses and approved/exported/paid pay runs are append-only ledger facts and stay
 * behind; each payroll run uses the latest month that has no pay run yet.
 */
const SERVICE = "finance";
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
    if (r.status >= 500) flag(r, label, `server error ${r.status} on ${m} ${p}`, "5xx", o);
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

const letters = (n: number): string =>
  Array.from({ length: n }, () => String.fromCharCode(97 + Math.floor(Math.random() * 26))).join(
    "",
  );

const ALPHABET = "0123456789abcdefghjkmnpqrstvwxyz";
/** A well-formed public id for a row that does not exist (random, so each call is unique). */
function freshId(prefix: string): string {
  let n = BigInt(`0x${randomUUID().replace(/-/g, "")}`);
  let out = "";
  for (let i = 0; i < 26; i++) {
    out = ALPHABET[Number(n & 31n)] + out;
    n >>= 5n;
  }
  return `${prefix}_${out}`;
}

const ym = (monthsBack: number): string => {
  const d = new Date();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() - monthsBack);
  return d.toISOString().slice(0, 7);
};

interface Ctx {
  P: Cast;
  cleanup: Cleanup;
  currency: string;
  branchId: string;
  categoryId: string;
  vendorId: string;
  staffId: string;
  /** A total below the receipt limit, so a draft needs no receipt. */
  small: number;
  policy: { approvalThresholdMinor: number; receiptRequiredOverMinor: number };
}

/**
 * A real receipt: uploaded by `who` as an expense receipt and scanned clean (the expense endpoint
 * checks the uploader, the purpose and the scan, so a made-up file id is a 404).
 */
async function receipt(who: Actor): Promise<Rec> {
  const bytes = Buffer.from(`%PDF-1.4\n% e2e receipt ${randomUUID()}\n%%EOF\n`);
  const name = `${unique("receipt")}.pdf`;
  const req = R(
    ok(
      await who.post("/files/uploads", {
        purpose: "expense_receipt",
        name,
        mime: "application/pdf",
        sizeBytes: bytes.length,
        sha256: createHash("sha256").update(bytes).digest("hex"),
      }),
      who,
      "request a receipt upload",
    ).json,
  );
  const fileId = str(R(req.file).id);
  const put = await fetch(str(req.uploadUrl), {
    method: "PUT",
    body: new Uint8Array(bytes),
    headers: { "content-type": "application/pdf" },
  });
  expect(put.status, "the signed upload URL accepts the receipt").toBeLessThan(300);
  ok(await who.put(`/files/${fileId}/complete`), who, "complete the receipt upload");
  await expect
    .poll(async () => (await who.get(`/files/${fileId}/download`)).status, {
      message: "the receipt is scanned clean",
      timeout: 20_000,
    })
    .toBe(200);
  return { fileId, name, contentType: "application/pdf", sizeBytes: bytes.length };
}

async function context(P: Cast, cleanup: Cleanup): Promise<Ctx> {
  const { finance } = P;
  const setup = R(ok(await finance.get("/finance/setup"), finance, "finance setup").json);
  const branchId = str(arr(setup.branches)[0]?.id);
  expect(branchId, "the seed has a branch to book costs to").toMatch(/^scp_/);
  const category = R(
    ok(
      await finance.post("/finance/categories", {
        code: `ee_${letters(8)}`,
        name: unique("category"),
        vatReclaimable: true,
      }),
      finance,
      "create category",
    ).json,
  );
  const categoryId = str(category.id);
  cleanup.add(`archive category ${categoryId}`, () =>
    finance.post("/finance/categories", {
      id: categoryId,
      code: str(category.code),
      name: str(category.name),
      vatReclaimable: true,
      archived: true,
    }),
  );
  const vendor = R(
    ok(
      await finance.post("/finance/vendors", {
        name: unique("vendor"),
        taxNumber: "300000000000003",
      }),
      finance,
      "create vendor",
    ).json,
  );
  const vendorId = str(vendor.id);
  cleanup.add(`archive vendor ${vendorId}`, () =>
    finance.post("/finance/vendors", {
      id: vendorId,
      name: str(vendor.name),
      taxNumber: "300000000000003",
      archived: true,
    }),
  );
  const policy = R(setup.policy);
  const limit = num(policy.receiptRequiredOverMinor);
  return {
    P,
    cleanup,
    currency: str(setup.currency) || "AED",
    branchId,
    categoryId,
    vendorId,
    staffId: str(arr(setup.staff)[0]?.id),
    small: Math.max(100, Math.min(5_000, limit)),
    policy: {
      approvalThresholdMinor: num(policy.approvalThresholdMinor),
      receiptRequiredOverMinor: limit,
    },
  };
}

const expenseBody = (c: Ctx, b: Rec = {}): Rec => ({
  branchScopeId: c.branchId,
  categoryId: c.categoryId,
  payee: { kind: "vendor", vendorId: c.vendorId },
  description: unique("expense"),
  incurredOn: day(-1),
  totalMinor: c.small,
  vatRateBps: 500,
  receipt: null,
  ...b,
});

const submit = (c: Ctx, b: Rec = {}, who: Actor = c.P.finance) =>
  who.post("/finance/expenses", expenseBody(c, b));
const decide = (who: Actor, ids: string[], approve: boolean, note?: string) =>
  who.post("/finance/expenses/decide", { ids, approve, ...(note ? { note } : {}) });
const payExp = (who: Actor, ids: string[]) => who.post("/finance/expenses/pay", { ids });
const expenseOf = async (who: Actor, id: string): Promise<Rec> =>
  R((await who.get(`/finance/expenses/${id}`)).json);

const range = (): { from: string; to: string } => ({ from: day(-400), to: day(1) });
const overviewOf = async (who: Actor): Promise<Rec> =>
  R((await who.get("/finance/overview", { query: range() })).json);

// ===== expenses ==================================================================================
test.describe("finance: expenses", () => {
  test("submit, VAT split, approve, pay, vendor balance; four eyes; reject needs a reason", async ({
    as,
    cleanup,
  }) => {
    const c = await context(await cast(as), cleanup);
    const { owner, admin, finance, frontDesk } = c.P;
    const owed = async (): Promise<number> =>
      minor(
        arr(R((await finance.get("/finance/vendors")).json).vendors).find(
          (v) => v.id === c.vendorId,
        )?.owed,
      );
    const desc = unique("expense");

    const created = ok(
      await submit(c, { description: desc, totalMinor: c.small }),
      finance,
      "submit expense",
    );
    const e = R(created.json);
    const id = str(e.id);
    await test.step("response shape and VAT split", () => {
      expect.soft(id).toMatch(/^exp_/);
      expect.soft(str(e.number)).toMatch(/^EXP-/);
      expect.soft(e.status).toBe("submitted");
      expect.soft(minor(e.total)).toBe(c.small);
      expect.soft(minor(e.net) + minor(e.vat), "net + VAT = total").toBe(c.small);
      expect
        .soft(
          Math.abs(minor(e.vat) - Math.round((c.small * 500) / 10_500)),
          "VAT = 5% of net, to the minor unit",
        )
        .toBeLessThanOrEqual(1);
      expect.soft(R(e.category).id).toBe(c.categoryId);
      expect.soft(R(e.branch).id).toBe(c.branchId);
      expect.soft(e.payee).toBeTruthy();
    });

    await test.step("listed with filters and readable by id", async () => {
      const byStatus = await owner.get("/finance/expenses", { query: { status: "submitted" } });
      check(
        idsOf(R(byStatus.json).expenses, "id").includes(id),
        byStatus,
        owner,
        "status=submitted lists it",
      );
      const byBranch = await owner.get("/finance/expenses", { query: { branchId: c.branchId } });
      check(
        idsOf(R(byBranch.json).expenses, "id").includes(id),
        byBranch,
        owner,
        "branch filter lists it",
      );
      const approved = await owner.get("/finance/expenses", { query: { status: "approved" } });
      check(
        !idsOf(R(approved.json).expenses, "id").includes(id),
        approved,
        owner,
        "status=approved excludes it",
      );
      const one = await finance.get(`/finance/expenses/${id}`);
      check(one.status === 200 && R(one.json).id === id, one, finance, "read by id");
      const missing = await finance.get(`/finance/expenses/${freshId("exp")}`);
      check(missing.status === 404, missing, finance, "unknown expense id");
      clientError(
        await finance.get("/finance/expenses/not-an-id"),
        finance,
        "malformed expense id",
      );
    });

    await test.step("four eyes and pay-before-approve", async () => {
      const self = await decide(finance, [id], true);
      expect
        .soft(bulkFailed(self, finance, id, "submitter approves own expense").toLowerCase())
        .toContain("someone else");
      bulkFailed(
        await payExp(finance, [id]),
        finance,
        id,
        "paying an expense that is not approved",
      );
      bulkFailed(await decide(owner, [id], false), owner, id, "rejecting without a reason");
      refused(await decide(frontDesk, [id], true), frontDesk, "front desk approves", [403]);
    });

    await test.step("approve books the payable; pay settles it", async () => {
      const before = await owed();
      bulkOk(await decide(owner, [id], true, "e2e ok"), owner, id, "approve");
      const a = await expenseOf(owner, id);
      expect.soft(a.status).toBe("approved");
      expect.soft(a.decidedByName, "approver recorded").toBeTruthy();
      await expect
        .poll(owed, { message: "vendor is owed the total after approval" })
        .toBe(before + c.small);
      bulkFailed(await decide(admin, [id], false, "too late"), admin, id, "deciding twice");
      bulkOk(await payExp(finance, [id]), finance, id, "pay");
      const p = await expenseOf(owner, id);
      expect.soft(p.status).toBe("paid");
      expect.soft(p.paidAt).toBeTruthy();
      await expect.poll(owed, { message: "paying clears the payable" }).toBe(before);
      bulkFailed(await payExp(finance, [id]), finance, id, "paying twice");
      expect.soft((await overviewOf(owner)).ledgerBalanced, "ledger stays balanced").toBe(true);
    });

    await test.step("reject with a reason is terminal", async () => {
      const r = ok(await submit(c), finance, "second expense");
      const rid = str(R(r.json).id);
      bulkOk(await decide(owner, [rid], false, "e2e: duplicate"), owner, rid, "reject");
      const x = await expenseOf(owner, rid);
      expect.soft(x.status).toBe("rejected");
      expect.soft(x.decisionNote).toBe("e2e: duplicate");
      bulkFailed(await decide(owner, [rid], true), owner, rid, "approving a rejected expense");
      bulkFailed(await payExp(finance, [rid]), finance, rid, "paying a rejected expense");
    });

    await test.step("bulk limits", async () => {
      clientError(await decide(owner, [], true), owner, "decide nothing");
      clientError(
        await decide(
          owner,
          Array.from({ length: 201 }, () => freshId("exp")),
          true,
        ),
        owner,
        "decide over 200",
      );
      clientError(await payExp(finance, []), finance, "pay nothing");
      const unknown = freshId("exp");
      bulkFailed(await decide(owner, [unknown], true), owner, unknown, "unknown expense");
    });
  });

  test("over the approval threshold needs an owner or admin", async ({ as, cleanup }) => {
    const c = await context(await cast(as), cleanup);
    const { owner, admin, finance } = c.P;
    const total = c.policy.approvalThresholdMinor + 100;
    const r = ok(
      await submit(c, { totalMinor: total, receipt: await receipt(owner) }, owner),
      owner,
      "large expense by the owner",
    );
    const id = str(R(r.json).id);
    expect.soft(R(r.json).overThreshold).toBe(true);
    bulkFailed(await decide(owner, [id], true), owner, id, "owner approves own large expense");
    const fin = await decide(finance, [id], true);
    expect
      .soft(bulkFailed(fin, finance, id, "finance approves a large expense").toLowerCase())
      .toContain("owner or admin");
    bulkOk(await decide(admin, [id], true, "e2e large"), admin, id, "admin approves");
    bulkOk(await payExp(finance, [id]), finance, id, "finance pays");
  });

  test("staff reimbursement: payee is a staff member", async ({ as, cleanup }) => {
    const c = await context(await cast(as), cleanup);
    const { owner, finance } = c.P;
    test.skip(!c.staffId, "no staff in the finance directory");
    const r = ok(
      await submit(c, { payee: { kind: "staff", staffId: c.staffId } }),
      finance,
      "reimbursement",
    );
    const id = str(R(r.json).id);
    expect.soft(R(R(r.json).payee).kind).toBe("staff");
    const bad = await submit(c, { payee: { kind: "staff", staffId: freshId("stf") } });
    check(bad.status === 400, bad, finance, "reimbursement to an unknown staff member");
    bulkOk(await decide(owner, [id], true), owner, id, "approve");
    bulkOk(await payExp(finance, [id]), finance, id, "pay");
  });

  test("validation: every bad draft is a 4xx with a code", async ({ as, cleanup }) => {
    const c = await context(await cast(as), cleanup);
    const { finance, coach, guardian, athlete, medical } = c.P;
    const over = c.policy.receiptRequiredOverMinor + 1;
    const cases: [string, Rec][] = [
      ["description too short", { description: "ab" }],
      ["blank description", { description: "   " }],
      ["future date", { incurredOn: day(3) }],
      ["date not ISO", { incurredOn: "yesterday" }],
      ["zero total", { totalMinor: 0 }],
      ["negative total", { totalMinor: -50 }],
      ["fractional total", { totalMinor: 10.5 }],
      ["total as string", { totalMinor: "5000" }],
      ["VAT rate negative", { vatRateBps: -1 }],
      ["VAT rate over 50%", { vatRateBps: 5_001 }],
      ["VAT rate fractional", { vatRateBps: 5.5 }],
      ["receipt required over the limit", { totalMinor: over, receipt: null }],
      ["unknown category", { categoryId: freshId("exc") }],
      ["category id of the wrong kind", { categoryId: freshId("ven") }],
      ["unknown vendor", { payee: { kind: "vendor", vendorId: freshId("ven") } }],
      ["branch id of the wrong kind", { branchScopeId: freshId("ath") }],
      ["payee kind unknown", { payee: { kind: "alien", id: "x" } }],
      ["payee missing", { payee: undefined }],
    ];
    for (const [name, patch] of cases) clientError(await submit(c, patch), finance, name);
    const unknownBranch = await submit(c, { branchScopeId: freshId("scp") });
    check(
      unknownBranch.status >= 400 && unknownBranch.status < 500,
      unknownBranch,
      finance,
      "unknown branch is a client error",
    );
    clientError(
      await finance.post("/finance/expenses", undefined, { rawBody: "{oops" }),
      finance,
      "malformed JSON",
    );
    for (const [who, name] of [
      [coach, "coach"],
      [guardian, "guardian"],
      [athlete, "athlete"],
      [medical, "medical"],
    ] as const)
      refused(await submit(c, {}, who), who, `${name} submits an expense`, [403]);
  });

  test("front desk sees only the claims they submitted", async ({ as, cleanup }) => {
    const c = await context(await cast(as), cleanup);
    const { finance, frontDesk } = c.P;
    const setup = R((await frontDesk.get("/finance/setup")).json);
    const branchId = str(arr(setup.branches)[0]?.id);
    const categoryId = str(arr(setup.categories)[0]?.id);
    test.skip(
      !branchId || !categoryId,
      "front desk has no branch or category in its finance setup",
    );
    const mine = await frontDesk.post(
      "/finance/expenses",
      expenseBody(c, { branchScopeId: branchId, categoryId }),
    );
    check(
      mine.status === 200 || mine.status === 403,
      mine,
      frontDesk,
      "front desk submits at its own branch",
    );
    if (!mine.ok) return;
    const other = ok(await submit(c), finance, "another person's claim");
    const list = await frontDesk.get("/finance/expenses");
    const seen = idsOf(R(list.json).expenses, "id");
    check(seen.includes(str(R(mine.json).id)), list, frontDesk, "sees their own claim");
    check(
      !seen.includes(str(R(other.json).id)),
      list,
      frontDesk,
      "must not see another person's claim",
      "isolation",
    );
    const direct = await frontDesk.get(`/finance/expenses/${str(R(other.json).id)}`);
    check(
      [403, 404].includes(direct.status),
      direct,
      frontDesk,
      "reading another person's claim by id",
      "isolation",
    );
  });
});

// ===== categories, vendors, recurring, settings ====================================================
test.describe("finance: catalogue, recurring costs and settings", () => {
  test("categories and vendors: create, edit, archive, validation, roles", async ({
    as,
    cleanup,
  }) => {
    const c = await context(await cast(as), cleanup);
    const { finance, frontDesk, coach, guardian } = c.P;
    const code = `ee_${letters(8)}`;
    const cat = ok(
      await finance.post("/finance/categories", {
        code,
        name: unique("cat"),
        vatReclaimable: false,
      }),
      finance,
      "create category",
    );
    const catId = str(R(cat.json).id);
    expect.soft(catId).toMatch(/^exc_/);
    expect.soft(R(cat.json).vatReclaimable).toBe(false);
    cleanup.add("archive category", () =>
      finance.post("/finance/categories", {
        id: catId,
        code,
        name: "retired",
        vatReclaimable: false,
        archived: true,
      }),
    );
    const edited = ok(
      await finance.post("/finance/categories", {
        id: catId,
        code,
        name: "e2e-renamed",
        vatReclaimable: true,
      }),
      finance,
      "edit category",
    );
    expect
      .soft([R(edited.json).id, R(edited.json).name, R(edited.json).vatReclaimable])
      .toEqual([catId, "e2e-renamed", true]);
    const dup = await finance.post("/finance/categories", {
      code,
      name: unique("dup"),
      vatReclaimable: true,
    });
    check(
      dup.status === 409 || dup.status === 400,
      dup,
      finance,
      "duplicate category code is a client error",
    );
    const badCategories: [string, Rec][] = [
      ["upper-case code", { code: "BAD" }],
      ["code with digits", { code: "ee_123" }],
      ["one-letter code", { code: "a" }],
      ["blank name", { name: " " }],
    ];
    for (const [name, b] of badCategories)
      clientError(
        await finance.post("/finance/categories", {
          code: `ee_${letters(8)}`,
          name: "x",
          vatReclaimable: true,
          ...b,
        }),
        finance,
        name,
      );
    const list = await frontDesk.get("/finance/categories");
    check(
      idsOf(R(list.json).categories, "id").includes(catId),
      list,
      frontDesk,
      "submitters can read categories",
    );
    refused(
      await frontDesk.post("/finance/categories", {
        code: `ee_${letters(8)}`,
        name: "x",
        vatReclaimable: true,
      }),
      frontDesk,
      "front desk manages categories",
      [403],
    );
    refused(await coach.get("/finance/categories"), coach, "coach lists categories", [403]);

    const vname = unique("vendor");
    const v = ok(
      await finance.post("/finance/vendors", { name: vname, taxNumber: "300000000000003" }),
      finance,
      "create vendor",
    );
    const vid = str(R(v.json).id);
    cleanup.add("archive vendor", () =>
      finance.post("/finance/vendors", {
        id: vid,
        name: vname,
        taxNumber: "300000000000003",
        archived: true,
      }),
    );
    expect.soft([vid.slice(0, 4), minor(R(v.json).owed)]).toEqual(["ven_", 0]);
    const ve = ok(
      await finance.post("/finance/vendors", {
        id: vid,
        name: `${vname}-b`,
        taxNumber: "300000000000003",
      }),
      finance,
      "edit vendor",
    );
    expect.soft(R(ve.json).name).toBe(`${vname}-b`);
    ok(
      await finance.post("/finance/vendors", {
        id: vid,
        name: vname,
        taxNumber: "300000000000003",
        archived: true,
      }),
      finance,
      "archive vendor",
    );
    const gone = await finance.post("/finance/vendors", {
      id: freshId("ven"),
      name: "ghost",
      // A well-formed body: validation runs before the lookup, so a bad TRN would answer 400.
      taxNumber: "300000000000003",
    });
    check(gone.status === 404, gone, finance, "edit an unknown vendor");
    clientError(
      await finance.post("/finance/vendors", { name: " ", taxNumber: "1" }),
      finance,
      "blank vendor name",
    );
    const archivedExpense = await submit(c, { payee: { kind: "vendor", vendorId: vid } });
    check(
      archivedExpense.status >= 400 && archivedExpense.status < 500,
      archivedExpense,
      finance,
      "an expense to an archived vendor is refused",
    );
    refused(await guardian.get("/finance/vendors"), guardian, "guardian lists vendors", [403]);
    refused(
      await coach.post("/finance/vendors", { name: "x", taxNumber: "1" }),
      coach,
      "coach creates a vendor",
      [403],
    );
  });

  test("recurring costs: create, list, edit, deactivate, validation", async ({ as, cleanup }) => {
    const c = await context(await cast(as), cleanup);
    const { finance, coach, guardian } = c.P;
    const body = (b: Rec = {}) => ({
      branchScopeId: c.branchId,
      categoryId: c.categoryId,
      payee: { kind: "vendor", vendorId: c.vendorId },
      description: unique("rent"),
      totalMinor: 2_500,
      vatRateBps: 500,
      cadence: "monthly",
      startsOn: day(40),
      endsOn: null,
      active: true,
      ...b,
    });
    const r = ok(await finance.post("/finance/recurring", body()), finance, "create recurring");
    const id = str(R(r.json).id);
    cleanup.add("deactivate recurring", () =>
      finance.post("/finance/recurring", body({ id, active: false })),
    );
    expect.soft(id).toMatch(/^rex_/);
    expect
      .soft([R(r.json).cadence, R(r.json).active, R(r.json).generated])
      .toEqual(["monthly", true, 0]);
    expect.soft(R(r.json).nextOn, "next run is the start date").toBe(day(40));
    const l = await finance.get("/finance/recurring");
    check(idsOf(R(l.json).items, "id").includes(id), l, finance, "listed");
    const e = ok(
      await finance.post(
        "/finance/recurring",
        body({ id, totalMinor: 3_000, cadence: "quarterly" }),
      ),
      finance,
      "edit",
    );
    expect.soft([R(e.json).id, minor(R(e.json).total)]).toEqual([id, 3_000]);
    ok(
      await finance.post("/finance/recurring", body({ id, active: false })),
      finance,
      "deactivate",
    );
    expect
      .soft(
        arr(R((await finance.get("/finance/recurring")).json).items).find((x) => x.id === id)
          ?.active,
      )
      .toBe(false);
    const raised = await finance.get("/finance/expenses", { query: { status: "submitted" } });
    check(
      !arr(R(raised.json).expenses).some((x) => x.recurringId === id),
      raised,
      finance,
      "a future-dated recurring cost raises nothing yet",
    );

    for (const [name, b] of [
      ["unknown cadence", { cadence: "weekly" }],
      ["zero total", { totalMinor: 0 }],
      ["negative total", { totalMinor: -1 }],
      ["VAT over 50%", { vatRateBps: 6_000 }],
      ["ends before it starts", { endsOn: day(10) }],
      ["blank description", { description: "  " }],
      ["unknown category", { categoryId: freshId("exc") }],
      ["unknown vendor", { payee: { kind: "vendor", vendorId: freshId("ven") } }],
      ["recurring id of the wrong kind", { id: freshId("exp") }],
    ] as const)
      clientError(await finance.post("/finance/recurring", body(b)), finance, name);
    const gone = await finance.post("/finance/recurring", body({ id: freshId("rex") }));
    check(gone.status === 404, gone, finance, "edit an unknown recurring cost");
    refused(await coach.get("/finance/recurring"), coach, "coach lists recurring", [403]);
    refused(
      await guardian.post("/finance/recurring", body()),
      guardian,
      "guardian creates recurring",
      [403],
    );
  });

  test("settings: thresholds round-trip and drive validation; bad values refused", async ({
    as,
    cleanup,
  }) => {
    const c = await context(await cast(as), cleanup);
    const { owner, finance, frontDesk, coach } = c.P;
    const s0 = R(ok(await finance.get("/finance/settings"), finance, "read settings").json);
    const patch = (p: Rec, who: Actor = finance) => who.patch("/finance/settings", { patch: p });
    cleanup.add("restore finance settings", () =>
      patch(
        {
          approvalThresholdMinor: num(s0.approvalThresholdMinor),
          receiptRequiredOverMinor: num(s0.receiptRequiredOverMinor),
        },
        owner,
      ),
    );

    const r = ok(
      await patch({ receiptRequiredOverMinor: 1_000 }),
      finance,
      "lower the receipt limit",
    );
    expect.soft(num(R(r.json).receiptRequiredOverMinor)).toBe(1_000);
    expect
      .soft(
        num(R((await finance.get("/finance/settings")).json).receiptRequiredOverMinor),
        "read-after-write",
      )
      .toBe(1_000);
    clientError(
      await submit(c, { totalMinor: 1_500, receipt: null }),
      finance,
      "the new receipt limit applies at once",
    );
    const withReceipt = await submit(c, { totalMinor: 1_500, receipt: await receipt(c.P.finance) });
    check(
      withReceipt.status === 200,
      withReceipt,
      finance,
      "with a receipt the same expense is accepted",
    );

    clientError(
      await patch({ approvalThresholdMinor: -1 }),
      finance,
      "negative approval threshold",
    );
    clientError(
      await patch({ approvalThresholdMinor: 10.5 }),
      finance,
      "fractional approval threshold",
    );
    clientError(await patch({ receiptRequiredOverMinor: -1 }), finance, "negative receipt limit");
    expect
      .soft(
        num(R((await finance.get("/finance/settings")).json).receiptRequiredOverMinor),
        "refused patches change nothing",
      )
      .toBe(1_000);
    refused(
      await patch({ approvalThresholdMinor: 1 }, frontDesk),
      frontDesk,
      "front desk patches finance settings",
      [403],
    );
    refused(
      await patch({ approvalThresholdMinor: 1 }, coach),
      coach,
      "coach patches finance settings",
      [403],
    );
    refused(
      await frontDesk.get("/finance/settings"),
      frontDesk,
      "front desk reads finance settings",
      [403],
    );
  });
});

// ===== payroll ===================================================================================
const FULL_IBAN = /\b[A-Z]{2}\d{2}[A-Z0-9]{15,30}\b/;
const TEST_IBAN = "AE070331234567890123456"; // the public example AE IBAN (valid check digits), not real

/** The most recent month (back to 3 years) that has no pay run yet, so a run can be created fresh. */
async function freeMonth(who: Actor): Promise<string | undefined> {
  const runs = arr(R((await who.get("/finance/pay-runs")).json).runs);
  const used = new Set(runs.map((r) => str(R(r.period).start).slice(0, 7)));
  for (let i = 1; i <= 36; i++) if (!used.has(ym(i))) return ym(i);
  return undefined;
}

test.describe("finance: payroll", () => {
  test("pay profiles: save, mask the bank details, validate, role guard", async ({
    as,
    cleanup,
  }) => {
    const c = await context(await cast(as), cleanup);
    const { owner, admin, finance, frontDesk, branchManager, coach, guardian, athlete, medical } =
      c.P;
    const staffId = freshId("stf");
    const body = (b: Rec = {}): Rec => ({
      staffId,
      branchScopeId: c.branchId,
      startsOn: "2025-01-01",
      endsOn: null,
      salaryMonthlyMinor: 300_000,
      allowances: [{ label: "Transport", monthlyMinor: 20_000 }],
      perSessionMinor: 5_000,
      perMatchMinor: 0,
      assistantRateBps: 5_000,
      commissionBps: 0,
      active: false,
      displayName: unique("staff"),
      currency: c.currency,
      bank: {
        bankName: "E2E Bank",
        accountName: "E2E Person",
        iban: TEST_IBAN,
        routingCode: "123456789",
      },
      ...b,
    });
    // Saved inactive, so it never lands in a pay run; there is no delete, the row stays behind.
    const saved = ok(
      await finance.post("/finance/pay-profiles", body()),
      finance,
      "save pay profile",
    );
    const p = R(saved.json);
    const id = str(p.id);
    expect.soft(id).toMatch(/^ppf_/);
    expect.soft(p.active).toBe(false);
    expect.soft(minor(p.salaryMonthly)).toBe(300_000);
    expect.soft(str(R(p.bank).ibanMasked), "IBAN is masked").toContain("•");
    expect
      .soft(saved.text, "the full IBAN never leaves the server in a profile")
      .not.toContain(TEST_IBAN);
    expect.soft(saved.text).not.toContain(TEST_IBAN.slice(4, 14));

    await test.step("listed for payroll viewers, never with a full IBAN", async () => {
      for (const who of [owner, admin, finance]) {
        const l = await who.get("/finance/pay-profiles");
        check(
          l.status === 200 && idsOf(R(l.json).profiles, "id").includes(id),
          l,
          who,
          `${who.label} lists profiles`,
        );
        check(
          !FULL_IBAN.test(l.text),
          l,
          who,
          "an unmasked IBAN appears in the pay-profiles list",
          "isolation",
        );
      }
    });

    await test.step("saving the same staff member again updates the same profile", async () => {
      const again = ok(
        await finance.post("/finance/pay-profiles", body({ salaryMonthlyMinor: 310_000 })),
        finance,
        "update by staff id",
      );
      expect.soft(R(again.json).id).toBe(id);
      expect.soft(minor(R(again.json).salaryMonthly)).toBe(310_000);
      const byId = ok(
        await finance.post(
          "/finance/pay-profiles",
          body({ id, salaryMonthlyMinor: 320_000, bank: undefined }),
        ),
        finance,
        "update by id, bank untouched",
      );
      expect
        .soft(str(R(R(byId.json).bank).ibanMasked), "omitting bank keeps the stored account")
        .toContain("•");
    });

    await test.step("validation", async () => {
      const cases: [string, Rec][] = [
        [
          "invalid IBAN",
          {
            bank: {
              bankName: "B",
              accountName: "A",
              iban: "AE00INVALID",
              routingCode: "123456789",
            },
          },
        ],
        ["negative salary", { salaryMonthlyMinor: -1 }],
        ["fractional salary", { salaryMonthlyMinor: 1000.5 }],
        ["negative per-session rate", { perSessionMinor: -5 }],
        ["assistant rate over 100%", { assistantRateBps: 10_001 }],
        ["commission over 100%", { commissionBps: 10_001 }],
        ["ends before it starts", { endsOn: "2024-01-01" }],
        ["start date not ISO", { startsOn: "January" }],
        ["staff id of the wrong kind", { staffId: freshId("ath") }],
        ["branch id of the wrong kind", { branchScopeId: freshId("ath") }],
        ["unknown staff and no display name", { staffId: freshId("stf"), displayName: "  " }],
      ];
      for (const [name, patch] of cases)
        clientError(await finance.post("/finance/pay-profiles", body(patch)), finance, name);
      const gone = await finance.post("/finance/pay-profiles", body({ id: freshId("ppf") }));
      check(gone.status === 404, gone, finance, "update an unknown profile");
    });

    await test.step("roles", async () => {
      for (const [who, name] of [
        [coach, "coach"],
        [guardian, "guardian"],
        [athlete, "athlete"],
        [medical, "medical"],
        [frontDesk, "front desk"],
        [branchManager, "branch manager"],
      ] as const) {
        refused(await who.get("/finance/pay-profiles"), who, `${name} lists pay profiles`, [403]);
        refused(
          await who.post("/finance/pay-profiles", body()),
          who,
          `${name} saves a pay profile`,
          [403],
        );
      }
    });
  });

  test("pay run: validate, prepare, adjust, four eyes, approve, export, mark paid, ledger", async ({
    as,
    cleanup,
  }) => {
    const c = await context(await cast(as), cleanup);
    const { owner, admin, finance, frontDesk, coach, guardian } = c.P;
    const month = await freeMonth(finance);
    test.skip(!month, "every month of the last three years already has a pay run");
    if (!month) return;
    const wages = async (): Promise<number> => minor((await overviewOf(owner)).wagesPayable);

    await test.step("month validation", async () => {
      for (const bad of ["2026-13", "2026-1", "abc", "2026-00", ym(-2)]) {
        clientError(
          await finance.get("/finance/payroll/preview", { query: { month: bad } }),
          finance,
          `preview month "${bad}"`,
        );
        clientError(
          await finance.post("/finance/pay-runs", { month: bad }),
          finance,
          `prepare month "${bad}"`,
        );
      }
      clientError(await finance.get("/finance/payroll/preview"), finance, "preview needs a month");
      refused(
        await coach.get("/finance/payroll/preview", { query: { month } }),
        coach,
        "coach preview",
        [403],
      );
    });

    const preview = ok(
      await finance.get("/finance/payroll/preview", { query: { month } }),
      finance,
      "preview",
    );
    expect.soft(Array.isArray(R(preview.json).payslips)).toBe(true);
    expect
      .soft(
        arr(R((await finance.get("/finance/pay-runs")).json).runs).some((r) =>
          str(R(r.period).start).startsWith(month),
        ),
        "a preview creates no run",
      )
      .toBe(false);

    const prep = (who: Actor = finance) => who.post("/finance/pay-runs", { month });
    const run0 = ok(await prep(), finance, "prepare run");
    const runId = str(R(run0.json).id);
    const view = async (): Promise<Rec> => R((await owner.get(`/finance/pay-runs/${runId}`)).json);
    const r0 = R(run0.json);
    expect.soft(runId).toMatch(/^prn_/);
    expect.soft(r0.number).toBe(`PR-${month}`);
    expect.soft(r0.status).toBe("draft");
    expect.soft(r0.headcount).toBe(arr(r0.payslips).length);
    expect.soft(R(r0.period).start).toBe(`${month}-01`);
    const again = await prep();
    check(
      again.status === 200 && R(again.json).id === runId,
      again,
      finance,
      "preparing the same month again refreshes the same draft",
    );
    const listed = await owner.get("/finance/pay-runs");
    check(idsOf(R(listed.json).runs, "id").includes(runId), listed, owner, "run is listed");
    const missing = await owner.get(`/finance/pay-runs/${freshId("prn")}`);
    check(missing.status === 404, missing, owner, "unknown run");
    clientError(await owner.get("/finance/pay-runs/not-an-id"), owner, "malformed run id");
    check(
      !FULL_IBAN.test((await owner.get(`/finance/pay-runs/${runId}`)).text),
      missing,
      owner,
      "an unmasked IBAN appears in a pay run view",
      "isolation",
    );

    const slips = arr(r0.payslips);
    const headcount = slips.length;
    test
      .info()
      .annotations.push({ type: "pay-run", description: `${month}: ${headcount} payslips` });

    if (headcount === 0) {
      const empty = await admin.put(`/finance/pay-runs/${runId}/approve`, {});
      check(empty.status === 412, empty, admin, "an empty run cannot be approved");
      return;
    }

    const staffId = str(R(slips[0]?.staff).id);
    const net0 = minor(r0.net);
    const adjust = (b: Rec, who: Actor = finance) =>
      who.post(`/finance/pay-runs/${runId}/adjustments`, b);

    await test.step("adjustments move the net pay and can be removed", async () => {
      const added = ok(
        await adjust({ add: { staffId, kind: "bonus", label: "E2E bonus", amountMinor: 5_000 } }),
        finance,
        "add bonus",
      );
      expect.soft(minor(R(added.json).net), "bonus raises net").toBe(net0 + 5_000);
      const adj = arr(
        arr(R(added.json).payslips).find((s) => R(s.staff).id === staffId)?.adjustments,
      ).find((a) => a.label === "E2E bonus");
      expect.soft(adj?.id, "adjustment has an id").toBeTruthy();
      const removed = ok(await adjust({ remove: str(adj?.id) }), finance, "remove bonus");
      expect.soft(minor(R(removed.json).net)).toBe(net0);
      const huge = ok(
        await adjust({
          add: {
            staffId,
            kind: "deduction",
            label: "E2E huge deduction",
            amountMinor: minor(R(slips[0]).gross) + 1_000_000,
          },
        }),
        finance,
        "add a deduction larger than gross",
      );
      const block = await admin.put(`/finance/pay-runs/${runId}/approve`, {});
      check(
        block.status === 412 && /negative/i.test(block.message ?? ""),
        block,
        admin,
        "negative net pay blocks approval",
      );
      const hid = str(
        arr(arr(R(huge.json).payslips).find((s) => R(s.staff).id === staffId)?.adjustments).find(
          (a) => a.label === "E2E huge deduction",
        )?.id,
      );
      ok(await adjust({ remove: hid }), finance, "remove the deduction");
      const bad: [string, Rec][] = [
        [
          "both add and remove",
          { add: { staffId, kind: "bonus", label: "E2E bonus", amountMinor: 100 }, remove: hid },
        ],
        ["neither add nor remove", {}],
        ["unknown kind", { add: { staffId, kind: "gift", label: "E2E gift", amountMinor: 100 } }],
        ["zero amount", { add: { staffId, kind: "bonus", label: "E2E bonus", amountMinor: 0 } }],
        [
          "negative amount",
          { add: { staffId, kind: "bonus", label: "E2E bonus", amountMinor: -5 } },
        ],
        ["label too short", { add: { staffId, kind: "bonus", label: "ab", amountMinor: 100 } }],
        [
          "staff not on the run",
          { add: { staffId: freshId("stf"), kind: "bonus", label: "E2E bonus", amountMinor: 100 } },
        ],
      ];
      for (const [name, b] of bad) clientError(await adjust(b), finance, name);
      refused(
        await adjust(
          { add: { staffId, kind: "bonus", label: "E2E bonus", amountMinor: 100 } },
          coach,
        ),
        coach,
        "coach adjusts",
        [403],
      );
      expect.soft(minor((await view()).net), "refused adjustments change nothing").toBe(net0);
    });

    await test.step("four eyes on approval", async () => {
      refused(
        await finance.put(`/finance/pay-runs/${runId}/approve`, {}),
        finance,
        "finance lacks payroll.approve",
        [403],
      );
      refused(
        await coach.put(`/finance/pay-runs/${runId}/approve`, {}),
        coach,
        "coach approves",
        [403],
      );
      ok(await prep(owner), owner, "owner re-prepares the draft");
      const self = await owner.put(`/finance/pay-runs/${runId}/approve`, {});
      check(
        self.status === 412 && /prepared/i.test(self.message ?? ""),
        self,
        owner,
        "the preparer cannot approve",
      );
      ok(await prep(finance), finance, "finance re-prepares");
    });

    await test.step("export and mark-paid are refused before their turn", async () => {
      const early = await finance.post(`/finance/pay-runs/${runId}/export`, { format: "bank_csv" });
      check(early.status === 412, early, finance, "export before approval");
      const paidEarly = await finance.put(`/finance/pay-runs/${runId}/paid`, {});
      check(paidEarly.status === 412, paidEarly, finance, "mark paid before export");
    });

    const before = await wages();
    await test.step("approve books the wages payable", async () => {
      const a = ok(
        await admin.put(`/finance/pay-runs/${runId}/approve`, {}),
        admin,
        "admin approves",
      );
      expect.soft(R(a.json).status).toBe("approved");
      expect.soft(R(a.json).approvedByName).toBeTruthy();
      await expect
        .poll(wages, { message: "wages payable rises by the net pay" })
        .toBe(before + minor(R(a.json).net));
      expect.soft((await overviewOf(owner)).ledgerBalanced).toBe(true);
      const late = await adjust({
        add: { staffId, kind: "bonus", label: "E2E late", amountMinor: 100 },
      });
      check(late.status === 412, late, finance, "adjusting an approved run");
      const reprep = await prep();
      check(reprep.status === 412, reprep, finance, "preparing an approved month again");
      const twice = await admin.put(`/finance/pay-runs/${runId}/approve`, {});
      check(twice.status === 412, twice, admin, "approving twice");
    });

    await test.step("export", async () => {
      clientError(
        await finance.post(`/finance/pay-runs/${runId}/export`, { format: "xlsx" }),
        finance,
        "unknown export format",
      );
      for (const who of [coach, guardian, frontDesk])
        refused(
          await who.post(`/finance/pay-runs/${runId}/export`, { format: "bank_csv" }),
          who,
          "export",
          [403],
        );
      // Row 20.14: an export is a background job — the request answers the job; the file (or
      // the reasons it couldn't be made) arrives with the finished job.
      const finished = async (jobId: string): Promise<Rec | undefined> => {
        let job: Rec | undefined;
        await expect
          .poll(
            async () => {
              const items = (R((await finance.get("/notifications/jobs")).json).items ??
                []) as Rec[];
              job = items.find((j) => j.id === jobId);
              return job?.status;
            },
            { message: "the export job finishes", timeout: 120_000 },
          )
          .not.toBe("running");
        return job;
      };
      const sif = await finance.post(`/finance/pay-runs/${runId}/export`, { format: "wps_sif" });
      ok(sif, finance, "WPS file queued");
      const sifJob = await finished(str(R(sif.json).jobId));
      expect
        .soft(["done", "failed"], "WPS file: ready or failed with the reasons")
        .toContain(sifJob?.status);
      const csv = await finance.post(`/finance/pay-runs/${runId}/export`, { format: "bank_csv" });
      ok(csv, finance, "bank CSV queued");
      const csvJob = await finished(str(R(csv.json).jobId));
      if (csvJob?.status !== "done") {
        test.info().annotations.push({
          type: "export",
          description: `bank CSV not ready: ${str(csvJob?.error)}`,
        });
        return;
      }
      expect.soft(str(csvJob.fileId), "the finished job carries the file").not.toBe("");
      expect.soft(str(csvJob.kind)).toBe("export");
      expect.soft((await view()).status).toBe("exported");
      expect
        .soft(
          FULL_IBAN.test((await owner.get(`/finance/pay-runs/${runId}`)).text),
          "the run view stays masked after export",
        )
        .toBe(false);
    });

    await test.step("mark paid settles the wages payable", async () => {
      if ((await view()).status !== "exported") return;
      for (const who of [coach, frontDesk])
        refused(await who.put(`/finance/pay-runs/${runId}/paid`, {}), who, "mark paid", [403]);
      const paid = ok(
        await finance.put(`/finance/pay-runs/${runId}/paid`, {}),
        finance,
        "mark paid",
      );
      expect.soft(R(paid.json).status).toBe("paid");
      expect.soft(R(paid.json).paidAt).toBeTruthy();
      await expect
        .poll(wages, { message: "paying the run clears the wages payable it accrued" })
        .toBe(before);
      const twice = await finance.put(`/finance/pay-runs/${runId}/paid`, {});
      check(twice.status === 412, twice, finance, "marking paid twice");
      expect.soft((await overviewOf(owner)).ledgerBalanced).toBe(true);
    });
  });
});

// ===== reports ===================================================================================
test.describe("finance: overview and P&L", () => {
  test("P&L adds up; overview agrees; period validation", async ({ as, cleanup }) => {
    const c = await context(await cast(as), cleanup);
    const { owner, finance, coach } = c.P;
    const q = { ...range(), currency: c.currency };
    const p = ok(await finance.get("/finance/pnl", { query: q }), finance, "P&L");
    const t = R(R(p.json).total);
    expect
      .soft(num(t.netMinor), "net = revenue - refunds - expenses - payroll")
      .toBe(num(t.revenueMinor) - num(t.refundsMinor) - num(t.expensesMinor) - num(t.payrollMinor));
    const branches = arr(R(p.json).branches);
    for (const k of [
      "revenueMinor",
      "refundsMinor",
      "expensesMinor",
      "payrollMinor",
      "netMinor",
    ] as const) {
      const total = branches.reduce((s, b) => s + num(R(b.total ?? b)[k]), 0);
      if (branches.length && Number.isFinite(total))
        expect.soft(total, `branches add up to the total (${k})`).toBe(num(t[k]));
    }
    const ov = ok(await finance.get("/finance/overview", { query: range() }), finance, "overview");
    expect.soft(R(ov.json).ledgerBalanced, "double-entry ledger balances").toBe(true);
    for (const k of ["payables", "wagesPayable", "vatInput"])
      expect.soft(num(R(R(ov.json)[k]).amountMinor), `${k} is a number`).not.toBeNaN();
    const ovTotal = R(R(R(ov.json).report).total);
    if (R(R(ov.json).report).currency === c.currency)
      expect.soft(num(ovTotal.netMinor), "overview net = P&L net").toBe(num(t.netMinor));

    for (const [name, query] of [
      ["missing dates", {}],
      ["from not ISO", { from: "2026-01", to: day(0) }],
      ["to not ISO", { from: day(-5), to: "now" }],
    ] as const) {
      clientError(await finance.get("/finance/pnl", { query }), finance, `P&L: ${name}`);
      clientError(await finance.get("/finance/overview", { query }), finance, `overview: ${name}`);
    }
    const reversed = await owner.get("/finance/overview", { query: { from: day(5), to: day(-5) } });
    check(reversed.status === 400, reversed, owner, "overview: from after to is invalid_argument");
    check(
      (await owner.get("/finance/pnl", { query: { from: day(5), to: day(-5) } })).status < 500,
      reversed,
      owner,
      "P&L: reversed period is not a server error",
    );
    check(
      (await owner.get("/finance/overview", { query: { ...range(), branchId: freshId("scp") } }))
        .status < 500,
      reversed,
      owner,
      "overview: unknown branch",
    );
    refused(await coach.get("/finance/pnl", { query: q }), coach, "coach P&L", [403]);
    refused(
      await coach.get("/finance/overview", { query: range() }),
      coach,
      "coach overview",
      [403],
    );
  });
});

// ===== role matrix ================================================================================
const OFFICE: PersonaKey[] = ["owner", "admin", "finance"];
const SUBMITTERS: PersonaKey[] = ["owner", "admin", "finance", "frontDesk", "branchManager"];
const NO_MONEY: PersonaKey[] = ["coach", "guardian", "athlete", "medical"];
const NO_PAYROLL: PersonaKey[] = [...NO_MONEY, "frontDesk", "branchManager"];

test.describe("finance: role matrix", () => {
  const month = ym(1);
  const reads: [string, Rec | undefined, PersonaKey[], PersonaKey[], string][] = [
    ["/finance/overview", range(), OFFICE, NO_MONEY, "report"],
    ["/finance/pnl", range(), OFFICE, NO_MONEY, "total"],
    ["/finance/settings", undefined, OFFICE, NO_PAYROLL, "approvalThresholdMinor"],
    ["/finance/pay-profiles", undefined, OFFICE, NO_PAYROLL, "profiles"],
    ["/finance/pay-runs", undefined, OFFICE, NO_PAYROLL, "runs"],
    ["/finance/payroll/preview", { month }, OFFICE, NO_PAYROLL, "payslips"],
    ["/finance/setup", undefined, SUBMITTERS, NO_MONEY, "branches"],
    ["/finance/categories", undefined, SUBMITTERS, NO_MONEY, "categories"],
    ["/finance/vendors", undefined, SUBMITTERS, NO_MONEY, "vendors"],
    ["/finance/expenses", undefined, SUBMITTERS, NO_MONEY, "expenses"],
    ["/finance/recurring", undefined, OFFICE, NO_MONEY, "items"],
  ];

  test("reads: allowed roles get 200 with the documented key; the rest get 403; anonymous gets 401", async ({
    as,
    anon,
  }) => {
    const P = await cast(as);
    const a = actor(anon, "anonymous");
    for (const [path, query, allowed, denied, key] of reads) {
      for (const k of Object.keys(PERSONAS) as PersonaKey[]) {
        const who = P[k];
        const r = await who.get(path, query ? { query: query as CallOptions["query"] } : undefined);
        if (allowed.includes(k))
          check(r.status === 200 && key in R(r.json), r, who, `${k} reads ${path}`);
        else if (denied.includes(k)) refused(r, who, `${k} reads ${path}`, [403]);
        else check(r.status < 500, r, who, `${k} reads ${path} (unspecified: only no 5xx)`);
      }
      const r = await a.get(path, query ? { query: query as CallOptions["query"] } : undefined);
      check(r.status === 401, r, a, `anonymous GET ${path} is 401`, "isolation");
    }
  });

  test("writes: roles without the permission are refused before anything changes", async ({
    as,
    cleanup,
    anon,
  }) => {
    const c = await context(await cast(as), cleanup);
    const id = (p: string) => freshId(p);
    const writes: [Method, string, Rec, PersonaKey[]][] = [
      ["POST", "/finance/expenses", expenseBody(c), NO_MONEY],
      ["POST", "/finance/expenses/decide", { ids: [id("exp")], approve: true }, NO_PAYROLL],
      ["POST", "/finance/expenses/pay", { ids: [id("exp")] }, NO_PAYROLL],
      [
        "POST",
        "/finance/categories",
        { code: "ee_denied", name: "x", vatReclaimable: true },
        NO_PAYROLL,
      ],
      ["POST", "/finance/vendors", { name: "x", taxNumber: "1" }, NO_PAYROLL],
      [
        "POST",
        "/finance/recurring",
        {
          branchScopeId: c.branchId,
          categoryId: c.categoryId,
          payee: { kind: "vendor", vendorId: c.vendorId },
          description: "x",
          totalMinor: 1,
          vatRateBps: 0,
          cadence: "monthly",
          startsOn: day(5),
          endsOn: null,
          active: false,
        },
        NO_PAYROLL,
      ],
      ["PATCH", "/finance/settings", { patch: {} }, NO_PAYROLL],
      [
        "POST",
        "/finance/pay-profiles",
        {
          staffId: id("stf"),
          branchScopeId: c.branchId,
          startsOn: "2025-01-01",
          endsOn: null,
          salaryMonthlyMinor: 1,
          allowances: [],
          perSessionMinor: 0,
          perMatchMinor: 0,
          assistantRateBps: 0,
          commissionBps: 0,
          displayName: "x",
        },
        NO_PAYROLL,
      ],
      ["POST", "/finance/pay-runs", { month: ym(1) }, NO_PAYROLL],
      ["POST", `/finance/pay-runs/${id("prn")}/adjustments`, { remove: id("pad") }, NO_PAYROLL],
      ["PUT", `/finance/pay-runs/${id("prn")}/approve`, {}, NO_PAYROLL],
      ["POST", `/finance/pay-runs/${id("prn")}/export`, { format: "bank_csv" }, NO_PAYROLL],
      ["PUT", `/finance/pay-runs/${id("prn")}/paid`, {}, NO_PAYROLL],
    ];
    for (const [method, path, body, denied] of writes)
      for (const k of denied) {
        const who = c.P[k];
        refused(await who.call(method, path, { body }), who, `${k} ${method} ${path}`, [403]);
      }
    // Approving payroll needs payroll.approve: finance has everything else for payroll, but not this.
    refused(
      await c.P.finance.put(`/finance/pay-runs/${id("prn")}/approve`, {}),
      c.P.finance,
      "finance approves payroll",
      [403],
    );
    const a = actor(anon, "anonymous");
    for (const [method, path, body] of writes) {
      const r = await a.call(method, path, { body });
      check(r.status === 401, r, a, `anonymous ${method} ${path} is 401`, "isolation");
    }
  });
});

// ===== idempotency ================================================================================
test.describe("finance: idempotency", () => {
  test("same key replays once; same key with another body is refused; no key is a 400", async ({
    as,
    cleanup,
  }) => {
    const c = await context(await cast(as), cleanup);
    const { owner, finance } = c.P;
    const key = `e2e-${randomUUID()}`;
    const body = expenseBody(c, { description: unique("idem") });

    const a = ok(
      await finance.post("/finance/expenses", body, { idempotencyKey: key }),
      finance,
      "first",
    );
    const b = ok(
      await finance.post("/finance/expenses", body, { idempotencyKey: key }),
      finance,
      "replay",
    );
    const id = str(R(a.json).id);
    expect.soft(R(b.json).id, "replay returns the same expense").toBe(id);
    const mine = arr(R((await finance.get("/finance/expenses")).json).expenses).filter(
      (x) => x.description === body.description,
    );
    expect.soft(mine, "exactly one expense").toHaveLength(1);
    const clash = await finance.post(
      "/finance/expenses",
      { ...body, totalMinor: c.small + 1 },
      { idempotencyKey: key },
    );
    check(clash.status === 412, clash, finance, "same key, different body is failed_precondition");
    clientError(
      await finance.post("/finance/expenses", body, { idempotencyKey: false }),
      finance,
      "missing Idempotency-Key",
    );
    clientError(
      await finance.post("/finance/expenses", body, { idempotencyKey: "short" }),
      finance,
      "Idempotency-Key too short",
    );

    await test.step("approval books the payable once", async () => {
      const owed = async () =>
        minor(
          arr(R((await finance.get("/finance/vendors")).json).vendors).find(
            (v) => v.id === c.vendorId,
          )?.owed,
        );
      const before = await owed();
      const k = `e2e-${randomUUID()}`;
      bulkOk(
        await owner.post(
          "/finance/expenses/decide",
          { ids: [id], approve: true },
          { idempotencyKey: k },
        ),
        owner,
        id,
        "approve",
      );
      const replay = await owner.post(
        "/finance/expenses/decide",
        { ids: [id], approve: true },
        { idempotencyKey: k },
      );
      check(replay.status === 200, replay, owner, "approve replay answers 200");
      await expect.poll(owed).toBe(before + c.small);
      const pk = `e2e-${randomUUID()}`;
      bulkOk(
        await finance.post("/finance/expenses/pay", { ids: [id] }, { idempotencyKey: pk }),
        finance,
        id,
        "pay",
      );
      await finance.post("/finance/expenses/pay", { ids: [id] }, { idempotencyKey: pk });
      await expect.poll(owed, { message: "paid exactly once" }).toBe(before);
      expect.soft((await overviewOf(owner)).ledgerBalanced).toBe(true);
    });

    await test.step("catalogue creates apply once", async () => {
      const vk = `e2e-${randomUUID()}`;
      const vb = { name: unique("vendor"), taxNumber: "300000000000003" };
      const v1 = ok(
        await finance.post("/finance/vendors", vb, { idempotencyKey: vk }),
        finance,
        "vendor",
      );
      const v2 = ok(
        await finance.post("/finance/vendors", vb, { idempotencyKey: vk }),
        finance,
        "vendor replay",
      );
      const vid = str(R(v1.json).id);
      cleanup.add("archive vendor", () =>
        finance.post("/finance/vendors", {
          id: vid,
          name: vb.name,
          taxNumber: vb.taxNumber,
          archived: true,
        }),
      );
      expect.soft(R(v2.json).id).toBe(vid);
      expect
        .soft(
          arr(R((await finance.get("/finance/vendors")).json).vendors).filter(
            (v) => v.name === vb.name,
          ),
        )
        .toHaveLength(1);
    });
  });
});

// ===== tenant isolation ===========================================================================
test.describe("finance: tenant isolation (tenant B = the seeded owner acting in Ace Tennis Club)", () => {
  test("B lists none of A's rows and cannot read or change A's records", async ({
    as,
    cleanup,
    tenantB,
  }) => {
    const c = await context(await cast(as), cleanup);
    const { owner, finance } = c.P;
    const B = actor(tenantB, "tenantB");

    const exp = ok(await submit(c), finance, "A: expense");
    const expId = str(R(exp.json).id);
    const profile = ok(
      await finance.post("/finance/pay-profiles", {
        staffId: freshId("stf"),
        branchScopeId: c.branchId,
        startsOn: "2025-01-01",
        endsOn: null,
        salaryMonthlyMinor: 100_000,
        allowances: [],
        perSessionMinor: 0,
        perMatchMinor: 0,
        assistantRateBps: 0,
        commissionBps: 0,
        active: false,
        displayName: unique("staff"),
        bank: {
          bankName: "E2E Bank",
          accountName: "E2E Person",
          iban: TEST_IBAN,
          routingCode: "123456789",
        },
      }),
      finance,
      "A: pay profile",
    );
    const profileId = str(R(profile.json).id);
    const month = await freeMonth(finance);
    let runId = "";
    if (month)
      runId = str(
        R(ok(await finance.post("/finance/pay-runs", { month }), finance, "A: draft run").json).id,
      );
    const rec = ok(
      await finance.post("/finance/recurring", {
        branchScopeId: c.branchId,
        categoryId: c.categoryId,
        payee: { kind: "vendor", vendorId: c.vendorId },
        description: unique("rent"),
        totalMinor: 900,
        vatRateBps: 500,
        cadence: "monthly",
        startsOn: day(60),
        endsOn: null,
        active: true,
      }),
      finance,
      "A: recurring",
    );
    const recId = str(R(rec.json).id);
    cleanup.add("deactivate recurring", () =>
      finance.post("/finance/recurring", {
        id: recId,
        branchScopeId: c.branchId,
        categoryId: c.categoryId,
        payee: { kind: "vendor", vendorId: c.vendorId },
        description: "retired",
        totalMinor: 900,
        vatRateBps: 500,
        cadence: "monthly",
        startsOn: day(60),
        endsOn: null,
        active: false,
      }),
    );
    const probe = [expId, profileId, runId, recId, c.categoryId, c.vendorId, c.branchId].filter(
      Boolean,
    );

    await test.step("lists are free of A's ids", async () => {
      for (const [path, query] of [
        ["/finance/expenses", undefined],
        ["/finance/categories", undefined],
        ["/finance/vendors", undefined],
        ["/finance/recurring", undefined],
        ["/finance/pay-profiles", undefined],
        ["/finance/pay-runs", undefined],
        ["/finance/setup", undefined],
        ["/finance/overview", range()],
        ["/finance/pnl", range()],
      ] as const) {
        const r = await B.get(path, query ? { query } : undefined);
        check(r.status === 200 || r.status === 403, r, B, `B reads ${path}`);
        const leaked = probe.filter((x) => r.text.includes(x));
        check(
          leaked.length === 0,
          r,
          B,
          `B's ${path} leaks A's ids: ${leaked.join(",")}`,
          "isolation",
        );
      }
    });

    await test.step("reads and writes by id are misses", async () => {
      const get = await B.get(`/finance/expenses/${expId}`);
      check(get.status === 404, get, B, "B reads A's expense", "isolation");
      if (runId) {
        const run = await B.get(`/finance/pay-runs/${runId}`);
        check(run.status === 404, run, B, "B reads A's pay run", "isolation");
        for (const [method, path, body] of [
          ["PUT", `/finance/pay-runs/${runId}/approve`, {}],
          ["POST", `/finance/pay-runs/${runId}/export`, { format: "bank_csv" }],
          ["PUT", `/finance/pay-runs/${runId}/paid`, {}],
          ["POST", `/finance/pay-runs/${runId}/adjustments`, { remove: freshId("pad") }],
        ] as const) {
          const r = await B.call(method, path, { body });
          check([403, 404].includes(r.status), r, B, `B ${method} ${path}`, "isolation");
        }
      }
      bulkFailed(
        await B.post("/finance/expenses/decide", { ids: [expId], approve: true }),
        B,
        expId,
        "B approves A's expense",
      );
      bulkFailed(
        await B.post("/finance/expenses/pay", { ids: [expId] }),
        B,
        expId,
        "B pays A's expense",
      );
      const edit = await B.post("/finance/pay-profiles", {
        id: profileId,
        staffId: freshId("stf"),
        branchScopeId: c.branchId,
        startsOn: "2025-01-01",
        endsOn: null,
        salaryMonthlyMinor: 1,
        allowances: [],
        perSessionMinor: 0,
        perMatchMinor: 0,
        assistantRateBps: 0,
        commissionBps: 0,
        displayName: "hijack",
      });
      check(
        edit.status >= 400 && edit.status < 500,
        edit,
        B,
        "B edits A's pay profile",
        "isolation",
      );
      const sub = await B.post(
        "/finance/expenses",
        expenseBody(c, { description: unique("cross") }),
      );
      check(
        sub.status >= 400 && sub.status < 500,
        sub,
        B,
        "B submits against A's branch, category and vendor",
        "isolation",
      );
      const cat = await B.post("/finance/categories", {
        id: c.categoryId,
        code: "ee_hijack",
        name: "hijacked",
        vatReclaimable: true,
      });
      check(cat.status >= 400 && cat.status < 500, cat, B, "B edits A's category", "isolation");
      const ven = await B.post("/finance/vendors", {
        id: c.vendorId,
        name: "hijacked",
        taxNumber: "1",
      });
      check(ven.status >= 400 && ven.status < 500, ven, B, "B edits A's vendor", "isolation");
    });

    await test.step("A's records are unchanged", async () => {
      expect.soft((await expenseOf(owner, expId)).status).toBe("submitted");
      const p = arr(R((await owner.get("/finance/pay-profiles")).json).profiles).find(
        (x) => x.id === profileId,
      );
      expect.soft(minor(p?.salaryMonthly), "A's profile salary").toBe(100_000);
      if (runId)
        expect
          .soft((await owner.get(`/finance/pay-runs/${runId}`).then((r) => R(r.json))).status)
          .toBe("draft");
      const v = arr(R((await finance.get("/finance/vendors")).json).vendors).find(
        (x) => x.id === c.vendorId,
      );
      expect.soft(v?.name, "A's vendor name").not.toBe("hijacked");
    });
  });

  test("a tenant id sent by the client is ignored; settings and idempotency keys do not cross tenants", async ({
    as,
    cleanup,
    tenantB,
  }) => {
    const c = await context(await cast(as), cleanup);
    const { owner, finance } = c.P;
    const B = actor(tenantB, "tenantB");
    const aTenant = str(R((await owner.get("/identity/me")).json).activeTenantId);
    expect(aTenant, "tenant A id").toBeTruthy();

    await test.step("tenant id in body, query and headers", async () => {
      const name = unique("vendor");
      const r = await B.post(
        "/finance/vendors",
        { name, taxNumber: "1", tenantId: aTenant, tenant_id: aTenant },
        { headers: { "X-Tenant-Id": aTenant }, query: { tenantId: aTenant } },
      );
      if (r.ok)
        cleanup.add("archive B vendor", () =>
          B.post("/finance/vendors", {
            id: str(R(r.json).id),
            name,
            taxNumber: "1",
            archived: true,
          }),
        );
      const inA = arr(R((await finance.get("/finance/vendors")).json).vendors).some(
        (v) => v.name === name,
      );
      check(!inA, r, B, "B's vendor created with A's tenant id must not appear in A", "isolation");
      const read = await B.get("/finance/vendors", {
        query: { tenantId: aTenant },
        headers: { "X-Tenant-Id": aTenant },
      });
      check(
        read.status === 200 && !read.text.includes(c.vendorId),
        read,
        B,
        "B's read with A's tenant id sees B's data only",
        "isolation",
      );
    });

    await test.step("B's settings change does not touch A's", async () => {
      const s0 = R((await finance.get("/finance/settings")).json);
      const marker = 4_321;
      const set = await B.patch("/finance/settings", {
        patch: { receiptRequiredOverMinor: marker },
      });
      const bBefore = R((await B.get("/finance/settings")).json);
      cleanup.add("restore B settings", async () => {
        if (set.ok)
          await B.patch("/finance/settings", {
            patch: {
              receiptRequiredOverMinor:
                num(bBefore.receiptRequiredOverMinor) === marker
                  ? 10_000
                  : num(bBefore.receiptRequiredOverMinor),
            },
          });
      });
      const a1 = R((await finance.get("/finance/settings")).json);
      check(
        num(a1.receiptRequiredOverMinor) === num(s0.receiptRequiredOverMinor),
        set,
        B,
        "A's settings changed after B patched its own",
        "isolation",
      );
    });

    await test.step("the same Idempotency-Key in two tenants never replays across them", async () => {
      const key = `e2e-${randomUUID()}`;
      const vb = { name: unique("vendor"), taxNumber: "300000000000003" };
      const a = ok(
        await finance.post("/finance/vendors", vb, { idempotencyKey: key }),
        finance,
        "A creates",
      );
      const aid = str(R(a.json).id);
      cleanup.add("archive A vendor", () =>
        finance.post("/finance/vendors", {
          id: aid,
          name: vb.name,
          taxNumber: vb.taxNumber,
          archived: true,
        }),
      );
      const b = await B.post("/finance/vendors", vb, { idempotencyKey: key });
      if (b.ok)
        cleanup.add("archive B vendor 2", () =>
          B.post("/finance/vendors", {
            id: str(R(b.json).id),
            name: vb.name,
            taxNumber: vb.taxNumber,
            archived: true,
          }),
        );
      check(
        !(b.ok && R(b.json).id === aid),
        b,
        B,
        "B received A's recorded response for the same key",
        "isolation",
      );
    });
  });
});
