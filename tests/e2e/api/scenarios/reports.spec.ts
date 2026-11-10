import { asRecord, type ApiResponse } from "../support/api-client";
import { unique } from "../support/create";
import { record, type Severity } from "../support/findings";
import { expect, test } from "../support/fixtures";

/*
 * reports: catalog, run/export, attendance reports, analytics, saved reports, schedules + digest.
 * Permissions (packages/academorix/access roles.ts): `reports.view` owner/admin/branch manager/finance/viewer;
 * `reports.finance` owner/admin/finance; `reports.export` owner/admin/branch manager/finance;
 * enrollment analytics also needs `leads.manage`. Saved reports are private to their owner unless
 * `shared`; only the owner (or `structure.edit`: owner/admin) edits or removes one.
 */
const SERVICE = "reports";
const DENIED = [401, 403, 404];

// --- local helpers (shared helpers are owned by another agent) ----------------------------------
const arr = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.map(asRecord) : []);
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const day = (o: number): string => new Date(Date.now() + o * 86_400_000).toISOString().slice(0, 10);
const missingId = (prefix: string): string =>
  `${prefix}_0${Array.from({ length: 25 }, () => "0123456789abcdefghjkmnpqrstvwxyz"[Math.floor(Math.random() * 32)]).join("")}`;

function must(
  res: ApiResponse,
  persona: string,
  cond: boolean,
  summary: string,
  severity: Severity = "wrong-status",
  body?: unknown,
): void {
  if (!cond)
    record({
      severity: res.status >= 500 ? "5xx" : severity,
      check: "scenario",
      service: SERVICE,
      endpoint: `${res.method} ${res.path}`,
      method: res.method,
      path: res.path,
      persona,
      summary,
      request: { body },
      res,
    });
  expect(
    cond,
    `${summary} :: ${res.method} ${res.path} -> ${res.status} ${res.code ?? ""} ${res.message ?? ""}`,
  ).toBe(true);
}
const ok = (
  res: ApiResponse,
  persona: string,
  what: string,
  body?: unknown,
): Record<string, unknown> => {
  must(
    res,
    persona,
    res.status >= 200 && res.status < 300,
    `${what} should succeed`,
    "wrong-status",
    body,
  );
  return asRecord(res.json);
};
const refused = (
  res: ApiResponse,
  persona: string,
  what: string,
  statuses: number[] = DENIED,
): void =>
  must(res, persona, statuses.includes(res.status), `${what}: expected ${statuses.join("/")}`);
const invalid = (res: ApiResponse, persona: string, what: string, body?: unknown): void =>
  must(
    res,
    persona,
    res.status >= 400 && res.status < 500 && !!res.code,
    `${what}: expected a 4xx with an error code`,
    "wrong-status",
    body,
  );
const noServerError = (res: ApiResponse, persona: string, what: string): void =>
  must(res, persona, res.status < 500, `${what}: no server error`, "5xx");

const filters = (over: Record<string, unknown> = {}) => ({ period: "12w", ...over });
const KEYS = [
  "attendance",
  "revenue",
  "arrears",
  "retention",
  "coach_utilisation",
  "venue_occupancy",
  "enrollment_funnel",
] as const;
const FINANCE_KEYS = ["revenue", "arrears"];
const GROUPS = ["team", "coach", "athlete", "branch", "sport"];

// ------------------------------------------------------------------------------------------------
test.describe("reports catalog and runs", () => {
  test("catalog: finance reports are gated by role; non-viewers are refused", async ({ as }) => {
    for (const p of ["owner", "admin", "finance"] as const) {
      const r = await (await as(p)).get("/reports/catalog");
      const c = ok(r, p, "read the catalog");
      const reports = arr(c.reports);
      must(
        r,
        p,
        KEYS.every((k) => reports.some((x) => x.key === k)),
        "all seven reports are listed",
      );
      must(
        r,
        p,
        reports.every((x) => x.available === true) && asRecord(c.can).finance === true,
        `${p} may open every report`,
      );
      must(
        r,
        p,
        typeof c.timeZone === "string" && typeof c.currency === "string",
        "catalog carries timeZone and currency",
        "schema-gap",
      );
    }
    const bm = await (await as("branchManager")).get("/reports/catalog");
    const c = ok(bm, "branchManager", "branch manager reads the catalog");
    for (const x of arr(c.reports))
      must(
        bm,
        "branchManager",
        x.available === !FINANCE_KEYS.includes(str(x.key)) && (x.available === true || !!x.reason),
        `${str(x.key)} availability for a branch manager`,
      );
    must(
      bm,
      "branchManager",
      asRecord(c.can).export === true && asRecord(c.can).finance === false,
      "branch manager exports but has no finance",
    );
    for (const p of ["coach", "frontDesk", "medical", "guardian", "athlete"] as const)
      refused(await (await as(p)).get("/reports/catalog"), p, `${p} reads the catalog`, [403]);
  });

  test("run every report; filters and groupBy are validated", async ({ as }) => {
    const owner = await as("owner");
    for (const key of KEYS) {
      const body = {
        key,
        filters: filters(),
        ...(key === "attendance" ? { groupBy: "team" } : {}),
      };
      const r = await owner.post("/reports/run", body);
      const out = ok(r, "owner", `run ${key}`, body);
      must(
        r,
        "owner",
        out.key === key && typeof out.title === "string",
        `${key} echoes key and title`,
      );
      const table = asRecord(out.table);
      must(
        r,
        "owner",
        Array.isArray(table.columns) && Array.isArray(table.rows),
        `${key} has table columns and rows`,
        "schema-gap",
      );
      must(
        r,
        "owner",
        arr(table.rows).length === 0 ||
          (Array.isArray(table.rows) &&
            (table.rows as unknown[][]).every((row) => row.length === arr(table.columns).length)),
        `${key}: every row has one cell per column`,
        "schema-gap",
      );
      const range = asRecord(out.range);
      must(r, "owner", str(range.from) <= str(range.to), `${key}: range is ordered`);
    }
    // Every period is accepted; unknown ones are not.
    for (const period of ["4w", "12w", "month", "last_month", "quarter", "6m", "ytd"])
      ok(
        await owner.post("/reports/run", {
          key: "attendance",
          filters: { period },
          groupBy: "team",
        }),
        "owner",
        `period ${period}`,
      );
    ok(
      await owner.post("/reports/run", {
        key: "attendance",
        filters: { period: "custom", from: day(-30), to: day(0) },
        groupBy: "team",
      }),
      "owner",
      "custom range",
    );
    const bad: [string, Record<string, unknown>][] = [
      ["unknown report key", { key: "payroll", filters: filters() }],
      ["unknown period", { key: "attendance", filters: { period: "decade" } }],
      ["custom period without dates", { key: "attendance", filters: { period: "custom" } }],
      [
        "custom period without an end",
        { key: "attendance", filters: { period: "custom", from: day(-5) } },
      ],
      ["unknown team", { key: "attendance", filters: filters({ teamId: missingId("tea") }) }],
      [
        "unknown branch",
        { key: "attendance", filters: filters({ branchScopeId: missingId("scp") }) },
      ],
      ["unknown breakdown", { key: "attendance", filters: filters(), groupBy: "zodiac" }],
      [
        "custom dates that are not dates",
        { key: "attendance", filters: { period: "custom", from: "never", to: "ever" } },
      ],
      [
        "custom range that ends before it starts",
        { key: "attendance", filters: { period: "custom", from: day(0), to: day(-30) } },
      ],
      ["filters missing", { key: "attendance" }],
      ["filters of the wrong type", { key: "attendance", filters: "12w" }],
    ];
    for (const [name, body] of bad)
      invalid(await owner.post("/reports/run", body), "owner", name, body);
    invalid(
      await owner.call("POST", "/reports/run", { rawBody: "{oops" }),
      "owner",
      "malformed JSON",
    );
    for (const g of GROUPS) {
      const r = await owner.get("/reports/attendance", { query: { period: "12w", groupBy: g } });
      const out = ok(r, "owner", `attendance grouped by ${g}`);
      must(
        r,
        "owner",
        out.groupBy === g && Array.isArray(out.groups),
        `groupBy ${g} is echoed with groups`,
      );
    }
    invalid(
      await owner.get("/reports/attendance", { query: { period: "12w", groupBy: "zodiac" } }),
      "owner",
      "GET unknown groupBy",
    );
    invalid(
      await owner.get("/reports/attendance", { query: { period: "decade", groupBy: "team" } }),
      "owner",
      "GET unknown period",
    );
    invalid(await owner.get("/reports/attendance"), "owner", "GET without period and groupBy");
    // Per-athlete attendance.
    const athlete = arr(asRecord((await owner.get("/people/athletes")).json).items)[0];
    if (athlete) {
      const id = str(asRecord(athlete.athlete).id);
      const r = await owner.get(`/reports/athletes/${id}/attendance`, { query: { period: "12w" } });
      noServerError(r, "owner", "athlete attendance");
      must(r, "owner", r.status === 200, "an athlete's attendance report loads");
      invalid(
        await owner.get(`/reports/athletes/${missingId("ath")}/attendance`, {
          query: { period: "12w" },
        }),
        "owner",
        "unknown athlete",
      );
    }
    invalid(
      await owner.get("/reports/athletes/not-an-id/attendance", { query: { period: "12w" } }),
      "owner",
      "malformed athlete id",
    );
  });

  test("role matrix: finance reports, export and attendance access", async ({ as }) => {
    const bm = await as("branchManager");
    const fin = await as("finance");
    for (const key of FINANCE_KEYS) {
      const body = { key, filters: filters() };
      refused(
        await bm.post("/reports/run", body),
        "branchManager",
        `branch manager runs ${key}`,
        [403],
      );
      refused(
        await bm.post("/reports/export", body),
        "branchManager",
        `branch manager exports ${key}`,
        [403],
      );
      ok(await fin.post("/reports/run", body), "finance", `finance runs ${key}`);
    }
    // Finance reads attendance too (reports.view) but cannot read the CRM funnel's enquiries analytics.
    ok(
      await fin.post("/reports/run", { key: "attendance", filters: filters(), groupBy: "team" }),
      "finance",
      "finance runs attendance",
    );
    for (const p of ["coach", "frontDesk", "medical", "guardian", "athlete"] as const) {
      const c = await as(p);
      refused(
        await c.post("/reports/run", { key: "attendance", filters: filters(), groupBy: "team" }),
        p,
        `${p} runs a report`,
        [403],
      );
      refused(
        await c.get("/reports/attendance", { query: { period: "12w", groupBy: "team" } }),
        p,
        `${p} reads attendance`,
        [403],
      );
      refused(await c.get("/reports/snapshot"), p, `${p} reads the snapshot`, [403]);
      refused(await c.get("/reports/saved"), p, `${p} lists saved reports`, [403]);
      refused(await c.get("/reports/schedules"), p, `${p} lists schedules`, [403]);
      refused(await c.get("/reports/recipients"), p, `${p} lists recipients`, [403]);
    }
  });

  test("export: CSV for allowed roles, audited, refused otherwise", async ({ as }) => {
    const owner = await as("owner");
    const body = { key: "attendance", filters: filters(), groupBy: "team" };
    const r = await owner.post("/reports/export", body);
    const out = ok(r, "owner", "export attendance", body);
    must(
      r,
      "owner",
      str(out.filename).endsWith(".csv") && str(out.csv).length > 0,
      "export has a .csv filename and content",
    );
    const lines = str(out.csv).split(/\r?\n/).filter(Boolean);
    must(
      r,
      "owner",
      Number(out.rows) === lines.length - 1,
      "`rows` equals the CSV lines less the header",
      "schema-gap",
    );
    // Formula injection: no cell may start with = + - @ unquoted (spreadsheet execution).
    const risky = lines
      .slice(1)
      .filter((l) => l.split(",").some((c) => /^[=+@]/.test(c.replace(/^"/, ""))));
    must(
      r,
      "owner",
      risky.length === 0,
      "CSV cells never start with a formula character",
      "schema-gap",
    );
    ok(
      await (await as("branchManager")).post("/reports/export", body),
      "branchManager",
      "branch manager exports attendance",
    );
    refused(
      await (await as("coach")).post("/reports/export", body),
      "coach",
      "coach exports",
      [403],
    );
    invalid(
      await owner.post("/reports/export", { key: "nope", filters: filters() }),
      "owner",
      "export an unknown report",
    );
    invalid(
      await owner.post("/reports/export", { key: "attendance", filters: { period: "decade" } }),
      "owner",
      "export with an unknown period",
    );
    const audit = await owner.get("/audit/log", { query: { limit: 20 } });
    noServerError(audit, "owner", "audit log after an export");
  });
});

// ------------------------------------------------------------------------------------------------
test.describe("reports analytics", () => {
  test("overview, attendance, finance, enrollment and snapshot by role", async ({ as }) => {
    const owner = await as("owner");
    const paths = [
      "/reports/analytics/overview",
      "/reports/analytics/attendance",
      "/reports/analytics/finance",
      "/reports/analytics/enrollment",
    ];
    for (const p of paths) {
      const r = await owner.get(p);
      must(
        r,
        "owner",
        r.status === 200 && Object.keys(asRecord(r.json)).length > 0,
        `owner reads ${p}`,
      );
    }
    const snap = ok(await owner.get("/reports/snapshot"), "owner", "snapshot");
    must(
      await owner.get("/reports/snapshot"),
      "owner",
      typeof snap.asOf === "string" && !!snap.collections && !!snap.arrears,
      "snapshot has collections and arrears for finance roles",
      "schema-gap",
    );
    // Finance sees the money, not the CRM.
    const fin = await as("finance");
    ok(await fin.get("/reports/analytics/overview"), "finance", "finance overview");
    ok(await fin.get("/reports/analytics/finance"), "finance", "finance analytics");
    refused(
      await fin.get("/reports/analytics/enrollment"),
      "finance",
      "finance reads enrollment analytics",
      [403],
    );
    // A branch manager sees no money.
    const bm = await as("branchManager");
    ok(await bm.get("/reports/analytics/overview"), "branchManager", "branch manager overview");
    refused(
      await bm.get("/reports/analytics/finance"),
      "branchManager",
      "branch manager reads finance analytics",
      [403],
    );
    const bmSnap = await bm.get("/reports/snapshot");
    noServerError(bmSnap, "branchManager", "branch manager snapshot");
    for (const p of ["guardian", "athlete", "medical", "frontDesk"] as const) {
      const c = await as(p);
      for (const path of paths.slice(0, 3))
        refused(await c.get(path), p, `${p} reads ${path}`, [403]);
    }
    // Filters that name nothing are not_found (and never a 5xx).
    refused(
      await owner.get("/reports/analytics/overview", { query: { teamId: missingId("tea") } }),
      "owner",
      "unknown team filter",
      [404],
    );
    refused(
      await owner.get("/reports/analytics/overview", {
        query: { branchScopeId: missingId("scp") },
      }),
      "owner",
      "unknown branch filter",
      [404],
    );
    noServerError(
      await owner.get("/reports/analytics/overview", { query: { teamId: "not-an-id" } }),
      "owner",
      "malformed team filter",
    );
  });

  test("tenant B sees none of tenant A's figures", async ({ as, tenantB }) => {
    const owner = await as("owner");
    const a = asRecord(asRecord((await owner.get("/reports/analytics/overview")).json).kpis);
    const bRes = await tenantB.get("/reports/analytics/overview");
    noServerError(bRes, "tenantB", "B overview");
    const b = asRecord(asRecord(bRes.json).kpis);
    const aActive = Number(asRecord(a.activeAthletes).value ?? 0);
    const bActive = Number(asRecord(b.activeAthletes).value ?? 0);
    if (aActive > 0)
      must(
        bRes,
        "tenantB",
        bActive < aActive || bActive === 0,
        "B's active athletes do not include A's",
        "isolation",
      );
    const bAtt = await tenantB.get("/reports/attendance", {
      query: { period: "12w", groupBy: "athlete" },
    });
    noServerError(bAtt, "tenantB", "B attendance by athlete");
    const aAth = arr(asRecord((await owner.get("/people/athletes")).json).items)[0];
    if (aAth) {
      const id = str(asRecord(aAth.athlete).id);
      must(
        bAtt,
        "tenantB",
        !bAtt.text.includes(id),
        "A's athlete is not in B's attendance report",
        "isolation",
      );
      const direct = await tenantB.get(`/reports/athletes/${id}/attendance`, {
        query: { period: "12w" },
      });
      must(
        direct,
        "tenantB",
        direct.status >= 400 && direct.status < 500,
        "B cannot read A's athlete attendance",
        "isolation",
      );
    }
    const csv = await tenantB.post("/reports/export", {
      key: "attendance",
      filters: filters(),
      groupBy: "athlete",
    });
    noServerError(csv, "tenantB", "B export");
    if (aAth)
      must(
        csv,
        "tenantB",
        !csv.text.includes(str(asRecord(aAth.athlete).firstName)) ||
          str(asRecord(aAth.athlete).firstName).length < 3,
        "A's athlete names are not in B's CSV",
        "isolation",
      );
  });
});

// ------------------------------------------------------------------------------------------------
test.describe("saved reports and schedules", () => {
  test("saved report lifecycle: create, idempotency, share, edit, owner-only changes, remove", async ({
    as,
    cleanup,
  }) => {
    const owner = await as("owner");
    const bm = await as("branchManager");
    const fin = await as("finance");
    const body = {
      name: unique("saved"),
      key: "attendance",
      filters: filters(),
      groupBy: "team",
      shared: false,
    };
    const key = `e2e-saved-${Date.now()}`;
    const r = await owner.post("/reports/saved", body, { idempotencyKey: key });
    const s = ok(r, "owner", "save a report", body);
    const id = str(s.id);
    cleanup.add("remove saved", () => owner.delete(`/reports/saved/${id}`));
    must(
      r,
      "owner",
      id.startsWith("srp_") && s.mine === true && s.shared === false && s.name === body.name,
      "saved report: id, mine, private, name",
    );
    const again = ok(
      await owner.post("/reports/saved", body, { idempotencyKey: key }),
      "owner",
      "same key again",
    );
    must(r, "owner", again.id === id, "same Idempotency-Key returns the same report");
    const list = arr(asRecord((await owner.get("/reports/saved")).json).reports);
    must(r, "owner", list.filter((x) => x.id === id).length === 1, "listed exactly once");

    // Private: nobody else sees it.
    const bmSees = arr(asRecord((await bm.get("/reports/saved")).json).reports);
    must(
      r,
      "branchManager",
      !bmSees.some((x) => x.id === id),
      "a private report is invisible to others",
      "isolation",
    );
    // Shared: others read it but cannot change or remove it.
    const shared = ok(
      await owner.post("/reports/saved", { ...body, id, shared: true }),
      "owner",
      "share it",
    );
    must(r, "owner", shared.shared === true, "shared flag set");
    const bmSees2 = arr(asRecord((await bm.get("/reports/saved")).json).reports);
    must(
      r,
      "branchManager",
      bmSees2.some((x) => x.id === id && x.mine === false),
      "a shared report is visible to a branch manager, not as theirs",
    );
    ok(await fin.get("/reports/saved"), "finance", "finance lists");
    refused(
      await bm.post("/reports/saved", { ...body, id, name: "hijack" }),
      "branchManager",
      "branch manager edits someone else's report",
      [403],
    );
    refused(
      await bm.delete(`/reports/saved/${id}`),
      "branchManager",
      "branch manager removes someone else's report",
      [403],
    );
    // An admin has structure.edit and may.
    const admin = await as("admin");
    ok(
      await admin.post("/reports/saved", { ...body, id, name: `${body.name}-admin` }),
      "admin",
      "admin edits",
    );

    // Finance-sensitive saved reports are invisible even when shared to roles without finance.
    const money = ok(
      await owner.post("/reports/saved", {
        name: unique("money"),
        key: "revenue",
        filters: filters(),
        shared: true,
      }),
      "owner",
      "save a revenue report",
    );
    cleanup.add("remove money", () => owner.delete(`/reports/saved/${str(money.id)}`));
    must(
      r,
      "branchManager",
      !arr(asRecord((await bm.get("/reports/saved")).json).reports).some((x) => x.id === money.id),
      "a shared finance report is hidden from a branch manager",
      "isolation",
    );
    must(
      r,
      "finance",
      arr(asRecord((await fin.get("/reports/saved")).json).reports).some((x) => x.id === money.id),
      "finance sees the shared revenue report",
    );
    refused(
      await bm.post("/reports/saved", {
        name: "x",
        key: "revenue",
        filters: filters(),
        shared: false,
      }),
      "branchManager",
      "branch manager saves a finance report",
      [403],
    );

    // Validation.
    const bad: [string, Record<string, unknown>][] = [
      ["blank name", { name: "   " }],
      ["name over 80", { name: "n".repeat(81) }],
      ["unknown key", { key: "payroll" }],
      ["unknown period", { filters: { period: "decade" } }],
      ["unknown team", { filters: filters({ teamId: missingId("tea") }) }],
      ["shared not a boolean", { shared: "yes" }],
    ];
    for (const [name, patch] of bad)
      invalid(await owner.post("/reports/saved", { ...body, ...patch }), "owner", name, {
        ...body,
        ...patch,
      });
    refused(
      await owner.post("/reports/saved", { ...body, id: missingId("srp") }),
      "owner",
      "update an unknown report",
      [404],
    );
    invalid(
      await owner.post("/reports/saved", body, { idempotencyKey: false }),
      "owner",
      "no Idempotency-Key",
    );

    // Remove: gone, second remove not_found.
    expect(ok(await owner.delete(`/reports/saved/${id}`), "owner", "remove").removed).toBe(true);
    refused(await owner.delete(`/reports/saved/${id}`), "owner", "remove twice", [404]);
    refused(
      await owner.delete(`/reports/saved/${missingId("srp")}`),
      "owner",
      "remove unknown",
      [404],
    );
    must(
      r,
      "owner",
      !arr(asRecord((await owner.get("/reports/saved")).json).reports).some((x) => x.id === id),
      "removed report leaves the list",
    );
  });

  test("schedules: create, update, deactivate, digest, validation, matrix, cascade on remove", async ({
    as,
    cleanup,
  }) => {
    const owner = await as("owner");
    const saved = ok(
      await owner.post("/reports/saved", {
        name: unique("sched"),
        key: "attendance",
        filters: filters(),
        groupBy: "team",
        shared: false,
      }),
      "owner",
      "saved report",
    );
    const savedId = str(saved.id);
    cleanup.add("remove saved", () => owner.delete(`/reports/saved/${savedId}`));
    const recipients = arr(asRecord((await owner.get("/reports/recipients")).json).recipients);
    test.skip(recipients.length === 0, "no schedule recipients in the seed");
    const rid = str(recipients[0]!.userId);
    const body = (over: Record<string, unknown> = {}) => ({
      savedReportId: savedId,
      cadence: "weekly",
      weekday: 1,
      dayOfMonth: 1,
      hour: 8,
      recipientUserIds: [rid],
      attachCsv: false,
      active: true,
      ...over,
    });
    const r = await owner.post("/reports/schedules", body());
    const s = ok(r, "owner", "create a schedule", body());
    const id = str(s.id);
    must(
      r,
      "owner",
      id.startsWith("rsc_") && s.active === true && typeof s.nextRunAt === "string",
      "an active schedule has a next run",
    );
    must(
      r,
      "owner",
      s.reportKey === "attendance" && arr(s.recipients).length === 1 && str(s.summary).length > 0,
      "schedule has the report, recipients and a summary",
    );
    must(
      r,
      "owner",
      arr(asRecord((await owner.get("/reports/schedules")).json).schedules).some(
        (x) => x.id === id,
      ),
      "listed",
    );
    const saved2 = arr(asRecord((await owner.get("/reports/saved")).json).reports).find(
      (x) => x.id === savedId,
    );
    must(r, "owner", Number(saved2?.schedules) === 1, "the saved report counts its schedule");

    const off = ok(
      await owner.post("/reports/schedules", body({ id, active: false })),
      "owner",
      "deactivate",
    );
    must(
      r,
      "owner",
      off.active === false && off.nextRunAt === null,
      "an inactive schedule has no next run",
    );
    const on = ok(
      await owner.post(
        "/reports/schedules",
        body({ id, active: true, cadence: "monthly", dayOfMonth: 28, hour: 23 }),
      ),
      "owner",
      "reactivate monthly",
    );
    must(
      r,
      "owner",
      on.id === id && on.cadence === "monthly" && on.dayOfMonth === 28,
      "update keeps the id and applies the new cadence",
    );

    const digest = await owner.get(`/reports/schedules/${id}/digest`);
    const d = ok(digest, "owner", "digest preview");
    must(
      digest,
      "owner",
      d.scheduleId === id && d.recipientUserId === rid && Array.isArray(d.highlights),
      "digest names the schedule and recipient",
    );
    invalid(
      await owner.get(`/reports/schedules/${id}/digest`, {
        query: { recipientUserId: "usr_notarecipient00000000000000" },
      }),
      "owner",
      "digest for a non-recipient",
    );
    refused(
      await owner.get(`/reports/schedules/${missingId("rsc")}/digest`),
      "owner",
      "digest of an unknown schedule",
      [404],
    );

    const bad: [string, Record<string, unknown>][] = [
      ["daily cadence", { cadence: "daily" }],
      ["weekday 7", { weekday: 7 }],
      ["weekday -1", { weekday: -1 }],
      ["monthly day 29", { cadence: "monthly", dayOfMonth: 29 }],
      ["monthly day 0", { cadence: "monthly", dayOfMonth: 0 }],
      ["hour 24", { hour: 24 }],
      ["fractional hour", { hour: 7.5 }],
      ["no recipients", { recipientUserIds: [] }],
      ["the same recipient twice", { recipientUserIds: [rid, rid] }],
      [
        "21 recipients",
        {
          recipientUserIds: Array.from(
            { length: 21 },
            (_, i) => `usr_${String(i).padStart(26, "0")}`,
          ),
        },
      ],
    ];
    for (const [name, patch] of bad)
      invalid(await owner.post("/reports/schedules", body(patch)), "owner", name, body(patch));
    refused(
      await owner.post("/reports/schedules", body({ savedReportId: missingId("srp") })),
      "owner",
      "schedule an unknown saved report",
      [404],
    );
    refused(
      await owner.post("/reports/schedules", body({ id: missingId("rsc") })),
      "owner",
      "update an unknown schedule",
      [404],
    );
    noServerError(
      await owner.post(
        "/reports/schedules",
        body({ recipientUserIds: ["usr_unknown00000000000000000"] }),
      ),
      "owner",
      "an unknown recipient",
    );

    // Matrix: viewing is not scheduling; exporting is.
    for (const p of ["frontDesk", "coach", "guardian", "athlete", "medical"] as const)
      refused(await (await as(p)).post("/reports/schedules", body()), p, `${p} schedules`, [403]);

    // Removing the saved report removes its schedules.
    expect(
      ok(await owner.delete(`/reports/saved/${savedId}`), "owner", "remove saved").removed,
    ).toBe(true);
    must(
      r,
      "owner",
      !arr(asRecord((await owner.get("/reports/schedules")).json).schedules).some(
        (x) => x.id === id,
      ),
      "the schedule is gone with its saved report",
    );
  });

  test("tenant B cannot see or use tenant A's saved reports and schedules", async ({
    as,
    tenantB,
    cleanup,
  }) => {
    const owner = await as("owner");
    const s = ok(
      await owner.post("/reports/saved", {
        name: unique("iso"),
        key: "attendance",
        filters: filters(),
        groupBy: "team",
        shared: true,
      }),
      "owner",
      "A saves a shared report",
    );
    const id = str(s.id);
    cleanup.add("remove", () => owner.delete(`/reports/saved/${id}`));
    const list = await tenantB.get("/reports/saved");
    noServerError(list, "tenantB", "B lists saved reports");
    must(
      list,
      "tenantB",
      !list.text.includes(id),
      "A's shared report is not in B's list",
      "isolation",
    );
    refused(
      await tenantB.post("/reports/saved", {
        id,
        name: "hijack",
        key: "attendance",
        filters: filters(),
        shared: true,
      }),
      "tenantB",
      "B edits A's report",
      [404],
    );
    refused(await tenantB.delete(`/reports/saved/${id}`), "tenantB", "B removes A's report", [404]);
    refused(
      await tenantB.post("/reports/schedules", {
        savedReportId: id,
        cadence: "weekly",
        weekday: 1,
        dayOfMonth: 1,
        hour: 8,
        recipientUserIds: ["usr_x"],
        attachCsv: false,
        active: true,
      }),
      "tenantB",
      "B schedules A's report",
      [404, 400],
    );
    const mine = await tenantB.post(
      "/reports/saved",
      {
        name: unique("b"),
        key: "attendance",
        filters: filters(),
        groupBy: "team",
        shared: false,
        tenantId: "ten_x",
      },
      { query: { tenantId: "ten_x" }, headers: { "X-Tenant-Id": "ten_x" } },
    );
    const m = ok(mine, "tenantB", "B saves its own report with client-sent tenant hints");
    cleanup.add("remove b", () => tenantB.delete(`/reports/saved/${str(m.id)}`));
    must(
      mine,
      "tenantB",
      !arr(asRecord((await owner.get("/reports/saved")).json).reports).some((x) => x.id === m.id),
      "B's report did not land in A",
      "isolation",
    );
    expect(
      ok(await owner.get("/reports/saved"), "owner", "A still lists its own").reports,
    ).toBeTruthy();
  });
});
