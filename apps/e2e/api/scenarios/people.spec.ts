import { randomBytes } from "node:crypto";

import {
  asRecord,
  type ApiClient,
  type ApiResponse,
  type CallOptions,
  type Method,
} from "../support/api-client";
import type { Cleanup } from "../support/create";
import { expect, test } from "../support/fixtures";
import { record, type Severity } from "../support/findings";
import { PERSONA_KEYS, type PersonaKey } from "../support/personas";

/*
 * people: athletes, guardians / families, documents, consents and the Academorix ID person links.
 * Scenarios per entity: lifecycle, role matrix, tenant isolation, idempotency, validation edges.
 * Every unexpected result goes to the findings report (record) AND fails the test (expect.soft).
 * Helpers are local to this file by design (shared helpers belong to the harness owner).
 */
const SERVICE = "people";

// --- local helpers -----------------------------------------------------------------------------

type Want = "2xx" | readonly number[];
const PUBLIC_ID = /\/[a-z]{2,6}_[0-9a-z]{20,}/g;
const pattern = (p: string): string => p.replace(/\?.*$/, "").replace(PUBLIC_ID, "/:id");
const rec = asRecord;
const arr = (v: unknown): Record<string, unknown>[] =>
  Array.isArray(v) ? v.map((x) => asRecord(x)) : [];
const str = (v: unknown): string => (typeof v === "string" ? v : "");

/** Judge a response: record a finding and soft-fail when it is not what the brief expects. */
function verdict(
  r: ApiResponse,
  persona: string,
  want: Want,
  what: string,
  sev: Severity = "wrong-status",
  request: { body?: unknown; query?: unknown } = {},
): ApiResponse {
  const good = want === "2xx" ? r.status >= 200 && r.status < 300 : want.includes(r.status);
  if (!good)
    record({
      severity: r.status >= 500 ? "5xx" : sev,
      check: "scenario",
      service: SERVICE,
      endpoint: `${r.method} ${pattern(r.path)}`,
      method: r.method,
      path: pattern(r.path),
      persona,
      summary: `${what}: expected ${want === "2xx" ? "2xx" : want.join("/")}, got ${r.status} ${r.code ?? ""}`,
      request,
      res: r,
    });
  expect
    .soft(
      good,
      `${what}: ${r.method} ${r.path} -> ${r.status} ${r.code ?? ""} ${r.message ?? ""} (expected ${want === "2xx" ? "2xx" : want.join("/")})`,
    )
    .toBe(true);
  return r;
}

/** Call + judge. */
async function step(
  c: ApiClient,
  persona: string,
  method: Method,
  path: string,
  want: Want,
  what: string,
  opts: CallOptions & { sev?: Severity } = {},
): Promise<ApiResponse> {
  const r = await c.call(method, path, opts);
  return verdict(r, persona, want, what, opts.sev, { body: opts.body, query: opts.query });
}

/** Like `step`, but stops the test when the call fails (later steps depend on it). */
async function must(
  c: ApiClient,
  persona: string,
  method: Method,
  path: string,
  want: Want,
  what: string,
  opts: CallOptions & { sev?: Severity } = {},
): Promise<ApiResponse> {
  const r = await step(c, persona, method, path, want, what, opts);
  const good = want === "2xx" ? r.ok : want.includes(r.status);
  if (!good)
    throw new Error(`${what}: ${method} ${path} -> ${r.status} ${r.code ?? ""} ${r.message ?? ""}`);
  return r;
}

/** A finding for a rule the response body broke (a leak, a wrong value) — status was fine. */
function flag(r: ApiResponse, persona: string, sev: Severity, summary: string, ok: boolean): void {
  if (!ok)
    record({
      severity: sev,
      check: "scenario",
      service: SERVICE,
      endpoint: `${r.method} ${pattern(r.path)}`,
      method: r.method,
      path: pattern(r.path),
      persona,
      summary,
      request: {},
      res: r,
    });
  expect.soft(ok, `${summary} (${r.method} ${r.path})`).toBe(true);
}

/** Run `call` as every persona; allowed ones must get 2xx, the rest `deny`. */
async function matrix(
  as: (p: PersonaKey) => Promise<ApiClient>,
  allowed: readonly PersonaKey[],
  what: string,
  call: (c: ApiClient, p: PersonaKey) => Promise<ApiResponse>,
  onOk?: (r: ApiResponse, p: PersonaKey) => void | Promise<void>,
  deny: readonly number[] = [403, 404],
): Promise<void> {
  for (const p of PERSONA_KEYS) {
    const r = await call(await as(p), p);
    const isAllowed = allowed.includes(p);
    verdict(r, p, isAllowed ? "2xx" : deny, `${what} as ${p}`);
    if (isAllowed && r.ok) await onOk?.(r, p);
  }
}

const alpha = (n = 8): string =>
  Array.from(randomBytes(n), (b) => String.fromCharCode(97 + (b % 26))).join("");
const hex = (n = 4): string => randomBytes(n).toString("hex");
const YEAR = new Date().getUTCFullYear();
const ymd = (d: Date): string => d.toISOString().slice(0, 10);
const daysFromNow = (n: number): string => ymd(new Date(Date.now() + n * 86_400_000));

interface Made {
  id: string;
  firstName: string;
  lastName: string;
  guardianEmail: string;
  guardianUserId: string;
  body: Record<string, unknown>;
  res: ApiResponse;
}

/** A valid POST /people/athletes body; names are letters only (the domain's NAME rule). */
function athleteBody(over: Record<string, unknown> = {}, last = `Sentinel${alpha()}`) {
  const firstName = `Zed${alpha()}`;
  const email = `e2e-${hex()}@e2e.invalid`;
  const body = {
    athlete: { firstName, lastName: last, dateOfBirth: `${YEAR - 10}-06-15`, gender: "male" },
    guardians: [
      {
        firstName: `Gia${alpha(5)}`,
        lastName: last,
        email,
        phone: `+97150${Math.floor(1_000_000 + Math.random() * 8_999_999)}`,
        relationship: "mother",
        isPrimary: true,
      },
    ],
    documents: [],
    enrollment: null,
    membership: null,
    ...over,
  };
  return { body, firstName, last, email };
}

async function archiveLater(cleanup: Cleanup, c: ApiClient, id: string): Promise<void> {
  cleanup.add(`archive ${id}`, () =>
    c.post("/people/archive/athletes", { ids: [id], reason: "e2e cleanup" }),
  );
}

/** Create an athlete (as `c`) and register its archive. */
async function makeAthlete(
  c: ApiClient,
  cleanup: Cleanup,
  over: Record<string, unknown> = {},
  last?: string,
  persona = "owner",
): Promise<Made> {
  const { body, firstName, last: lastName, email } = athleteBody(over, last);
  const res = await must(c, persona, "POST", "/people/athletes", "2xx", "create athlete", { body });
  const j = rec(res.json);
  const id = str(rec(j.athlete).id);
  expect(id, "athlete id").toMatch(/^ath_/);
  await archiveLater(cleanup, c, id);
  return {
    id,
    firstName,
    lastName,
    guardianEmail: email,
    guardianUserId: str(arr(j.guardians)[0]?.userId),
    body,
    res,
  };
}

const STAFF_EDIT: readonly PersonaKey[] = ["owner", "admin", "frontDesk"]; // athletes.edit / guardians.manage / documents.manage
const NO_EDIT = PERSONA_KEYS.filter((p) => !STAFF_EDIT.includes(p));
const FAMILIES: readonly PersonaKey[] = [...STAFF_EDIT, "branchManager"]; // households.view

// --- athletes: lifecycle ------------------------------------------------------------------------

test.describe("athletes", () => {
  test("lifecycle: create -> read -> list/filter/cursor -> patch -> status transitions -> archive", async ({
    as,
    cleanup,
  }) => {
    const owner = await as("owner");
    const sharedLast = `Sentinel${alpha()}`;
    const doc = { type: "national_id", number: "AB1234567", expiresOn: daysFromNow(400) };
    const a = await makeAthlete(
      owner,
      cleanup,
      {
        documents: [doc],
        athlete: {
          firstName: `Zed${alpha()}`,
          lastName: sharedLast,
          dateOfBirth: `${YEAR - 9}-03-02`,
          gender: "female",
          medicalNotes: "Peanut allergy sentinel",
        },
      },
      sharedLast,
    );
    const created = rec(a.res.json);
    expect(rec(created.athlete).status, "new athlete is active").toBe("active");
    expect(arr(created.guardians), "one guardian linked").toHaveLength(1);
    expect(arr(created.documents), "one document").toHaveLength(1);
    expect(created.enrollment, "no team requested").toBeNull();
    // Document numbers are stored in full but only ever returned masked.
    flag(
      a.res,
      "owner",
      "isolation",
      "full document number leaked in create response",
      !a.res.text.includes("AB1234567"),
    );
    expect(str(arr(created.documents)[0]?.numberMasked)).toMatch(/4567$/);

    // read
    const detail = await must(
      owner,
      "owner",
      "GET",
      `/people/athletes/${a.id}`,
      "2xx",
      "get athlete",
    );
    const d = rec(detail.json);
    expect(rec(d.athlete).lastName).toBe(sharedLast);
    // ACA-2208: the free-text notes are special category. Staff with athletes.view (the owner's "*"
    // included) get null; only medical staff (restricted medical.profile.read) read them.
    expect(rec(d.athlete).medicalNotes, "owner gets no medical notes on the detail").toBeNull();
    const medicalDetail = await must(
      await as("medical"),
      "medical",
      "GET",
      `/people/athletes/${a.id}`,
      "2xx",
      "get athlete as medical staff",
    );
    expect(
      rec(rec(medicalDetail.json).athlete).medicalNotes,
      "medical staff read the notes on the detail",
    ).toBe("Peanut allergy sentinel");
    expect(arr(d.guardians)).toHaveLength(1);
    const actions = arr(d.statusActions).map((x) => x.action);
    expect(actions).toEqual(expect.arrayContaining(["suspend", "archive"]));
    flag(
      detail,
      "owner",
      "isolation",
      "full document number leaked in detail",
      !detail.text.includes("AB1234567"),
    );
    const profile = await step(
      owner,
      "owner",
      "GET",
      `/people/athletes/${a.id}/profile`,
      "2xx",
      "profile",
    );
    expect(rec(rec(profile.json).athlete).id).toBe(a.id);
    expect(
      arr(
        rec(
          (
            await step(
              owner,
              "owner",
              "GET",
              `/people/athletes/${a.id}/timeline`,
              "2xx",
              "timeline",
            )
          ).json,
        ).entries,
      ).length,
    ).toBeGreaterThanOrEqual(0);

    // list + filters; medical notes never in list rows
    const list = await must(owner, "owner", "GET", "/people/athletes", "2xx", "list by name", {
      query: { q: sharedLast },
    });
    const rows = arr(rec(list.json).items);
    expect(rows.map((x) => str(rec(x.athlete).id))).toContain(a.id);
    flag(
      list,
      "owner",
      "isolation",
      "medical notes in athlete list rows",
      !list.text.includes("Peanut allergy sentinel"),
    );
    expect(Number(rec(list.json).total)).toBeGreaterThanOrEqual(1);

    // cursor paging across two athletes sharing a last name
    const b = await makeAthlete(owner, cleanup, {}, sharedLast);
    const p1 = await must(owner, "owner", "GET", "/people/athletes", "2xx", "page 1", {
      query: { q: sharedLast, limit: 1 },
    });
    const page1 = arr(rec(p1.json).items);
    expect(page1).toHaveLength(1);
    const cursor = rec(p1.json).nextCursor;
    expect(typeof cursor, "a second page exists").toBe("string");
    const p2 = await must(owner, "owner", "GET", "/people/athletes", "2xx", "page 2", {
      query: { q: sharedLast, limit: 1, cursor: String(cursor) },
    });
    const page2 = arr(rec(p2.json).items);
    expect(page2).toHaveLength(1);
    const got = [str(rec(page1[0]?.athlete).id), str(rec(page2[0]?.athlete).id)].sort();
    expect(got, "two distinct athletes over two pages").toEqual([a.id, b.id].sort());
    expect(rec(p2.json).nextCursor, "last page has no cursor").toBeNull();
    for (const bad of [0, 101, -1]) {
      verdict(
        await owner.get("/people/athletes", { query: { limit: bad } }),
        "owner",
        [400],
        `limit=${bad}`,
      );
    }
    verdict(
      await owner.get("/people/athletes", { query: { cursor: "not-a-cursor" } }),
      "owner",
      [400],
      "garbage cursor",
    );

    // patch
    const newFirst = `Zed${alpha()}`;
    const patched = await must(
      owner,
      "owner",
      "PATCH",
      `/people/athletes/${a.id}`,
      "2xx",
      "patch",
      { body: { patch: { firstName: newFirst, gender: "male" } } },
    );
    expect(rec(patched.json).firstName).toBe(newFirst);
    expect(
      rec(rec((await owner.get(`/people/athletes/${a.id}`)).json).athlete).firstName,
      "change is visible",
    ).toBe(newFirst);
    verdict(
      await owner.patch(`/people/athletes/${a.id}`, { patch: {} }),
      "owner",
      [200, 400],
      "empty patch is a no-op or a 400",
    );

    // status machine: active -> suspended -> active -> archived -> active
    const status = (action: string, reason?: string, key?: string) =>
      owner.put(
        `/people/athletes/${a.id}/status`,
        { action, reason },
        key ? { idempotencyKey: key } : undefined,
      );
    verdict(await status("suspend"), "owner", [400, 412], "suspend needs a reason");
    verdict(await status("explode", "x"), "owner", [400], "unknown action");
    expect(
      rec(
        (
          await must(owner, "owner", "PUT", `/people/athletes/${a.id}/status`, "2xx", "suspend", {
            body: { action: "suspend", reason: "e2e check" },
          })
        ).json,
      ).status,
    ).toBe("suspended");
    verdict(
      await status("suspend", "again"),
      "owner",
      [412],
      "suspend an already suspended athlete",
    );
    const afterSuspend = rec((await owner.get(`/people/athletes/${a.id}`)).json);
    expect(rec(afterSuspend.lastStatusChange).action).toBe("suspend");
    const susp = await step(owner, "owner", "GET", "/people/athletes", "2xx", "filter suspended", {
      query: { q: sharedLast, status: "suspended" },
    });
    expect(arr(rec(susp.json).items).map((x) => str(rec(x.athlete).id))).toEqual(
      expect.arrayContaining([a.id]),
    );
    expect(
      rec(
        (
          await must(
            owner,
            "owner",
            "PUT",
            `/people/athletes/${a.id}/status`,
            "2xx",
            "reactivate",
            { body: { action: "reactivate" } },
          )
        ).json,
      ).status,
    ).toBe("active");
    expect(
      rec(
        (
          await must(owner, "owner", "PUT", `/people/athletes/${a.id}/status`, "2xx", "archive", {
            body: { action: "archive", reason: "e2e check" },
          })
        ).json,
      ).status,
    ).toBe("archived");
    const hidden = await owner.get("/people/athletes", { query: { q: sharedLast } });
    expect(
      arr(rec(hidden.json).items).map((x) => str(rec(x.athlete).id)),
      "archived athletes leave the default list",
    ).not.toContain(a.id);
    const arch = await owner.get("/people/athletes", {
      query: { q: sharedLast, status: "archived" },
    });
    expect(arr(rec(arch.json).items).map((x) => str(rec(x.athlete).id))).toContain(a.id);
    verdict(
      await status("suspend", "no"),
      "owner",
      [412],
      "an archived athlete can't be suspended",
    );
    verdict(await status("reactivate"), "owner", [200], "archived athletes can rejoin");
    // timeline records the lifecycle
    const tl = arr(rec((await owner.get(`/people/athletes/${a.id}/timeline`)).json).entries);
    expect(tl.length, "timeline has the status changes").toBeGreaterThanOrEqual(3);

    // archive endpoint (the console's "delete") and its validation
    verdict(
      await owner.post("/people/archive/athletes", { ids: [b.id] }),
      "owner",
      [400],
      "archive needs a reason",
    );
    verdict(
      await owner.post("/people/archive/athletes", { ids: [], reason: "x" }),
      "owner",
      [400],
      "archive needs ids",
    );
    const ghost = "ath_00000000000000000000000000";
    const arc = await must(owner, "owner", "POST", "/people/archive/athletes", "2xx", "archive", {
      body: { ids: [b.id, ghost], reason: "e2e check" },
    });
    expect(rec(arc.json).archived).toEqual([b.id]);
    expect(
      arr(rec(arc.json).failed).map((x) => x.id),
      "unknown id fails on its own",
    ).toContain(ghost);
    verdict(
      await owner.post("/people/archive/athletes", { ids: ["bad id"], reason: "x" }),
      "owner",
      [200, 400],
      "malformed id in archive list",
    );
  });

  test("bulk status and CSV import", async ({ as, cleanup }) => {
    const owner = await as("owner");
    const a = await makeAthlete(owner, cleanup);
    const b = await makeAthlete(owner, cleanup);
    const bulk = await must(
      owner,
      "owner",
      "POST",
      "/people/athletes/bulk",
      "2xx",
      "bulk suspend",
      {
        body: {
          athleteIds: [a.id, b.id, "ath_00000000000000000000000000"],
          action: { kind: "status", action: "suspend", reason: "e2e bulk" },
        },
      },
    );
    expect(rec(bulk.json).updated).toEqual(expect.arrayContaining([a.id, b.id]));
    expect(
      arr(rec(bulk.json).failed).length,
      "the unknown id fails on its own",
    ).toBeGreaterThanOrEqual(1);
    expect(rec(rec((await owner.get(`/people/athletes/${a.id}`)).json).athlete).status).toBe(
      "suspended",
    );
    verdict(
      await owner.post("/people/athletes/bulk", {
        athleteIds: [],
        action: { kind: "status", action: "suspend", reason: "x" },
      }),
      "owner",
      [400],
      "bulk needs athletes",
    );
    verdict(
      await owner.post("/people/athletes/bulk", { athleteIds: [a.id], action: { kind: "nuke" } }),
      "owner",
      [400],
      "bulk unknown kind",
    );
    verdict(
      await owner.post("/people/athletes/bulk", { athleteIds: [a.id], action: { kind: "enroll" } }),
      "owner",
      [400],
      "bulk enroll needs a team",
    );
    verdict(
      await owner.post("/people/athletes/bulk", {
        athleteIds: [a.id],
        action: { kind: "status", action: "dance" },
      }),
      "owner",
      [400],
      "bulk bad status action",
    );

    // CSV import: dry run creates nothing, bad rows are reported, a bad header is a file error
    const last = `Sentinel${alpha()}`;
    const csv = `first_name,last_name,date_of_birth,gender,guardian_first_name,guardian_email,relationship\nZed${alpha()},${last},${YEAR - 8}-01-20,male,Gia${alpha(4)},e2e-${hex()}@e2e.invalid,mother\nZed${alpha()},${last},not-a-date,male,,,\n`;
    const dry = await must(
      owner,
      "owner",
      "POST",
      "/people/athletes/import",
      "2xx",
      "import dry run",
      { body: { csv, dryRun: true } },
    );
    const report = rec(rec(dry.json).report);
    const imported = arr(report.rows);
    expect(imported).toHaveLength(2);
    expect(arr(imported[0]?.errors), "row 1 is valid").toHaveLength(0);
    expect(arr(imported[1]?.errors).length, "row 2 has a bad date").toBeGreaterThan(0);
    expect(arr(rec(dry.json).created), "dry run creates nothing").toHaveLength(0);
    expect(
      Number(rec((await owner.get("/people/athletes", { query: { q: last } })).json).total),
      "nothing persisted by the dry run",
    ).toBe(0);
    const noHeader = await owner.post("/people/athletes/import", {
      csv: "foo,bar\n1,2\n",
      dryRun: true,
    });
    verdict(noHeader, "owner", [200, 400, 412], "import with the wrong header");
    if (noHeader.ok)
      expect(
        arr(rec(rec(noHeader.json).report).fileErrors).length,
        "missing columns are reported",
      ).toBeGreaterThan(0);
    verdict(
      await owner.post("/people/athletes/import", { csv: "foo,bar\n1,2\n", dryRun: false }),
      "owner",
      [400, 412],
      "real import of a broken file",
    );
    verdict(
      await owner.post("/people/athletes/import", { csv: "", dryRun: true }),
      "owner",
      [200, 400, 412],
      "empty file",
    );
    const real = await must(owner, "owner", "POST", "/people/athletes/import", "2xx", "import", {
      body: { csv: csv.split("\n").slice(0, 2).join("\n"), dryRun: false },
    });
    const made = rec(real.json).created;
    expect(Array.isArray(made) && made.length).toBe(1);
    for (const id of made as string[]) await archiveLater(cleanup, owner, id);
    expect(
      Number(rec((await owner.get("/people/athletes", { query: { q: last } })).json).total),
      "imported athlete is listed",
    ).toBe(1);
    // import is gated by athletes.import
    for (const p of [
      "finance",
      "coach",
      "medical",
      "guardian",
      "athlete",
      "branchManager",
    ] as const)
      verdict(
        await (await as(p)).post("/people/athletes/import", { csv, dryRun: true }),
        p,
        [403, 404],
        `import as ${p}`,
      );
  });

  test("validation edges on create answer 400 invalid_argument, never 5xx", async ({ as }) => {
    const owner = await as("owner");
    const base = () => athleteBody().body as Record<string, any>;
    const cases: [string, (b: Record<string, any>) => void][] = [
      ["empty first name", (b) => (b.athlete.firstName = "")],
      ["digits in the name", (b) => (b.athlete.lastName = "R2D2")],
      ["name over 40 chars", (b) => (b.athlete.firstName = "A".repeat(41))],
      ["future date of birth", (b) => (b.athlete.dateOfBirth = daysFromNow(30))],
      ["date of birth today", (b) => (b.athlete.dateOfBirth = daysFromNow(0))],
      ["date of birth 120 years ago", (b) => (b.athlete.dateOfBirth = `${YEAR - 120}-01-01`)],
      ["not a date", (b) => (b.athlete.dateOfBirth = "yesterday")],
      ["impossible date", (b) => (b.athlete.dateOfBirth = "2015-13-45")],
      ["unknown gender", (b) => (b.athlete.gender = "robot")],
      ["medical notes over 500 chars", (b) => (b.athlete.medicalNotes = "x".repeat(501))],
      ["a minor with no guardian", (b) => (b.guardians = [])],
      [
        "two primary guardians",
        (b) =>
          (b.guardians = [
            { ...b.guardians[0], isPrimary: true },
            { ...b.guardians[0], email: `e2e-${hex()}@e2e.invalid`, isPrimary: true },
          ]),
      ],
      [
        "the same guardian email twice",
        (b) => (b.guardians = [b.guardians[0], { ...b.guardians[0], isPrimary: false }]),
      ],
      ["bad guardian email", (b) => (b.guardians[0].email = "not-an-email")],
      ["bad guardian phone", (b) => (b.guardians[0].phone = "call me")],
      ["unknown relationship", (b) => (b.guardians[0].relationship = "overlord")],
      ["custody note over 300 chars", (b) => (b.guardians[0].custodyNote = "n".repeat(301))],
      [
        "no communication channels",
        (b) => (b.guardians[0].communication = { channels: [], language: "en" }),
      ],
      [
        "unknown language",
        (b) => (b.guardians[0].communication = { channels: ["email"], language: "fr" }),
      ],
      ["passport with no expiry", (b) => (b.documents = [{ type: "passport" }])],
      ["document of type 'other' with no label", (b) => (b.documents = [{ type: "other" }])],
      ["unknown document type", (b) => (b.documents = [{ type: "hologram" }])],
      [
        "document number with symbols",
        (b) => (b.documents = [{ type: "birth_certificate", number: "!!" }]),
      ],
      [
        "document issued in the future",
        (b) => (b.documents = [{ type: "birth_certificate", issuedOn: daysFromNow(5) }]),
      ],
      [
        "document expiring before it was issued",
        (b) =>
          (b.documents = [
            { type: "national_id", issuedOn: "2024-05-01", expiresOn: "2024-01-01" },
          ]),
      ],
      [
        "jersey number 100",
        (b) => (b.enrollment = { teamId: "tea_00000000000000000000000000", jerseyNumber: 100 }),
      ],
      [
        "unknown squad role",
        (b) => (b.enrollment = { teamId: "tea_00000000000000000000000000", squadRole: "king" }),
      ],
      [
        "membership without enrollment",
        (b) => (b.membership = { planId: "pln_00000000000000000000000000", payer: 0 }),
      ],
      [
        "payer index out of range",
        (b) => {
          b.enrollment = { teamId: "tea_00000000000000000000000000" };
          b.membership = { planId: "pln_00000000000000000000000000", payer: 5 };
        },
      ],
    ];
    for (const [name, mutate] of cases) {
      const body = base();
      mutate(body);
      const r = await owner.post("/people/athletes", body);
      verdict(r, "owner", [400], `create with ${name}`, "wrong-status", { body });
      if (r.status === 400)
        expect.soft(r.code, `${name}: stable error code`).toBe("invalid_argument");
    }
    // wrong types / missing envelope
    for (const [name, body] of [
      ["empty body", {}],
      [
        "athlete is a string",
        { athlete: "me", guardians: [], documents: [], enrollment: null, membership: null },
      ],
      ["guardians is an object", { ...base(), guardians: {} }],
      [
        "team that does not exist",
        { ...base(), enrollment: { teamId: "tea_00000000000000000000000000" } },
      ],
      [
        "team id of the wrong prefix",
        { ...base(), enrollment: { teamId: "ath_00000000000000000000000000" } },
      ],
    ] as const) {
      const r = await owner.post("/people/athletes", body);
      verdict(r, "owner", [400, 404], `create with ${name}`, "wrong-status", { body });
    }
    verdict(
      await owner.call("POST", "/people/athletes", { rawBody: "{ not json" }),
      "owner",
      [400],
      "malformed JSON",
    );
    verdict(
      await owner.get("/people/athletes/not-an-id"),
      "owner",
      [400, 404],
      "athlete id of the wrong shape",
    );
    verdict(
      await owner.get("/people/athletes/tea_00000000000000000000000000"),
      "owner",
      [400, 404],
      "athlete id with a team prefix",
    );
    verdict(
      await owner.get("/people/athletes/ath_00000000000000000000000000"),
      "owner",
      [404],
      "unknown athlete",
    );
  });

  test("idempotency: the same key twice answers the same and creates one athlete", async ({
    as,
    cleanup,
  }) => {
    const owner = await as("owner");
    const { body } = athleteBody();
    const key = `e2e-${hex(8)}`;
    const first = await must(owner, "owner", "POST", "/people/athletes", "2xx", "create #1", {
      body,
      idempotencyKey: key,
    });
    const id = str(rec(rec(first.json).athlete).id);
    await archiveLater(cleanup, owner, id);
    const second = await must(
      owner,
      "owner",
      "POST",
      "/people/athletes",
      "2xx",
      "create #2 (replay)",
      { body, idempotencyKey: key },
    );
    expect(str(rec(rec(second.json).athlete).id), "replay returns the first result").toBe(id);
    const last = str(rec(body.athlete).lastName);
    expect(
      Number(rec((await owner.get("/people/athletes", { query: { q: last } })).json).total),
      "no duplicate row",
    ).toBe(1);
    // a different key is a different write: the duplicate guardian/athlete is a new record
    const status = { action: "suspend", reason: "e2e idem" };
    const skey = `e2e-${hex(8)}`;
    const s1 = await must(
      owner,
      "owner",
      "PUT",
      `/people/athletes/${id}/status`,
      "2xx",
      "suspend #1",
      { body: status, idempotencyKey: skey },
    );
    const s2 = await step(
      owner,
      "owner",
      "PUT",
      `/people/athletes/${id}/status`,
      "2xx",
      "suspend replay is not a 412",
      { body: status, idempotencyKey: skey },
    );
    expect(s2.json).toEqual(s1.json);
    // the header is mandatory on writes and shape-checked
    verdict(
      await owner.post("/people/athletes", body, { idempotencyKey: false }),
      "owner",
      [400],
      "write without Idempotency-Key",
    );
    verdict(
      await owner.post("/people/athletes", body, { idempotencyKey: "short" }),
      "owner",
      [400],
      "Idempotency-Key too short",
    );
    verdict(
      await owner.post("/people/athletes", body, { idempotencyKey: "has spaces and ! chars" }),
      "owner",
      [400],
      "Idempotency-Key with bad characters",
    );
    // archive replay
    const akey = `e2e-${hex(8)}`;
    const a1 = await step(owner, "owner", "POST", "/people/archive/athletes", "2xx", "archive #1", {
      body: { ids: [id], reason: "e2e" },
      idempotencyKey: akey,
    });
    const a2 = await step(
      owner,
      "owner",
      "POST",
      "/people/archive/athletes",
      "2xx",
      "archive replay",
      { body: { ids: [id], reason: "e2e" }, idempotencyKey: akey },
    );
    expect(a2.json).toEqual(a1.json);
  });

  test("role matrix: who may create, read, edit and change status", async ({ as, cleanup }) => {
    const owner = await as("owner");
    const target = await makeAthlete(owner, cleanup);

    // create: athletes.create (owner, admin, front desk)
    await matrix(
      as,
      STAFF_EDIT,
      "create athlete",
      (c) => c.post("/people/athletes", athleteBody().body),
      async (r, p) => {
        const id = str(rec(rec(r.json).athlete).id);
        await archiveLater(cleanup, await as(p), id);
      },
    );

    // read: staff with athletes.view see it; a coach (own teams only), guardians and athletes get a miss
    for (const p of ["owner", "admin", "frontDesk", "finance", "medical"] as const)
      verdict(
        await (await as(p)).get(`/people/athletes/${target.id}`),
        p,
        "2xx",
        `read athlete as ${p}`,
      );
    for (const p of ["coach", "guardian", "athlete"] as const)
      verdict(
        await (await as(p)).get(`/people/athletes/${target.id}`),
        p,
        [403, 404],
        `read an unrelated athlete as ${p}`,
      );
    const bm = await (await as("branchManager")).get(`/people/athletes/${target.id}`);
    verdict(bm, "branchManager", [200, 403, 404], "branch manager read (scope dependent)");
    for (const p of PERSONA_KEYS)
      verdict(
        await (await as(p)).get("/people/athletes"),
        p,
        p === "athlete" || p === "guardian" ? [200, 403, 404] : "2xx",
        `list athletes as ${p}`,
      );
    // a guardian/athlete list never carries the unrelated athlete
    for (const p of ["guardian", "athlete", "coach"] as const) {
      const r = await (await as(p)).get("/people/athletes", { query: { q: target.lastName } });
      if (r.ok)
        flag(
          r,
          p,
          "isolation",
          `${p} sees an unrelated athlete in the list`,
          !r.text.includes(target.id),
        );
    }

    // edit: athletes.edit
    await matrix(as, STAFF_EDIT, "patch athlete", (c) =>
      c.patch(`/people/athletes/${target.id}`, { patch: { lastName: target.lastName } }),
    );
    // status: athletes.status (owner, admin; branch managers inside their branches)
    for (const p of PERSONA_KEYS) {
      const c = await as(p);
      const r = await c.put(`/people/athletes/${target.id}/status`, {
        action: "suspend",
        reason: `e2e ${p}`,
      });
      if (p === "owner" || p === "admin") {
        verdict(r, p, "2xx", `suspend as ${p}`);
        await owner.put(`/people/athletes/${target.id}/status`, { action: "reactivate" });
      } else if (p === "branchManager")
        verdict(r, p, [200, 403, 404], "branch manager status (scope dependent)");
      else verdict(r, p, [403, 404], `suspend as ${p}`);
      if (p === "branchManager" && r.ok)
        await owner.put(`/people/athletes/${target.id}/status`, { action: "reactivate" });
    }
    const after = rec(rec((await owner.get(`/people/athletes/${target.id}`)).json).athlete);
    expect(after.status, "denied personas changed nothing").toBe("active");
    // bulk + archive follow athletes.status
    for (const p of ["frontDesk", "finance", "coach", "medical", "guardian", "athlete"] as const) {
      verdict(
        await (
          await as(p)
        ).post("/people/athletes/bulk", {
          athleteIds: [target.id],
          action: { kind: "status", action: "suspend", reason: "x" },
        }),
        p,
        [403, 404],
        `bulk as ${p}`,
        "wrong-status",
      );
      const r = await (
        await as(p)
      ).post("/people/archive/athletes", { ids: [target.id], reason: "x" });
      verdict(r, p, [200, 403, 404], `archive as ${p} answers per-id`);
      if (r.ok) expect.soft(rec(r.json).archived, `${p} must not archive`).toEqual([]);
    }
    expect(rec(rec((await owner.get(`/people/athletes/${target.id}`)).json).athlete).status).toBe(
      "active",
    );
  });

  test("tenant isolation: tenant B cannot list, read, update, change or archive tenant A's athlete", async ({
    as,
    tenantB,
    cleanup,
  }) => {
    const owner = await as("owner");
    const a = await makeAthlete(owner, cleanup, {
      documents: [{ type: "birth_certificate", number: "BC-1234" }],
    });
    const docId = str(arr(rec(a.res.json).documents)[0]?.id);

    const list = await tenantB.get("/people/athletes", { query: { q: a.lastName } });
    verdict(list, "tenantB", "2xx", "B lists athletes");
    expect(Number(rec(list.json).total), "B sees none of A's athletes").toBe(0);
    flag(
      list,
      "tenantB",
      "isolation",
      "A's athlete id appears in B's list",
      !list.text.includes(a.id),
    );
    for (const path of [
      `/people/athletes/${a.id}`,
      `/people/athletes/${a.id}/profile`,
      `/people/athletes/${a.id}/timeline`,
    ]) {
      const r = await tenantB.get(path);
      verdict(r, "tenantB", [404], `B reads ${path}`, "isolation");
    }
    const writes: [Method, string, unknown][] = [
      ["PATCH", `/people/athletes/${a.id}`, { patch: { firstName: "Hacked" } }],
      ["PUT", `/people/athletes/${a.id}/status`, { action: "suspend", reason: "x" }],
      [
        "PUT",
        `/people/athletes/${a.id}/guardians`,
        { guardian: { userId: a.guardianUserId }, relationship: "father" },
      ],
      ["DELETE", `/people/athletes/${a.id}/guardians/${a.guardianUserId}`, undefined],
      [
        "PUT",
        `/people/athletes/${a.id}/consents`,
        { consents: { photo: true }, guardianUserId: a.guardianUserId },
      ],
      [
        "PUT",
        `/people/athletes/${a.id}/preferences`,
        {
          communication: { channels: ["email"], language: "en" },
          guardianUserId: a.guardianUserId,
        },
      ],
      ["POST", `/people/athletes/${a.id}/documents`, { type: "birth_certificate" }],
      ["PATCH", `/people/documents/${docId}`, { label: "Hacked" }],
      ["PUT", `/people/documents/${docId}/verify`, undefined],
      ["PUT", `/people/documents/${docId}/reject`, { reason: "nope" }],
    ];
    for (const [m, path, body] of writes) {
      const r = await tenantB.call(m, path, { body });
      verdict(r, "tenantB", [404], `B ${m} ${pattern(path)}`, "isolation", { body });
    }
    const arc = await tenantB.post("/people/archive/athletes", { ids: [a.id], reason: "x" });
    verdict(arc, "tenantB", "2xx", "B archive answers per id");
    expect(rec(arc.json).archived, "B archived nothing of A's").toEqual([]);
    const bulk = await tenantB.post("/people/athletes/bulk", {
      athleteIds: [a.id],
      action: { kind: "status", action: "suspend", reason: "x" },
    });
    verdict(bulk, "tenantB", "2xx", "B bulk answers per id");
    expect(rec(bulk.json).updated, "B bulk-updated nothing of A's").toEqual([]);
    const enr = await tenantB.post("/people/enrollments", {
      athleteId: a.id,
      teamId: "tea_00000000000000000000000000",
    });
    verdict(enr, "tenantB", [404], "B enrolls A's athlete", "isolation");

    // A's record is untouched
    const now = rec((await owner.get(`/people/athletes/${a.id}`)).json);
    expect(rec(now.athlete).firstName).toBe(a.firstName);
    expect(rec(now.athlete).status).toBe("active");
    expect(arr(now.guardians), "guardian link intact").toHaveLength(1);

    // a tenant or scope id in the body or headers is ignored: B's athlete lands in B, not A
    const { body, last } = athleteBody();
    const sneaky = {
      ...body,
      tenantId: "ten_00000000000000000000000000",
      scopeId: "scp_x",
      scopePath: "elite",
    };
    const meA = str(rec((await owner.get("/identity/me")).json).activeTenantId);
    const r = await tenantB.post("/people/athletes", sneaky, {
      headers: { "X-Tenant-Id": meA, "X-Scope-Path": "elite" },
    });
    verdict(
      r,
      "tenantB",
      [200, 201, 400, 403],
      "B creates an athlete with a forged tenant in the body",
      "isolation",
    );
    if (r.ok) {
      const id = str(rec(rec(r.json).athlete).id);
      await archiveLater(cleanup, tenantB, id);
      const mine = await owner.get("/people/athletes", { query: { q: last } });
      expect(Number(rec(mine.json).total), "forged tenant did not put the athlete in A").toBe(0);
      verdict(
        await owner.get(`/people/athletes/${id}`),
        "owner",
        [404],
        "A cannot read B's athlete",
        "isolation",
      );
      expect(
        Number(rec((await tenantB.get("/people/athletes", { query: { q: last } })).json).total),
        "it is B's",
      ).toBe(1);
    }
  });
});

// --- guardians, families, consents --------------------------------------------------------------

test.describe("guardians, families and consents", () => {
  test("link, edit, set primary and remove guardians; the last guardian of a minor stays", async ({
    as,
    cleanup,
  }) => {
    const owner = await as("owner");
    const a = await makeAthlete(owner, cleanup);
    const email2 = `e2e-${hex()}@e2e.invalid`;
    const link = await must(
      owner,
      "owner",
      "PUT",
      `/people/athletes/${a.id}/guardians`,
      "2xx",
      "link a second guardian",
      {
        body: {
          guardian: {
            firstName: `Gus${alpha(5)}`,
            lastName: a.lastName,
            email: email2,
            phone: "+971501234567",
          },
          relationship: "father",
          isPrimary: false,
          canPickUp: true,
          custodyNote: "e2e custody sentinel",
        },
      },
    );
    const g2 = str(rec(link.json).userId);
    expect(g2).toMatch(/^usr_/);
    expect(rec(link.json).relationship).toBe("father");
    expect(rec(link.json).isPrimary).toBe(false);
    let detail = rec((await owner.get(`/people/athletes/${a.id}`)).json);
    expect(arr(detail.guardians), "two guardians").toHaveLength(2);

    // the same email again edits the link, it does not add a third guardian
    await must(
      owner,
      "owner",
      "PUT",
      `/people/athletes/${a.id}/guardians`,
      "2xx",
      "edit the link",
      {
        body: {
          guardian: { firstName: "Gus", lastName: a.lastName, email: email2 },
          relationship: "carer",
          isPrimary: true,
        },
      },
    );
    detail = rec((await owner.get(`/people/athletes/${a.id}`)).json);
    const gs = arr(detail.guardians);
    expect(gs, "still two guardians").toHaveLength(2);
    expect(
      gs.filter((g) => g.isPrimary),
      "exactly one primary",
    ).toHaveLength(1);
    expect(gs.find((g) => g.userId === g2)?.relationship).toBe("carer");

    // validation
    const base = { guardian: { userId: g2 } };
    verdict(
      await owner.put(`/people/athletes/${a.id}/guardians`, { ...base, relationship: "overlord" }),
      "owner",
      [400],
      "unknown relationship",
    );
    verdict(
      await owner.put(`/people/athletes/${a.id}/guardians`, {
        ...base,
        relationship: "father",
        custodyNote: "n".repeat(301),
      }),
      "owner",
      [400],
      "custody note too long",
    );
    verdict(
      await owner.put(`/people/athletes/${a.id}/guardians`, {
        ...base,
        relationship: "father",
        communication: { channels: ["pigeon"], language: "en" },
      }),
      "owner",
      [400],
      "unknown channel",
    );
    verdict(
      await owner.put(`/people/athletes/${a.id}/guardians`, {
        guardian: { firstName: "No", lastName: "Email" },
        relationship: "father",
      }),
      "owner",
      [400],
      "new guardian without an email",
    );
    verdict(
      await owner.put(`/people/athletes/${a.id}/guardians`, {
        guardian: { userId: "usr_00000000000000000000000000" },
        relationship: "father",
      }),
      "owner",
      [400, 404],
      "link a user that does not exist",
    );
    verdict(
      await owner.delete(`/people/athletes/${a.id}/guardians/not-a-user`),
      "owner",
      [400, 404],
      "remove with a malformed user id",
    );

    // role matrix: guardians.manage
    await matrix(as, STAFF_EDIT, "link guardian", (c) =>
      c.put(`/people/athletes/${a.id}/guardians`, {
        guardian: { userId: g2 },
        relationship: "carer",
      }),
    );

    // removal: second guardian goes, the last guardian of a minor can't
    const gone = await must(
      owner,
      "owner",
      "DELETE",
      `/people/athletes/${a.id}/guardians/${g2}`,
      "2xx",
      "remove the second guardian",
    );
    expect(rec(gone.json).removed).toBe(true);
    verdict(
      await owner.delete(`/people/athletes/${a.id}/guardians/${g2}`),
      "owner",
      [412, 404],
      "remove a guardian twice",
    );
    const last = (arr(rec((await owner.get(`/people/athletes/${a.id}`)).json).guardians)[0] ?? {})
      .userId;
    verdict(
      await owner.delete(`/people/athletes/${a.id}/guardians/${str(last)}`),
      "owner",
      [412],
      "the last guardian of a minor stays",
    );
    for (const p of NO_EDIT)
      verdict(
        await (await as(p)).delete(`/people/athletes/${a.id}/guardians/${str(last)}`),
        p,
        [403, 404],
        `remove guardian as ${p}`,
      );
    expect(arr(rec((await owner.get(`/people/athletes/${a.id}`)).json).guardians)).toHaveLength(1);

    // an adult athlete may have no guardian: create one, then the same removal rule does not apply
    const adult = await makeAthlete(owner, cleanup, {
      athlete: {
        firstName: `Zed${alpha()}`,
        lastName: `Sentinel${alpha()}`,
        dateOfBirth: `${YEAR - 30}-02-02`,
        gender: "female",
      },
      guardians: [],
    });
    expect(arr(rec(adult.res.json).guardians), "adults need no guardian").toHaveLength(0);
  });

  test("consents and contact preferences: staff on behalf, validation, idempotency", async ({
    as,
    cleanup,
  }) => {
    const owner = await as("owner");
    const a = await makeAthlete(owner, cleanup);
    const put = (c: ApiClient, body: unknown, key?: string) =>
      c.put(`/people/athletes/${a.id}/consents`, body, key ? { idempotencyKey: key } : undefined);

    const on = await must(
      owner,
      "owner",
      "PUT",
      `/people/athletes/${a.id}/consents`,
      "2xx",
      "staff record a consent",
      { body: { consents: { photo: true, medical: false }, guardianUserId: a.guardianUserId } },
    );
    expect(rec(rec(on.json).consents).photo).toBe(true);
    expect(rec(rec(on.json).consents).medical).toBe(false);
    expect(
      Object.keys(rec(on.json).consentLog as object).length,
      "the change is logged",
    ).toBeGreaterThan(0);
    expect(
      rec(rec(arr(rec((await owner.get(`/people/athletes/${a.id}`)).json).guardians)[0]).consents)
        .photo,
      "visible on the detail",
    ).toBe(true);
    verdict(
      await put(owner, { consents: { photo: true } }),
      "owner",
      [400],
      "staff must name the guardian",
    );
    verdict(
      await put(owner, { consents: {}, guardianUserId: a.guardianUserId }),
      "owner",
      [400],
      "nothing to change",
    );
    verdict(
      await put(owner, { consents: { newsletter: true }, guardianUserId: a.guardianUserId }),
      "owner",
      [400],
      "unknown consent kind",
    );
    verdict(
      await put(owner, { consents: { photo: "yes" }, guardianUserId: a.guardianUserId }),
      "owner",
      [400],
      "consent value must be a boolean",
    );
    verdict(
      await put(owner, {
        consents: { photo: true },
        guardianUserId: "usr_00000000000000000000000000",
      }),
      "owner",
      [404],
      "a guardian who is not linked",
    );
    const key = `e2e-${hex(8)}`;
    const r1 = await put(
      owner,
      { consents: { transport: true }, guardianUserId: a.guardianUserId },
      key,
    );
    const r2 = await put(
      owner,
      { consents: { transport: true }, guardianUserId: a.guardianUserId },
      key,
    );
    expect(r2.json, "replay returns the same").toEqual(r1.json);

    await matrix(as, STAFF_EDIT, "set consent", (c) =>
      put(c, { consents: { photo: true }, guardianUserId: a.guardianUserId }),
    );

    const prefs = (c: ApiClient, body: unknown) =>
      c.put(`/people/athletes/${a.id}/preferences`, body);
    const ok = await must(
      owner,
      "owner",
      "PUT",
      `/people/athletes/${a.id}/preferences`,
      "2xx",
      "set preferences",
      {
        body: {
          communication: { channels: ["email", "sms"], language: "ar" },
          guardianUserId: a.guardianUserId,
        },
      },
    );
    expect(rec(rec(ok.json).communication).language).toBe("ar");
    expect(rec(rec(ok.json).communication).channels).toEqual(["email", "sms"]);
    for (const [name, communication] of [
      ["no channels", { channels: [], language: "en" }],
      ["duplicate channels", { channels: ["email", "email"], language: "en" }],
      ["unknown channel", { channels: ["pigeon"], language: "en" }],
      ["unsupported language", { channels: ["email"], language: "fr" }],
    ] as const)
      verdict(
        await prefs(owner, { communication, guardianUserId: a.guardianUserId }),
        "owner",
        [400],
        `preferences with ${name}`,
      );
    verdict(
      await prefs(owner, { communication: { channels: ["email"], language: "en" } }),
      "owner",
      [400],
      "staff must name the guardian",
    );
    await matrix(as, STAFF_EDIT, "set preferences", (c) =>
      prefs(c, {
        communication: { channels: ["email"], language: "en" },
        guardianUserId: a.guardianUserId,
      }),
    );
  });

  test("a guardian manages their own child's consents and preferences, and nobody else's", async ({
    as,
    cleanup,
  }) => {
    const sara = await as("guardian");
    const fam = await must(sara, "guardian", "GET", "/people/family", "2xx", "family view");
    const children = arr(rec(fam.json).children);
    test.skip(children.length === 0, "the seeded guardian has no children");
    const childId = str(rec(children[0]?.athlete).id);
    const me = arr(rec(fam.json).guardians).find((g) => g.isYou);
    const myId = str(rec(me?.user).id);

    // The family reads a child through the profile; `/people/athletes/:id` is the staff console page.
    const detail = await must(
      sara,
      "guardian",
      "GET",
      `/people/athletes/${childId}/profile`,
      "2xx",
      "guardian reads own child",
    );
    const mine = arr(rec(detail.json).guardians).find((g) => g.userId === myId);
    expect(mine, "the guardian is on the child's guardian list").toBeTruthy();
    const before = Boolean(rec(mine?.consents).photo);
    const flip = await must(
      sara,
      "guardian",
      "PUT",
      `/people/athletes/${childId}/consents`,
      "2xx",
      "guardian flips own photo consent",
      { body: { consents: { photo: !before } } },
    );
    expect(Boolean(rec(rec(flip.json).consents).photo)).toBe(!before);
    await sara.put(`/people/athletes/${childId}/consents`, { consents: { photo: before } });
    expect(
      Boolean(
        rec(
          rec(
            arr(rec((await sara.get(`/people/athletes/${childId}`)).json).guardians).find(
              (g) => g.userId === myId,
            ),
          ).consents,
        ).photo,
      ),
      "restored",
    ).toBe(before);

    const prefs = await step(
      sara,
      "guardian",
      "PUT",
      `/people/athletes/${childId}/preferences`,
      "2xx",
      "guardian sets own preferences",
      {
        body: {
          communication: rec(mine?.communication).channels
            ? (mine?.communication as object)
            : { channels: ["push"], language: "en" },
        },
      },
    );
    expect(prefs.ok).toBe(true);
    const other = arr(rec(detail.json).guardians).find((g) => g.userId !== myId);
    if (other) {
      verdict(
        await sara.put(`/people/athletes/${childId}/consents`, {
          consents: { photo: true },
          guardianUserId: str(other.userId),
        }),
        "guardian",
        [403],
        "guardian sets a co-guardian's consent",
      );
      verdict(
        await sara.put(`/people/athletes/${childId}/preferences`, {
          communication: { channels: ["email"], language: "en" },
          guardianUserId: str(other.userId),
        }),
        "guardian",
        [403],
        "guardian sets a co-guardian's preferences",
      );
    }
    // staff-only actions stay closed to the guardian
    verdict(
      await sara.put(`/people/athletes/${childId}/guardians`, {
        guardian: { userId: myId },
        relationship: "mother",
      }),
      "guardian",
      [403, 404],
      "guardian edits guardian links",
    );
    verdict(
      await sara.patch(`/people/athletes/${childId}`, { patch: { lastName: "Hacked" } }),
      "guardian",
      [403, 404],
      "guardian edits the athlete",
    );
    verdict(
      await sara.put(`/people/athletes/${childId}/status`, { action: "suspend", reason: "x" }),
      "guardian",
      [403, 404],
      "guardian changes status",
    );
    // an unrelated child is invisible
    const stranger = await makeAthlete(await as("owner"), cleanup);
    for (const path of ["", "/profile", "/timeline"])
      verdict(
        await sara.get(`/people/athletes/${stranger.id}${path}`),
        "guardian",
        [403, 404],
        `guardian reads unrelated child ${path}`,
        "isolation",
      );
    verdict(
      await sara.put(`/people/athletes/${stranger.id}/consents`, { consents: { photo: true } }),
      "guardian",
      [403, 404],
      "guardian sets consent on an unrelated child",
      "isolation",
    );
    // the athlete persona is no guardian
    verdict(
      await (
        await as("athlete")
      ).put(`/people/athletes/${stranger.id}/consents`, { consents: { photo: true } }),
      "athlete",
      [403, 404],
      "athlete sets consent on an unrelated athlete",
    );
  });

  test("families and households", async ({ as, cleanup }) => {
    const owner = await as("owner");
    const a = await makeAthlete(owner, cleanup);
    const hh = await must(
      owner,
      "owner",
      "GET",
      "/people/households",
      "2xx",
      "households by name",
      { query: { q: a.lastName } },
    );
    const items = arr(rec(hh.json).items);
    const mine = items.find((h) => arr(h.children).some((c) => c.athleteId === a.id));
    expect(mine, "the new athlete is in a household").toBeTruthy();
    expect(
      arr(mine?.guardians).some((g) => g.email === a.guardianEmail),
      "with their guardian",
    ).toBe(true);
    verdict(
      await owner.get("/people/households", { query: { limit: 0 } }),
      "owner",
      [400],
      "households limit=0",
    );
    verdict(
      await owner.get("/people/households", { query: { owing: "maybe" as never } }),
      "owner",
      [400],
      "households owing=maybe",
    );
    for (const p of PERSONA_KEYS) {
      const c = await as(p);
      const r = await c.get("/people/households");
      // Families need households.view: editors and branch managers (owner decisions 2026-10-18).
      if (FAMILIES.includes(p)) verdict(r, p, "2xx", `households as ${p}`);
      else verdict(r, p, [403], `households as ${p} (no households.view)`);
    }
    // the family view is the caller's own children only
    const fam = await step(
      await as("guardian"),
      "guardian",
      "GET",
      "/people/family",
      "2xx",
      "family view",
    );
    flag(
      fam,
      "guardian",
      "isolation",
      "family view includes an unrelated child",
      !fam.text.includes(a.id),
    );
  });
});

// --- documents ----------------------------------------------------------------------------------

test.describe("athlete documents", () => {
  test("lifecycle: add, expiry status, verify, edit clears verification, reject, masking", async ({
    as,
    cleanup,
  }) => {
    const owner = await as("owner");
    const a = await makeAthlete(owner, cleanup);
    const add = (body: unknown) => owner.post(`/people/athletes/${a.id}/documents`, body);

    const soon = await must(
      owner,
      "owner",
      "POST",
      `/people/athletes/${a.id}/documents`,
      "2xx",
      "add a passport",
      {
        body: {
          type: "passport",
          number: "P1234567",
          issuedOn: "2023-01-01",
          expiresOn: daysFromNow(10),
        },
      },
    );
    const doc = rec(soon.json);
    const id = str(doc.id);
    expect(doc.status, "expires within 30 days").toBe("expiring");
    expect(Number(doc.daysToExpiry)).toBeGreaterThanOrEqual(9);
    expect(Number(doc.daysToExpiry)).toBeLessThanOrEqual(11);
    expect(str(doc.numberMasked)).toMatch(/4567$/);
    flag(
      soon,
      "owner",
      "isolation",
      "full document number returned",
      !soon.text.includes("P1234567"),
    );
    expect(doc.verifiedAt ?? null, "new documents are unverified").toBeNull();

    const expired = await must(
      owner,
      "owner",
      "POST",
      `/people/athletes/${a.id}/documents`,
      "2xx",
      "add an expired id",
      { body: { type: "national_id", expiresOn: daysFromNow(-3) } },
    );
    expect(rec(expired.json).status).toBe("expired");
    const valid = await must(
      owner,
      "owner",
      "POST",
      `/people/athletes/${a.id}/documents`,
      "2xx",
      "add a birth certificate",
      { body: { type: "birth_certificate" } },
    );
    expect(rec(valid.json).status, "no expiry is valid").toBe("valid");

    const dres = await owner.get(`/people/athletes/${a.id}`);
    expect(arr(rec(dres.json).documents)).toHaveLength(3);
    flag(
      dres,
      "owner",
      "isolation",
      "full document number leaked in the detail",
      !dres.text.includes("P1234567"),
    );
    const alerts = rec((await owner.get(`/people/athletes/${a.id}/profile`)).json).documentAlerts;
    expect(rec(alerts).expiring).toBe(1);
    expect(rec(alerts).expired).toBe(1);
    // the list filter finds the athlete by document alert
    for (const documentAlert of ["expired", "expiring", "any"]) {
      const l = await owner.get("/people/athletes", { query: { q: a.lastName, documentAlert } });
      verdict(l, "owner", "2xx", `documentAlert=${documentAlert}`);
      expect(
        arr(rec(l.json).items).map((x) => str(rec(x.athlete).id)),
        `documentAlert=${documentAlert}`,
      ).toContain(a.id);
    }

    // verify, then editing clears the verification
    const v = await must(owner, "owner", "PUT", `/people/documents/${id}/verify`, "2xx", "verify");
    expect(rec(v.json).verifiedAt).toBeTruthy();
    expect(
      rec((await owner.put(`/people/documents/${id}/verify`)).json).verifiedAt,
      "verifying twice is a no-op",
    ).toBe(rec(v.json).verifiedAt);
    const edit = await must(owner, "owner", "PATCH", `/people/documents/${id}`, "2xx", "edit", {
      body: { expiresOn: daysFromNow(200), label: "Passport (renewed)" },
    });
    expect(rec(edit.json).label).toBe("Passport (renewed)");
    expect(rec(edit.json).verifiedAt ?? null, "an edit needs re-verification").toBeNull();
    expect(rec(edit.json).status).toBe("valid");

    // reject with a reason
    verdict(
      await owner.put(`/people/documents/${id}/reject`, {}),
      "owner",
      [400],
      "reject without a reason",
    );
    verdict(
      await owner.put(`/people/documents/${id}/reject`, { reason: "   " }),
      "owner",
      [400],
      "reject with a blank reason",
    );
    verdict(
      await owner.put(`/people/documents/${id}/reject`, { reason: "r".repeat(5000) }),
      "owner",
      [400],
      "reject with a huge reason",
    );
    const rej = await must(
      owner,
      "owner",
      "PUT",
      `/people/documents/${id}/reject`,
      "2xx",
      "reject",
      { body: { reason: "Photo is blurry" } },
    );
    expect(rec(rec(rej.json).rejection).reason).toBe("Photo is blurry");
    const re = await must(
      owner,
      "owner",
      "PUT",
      `/people/documents/${id}/verify`,
      "2xx",
      "verify after reject",
    );
    expect(rec(re.json).rejection ?? null, "verifying clears the rejection").toBeNull();

    // validation
    const bad: [string, Record<string, unknown>][] = [
      ["unknown type", { type: "hologram" }],
      ["passport without expiry", { type: "passport" }],
      ["'other' without a label", { type: "other" }],
      ["label over 60 chars", { type: "birth_certificate", label: "l".repeat(61) }],
      ["number with symbols", { type: "birth_certificate", number: "@@@" }],
      ["number too short", { type: "birth_certificate", number: "A1" }],
      ["issued in the future", { type: "birth_certificate", issuedOn: daysFromNow(5) }],
      [
        "expiry before issue",
        { type: "national_id", issuedOn: "2024-05-01", expiresOn: "2024-01-01" },
      ],
      ["bad date", { type: "birth_certificate", issuedOn: "2024-13-40" }],
      ["no type", {}],
    ];
    for (const [name, body] of bad)
      verdict(await add(body), "owner", [400], `add document with ${name}`, "wrong-status", {
        body,
      });
    verdict(
      await owner.patch(`/people/documents/${id}`, { type: "hologram" }),
      "owner",
      [400],
      "patch to an unknown type",
    );
    verdict(
      await owner.patch(`/people/documents/doc_00000000000000000000000000`, { label: "x" }),
      "owner",
      [404],
      "patch an unknown document",
    );
    verdict(
      await owner.put(`/people/documents/doc_00000000000000000000000000/verify`),
      "owner",
      [404],
      "verify an unknown document",
    );

    // roles: documents.manage adds/edits/verifies; others are refused
    await matrix(as, STAFF_EDIT, "add document", (c) =>
      c.post(`/people/athletes/${a.id}/documents`, { type: "birth_certificate" }),
    );
    for (const p of NO_EDIT) {
      verdict(
        await (await as(p)).put(`/people/documents/${id}/verify`),
        p,
        [403, 404],
        `verify as ${p}`,
      );
      verdict(
        await (await as(p)).put(`/people/documents/${id}/reject`, { reason: "x" }),
        p,
        [403, 404],
        `reject as ${p}`,
      );
      verdict(
        await (await as(p)).patch(`/people/documents/${id}`, { label: "x" }),
        p,
        [403, 404],
        `patch as ${p}`,
      );
    }
    for (const p of ["frontDesk", "admin"] as const)
      verdict(
        await (await as(p)).put(`/people/documents/${id}/verify`),
        p,
        "2xx",
        `verify as ${p}`,
      );
  });

  test("a guardian adds a document for their own child; document numbers stay masked for everyone", async ({
    as,
  }) => {
    const sara = await as("guardian");
    const children = arr(rec((await sara.get("/people/family")).json).children);
    test.skip(children.length === 0, "the seeded guardian has no children");
    const childId = str(rec(children[0]?.athlete).id);
    const r = await must(
      sara,
      "guardian",
      "POST",
      `/people/athletes/${childId}/documents`,
      "2xx",
      "guardian uploads a record",
      { body: { type: "photo_consent", number: "PC-998877" } },
    );
    flag(
      r,
      "guardian",
      "isolation",
      "full document number returned to the guardian",
      !r.text.includes("PC-998877"),
    );
    const id = str(rec(r.json).id);
    verdict(
      await sara.put(`/people/documents/${id}/verify`),
      "guardian",
      [403, 404],
      "a guardian can't verify",
    );
    verdict(
      await sara.patch(`/people/documents/${id}`, { label: "mine" }),
      "guardian",
      [200],
      "a guardian can edit their own unverified upload",
    );
    for (const p of ["owner", "admin", "frontDesk", "coach", "medical"] as const) {
      const seen = await (await as(p)).get(`/people/athletes/${childId}/profile`);
      if (seen.ok)
        flag(
          seen,
          p,
          "isolation",
          `${p} sees a full document number`,
          !seen.text.includes("PC-998877"),
        );
    }
  });
});

// --- person links (Academorix ID registry) --------------------------------------------------------

test.describe("person links", () => {
  test("the registry is gated off by default; every endpoint refuses cleanly, never 5xx", async ({
    as,
    tenantB,
    anon,
  }) => {
    const owner = await as("owner");
    const probe = await owner.post("/person-registry/lookup", {
      academorixId: "per_AAAAAAAAAAAA",
      dateOfBirth: "2015-01-01",
    });
    const gated = probe.status === 412 && /not enabled/i.test(probe.message ?? "");
    test.info().annotations.push({
      type: "registry",
      description: gated
        ? "gated (personRegistryEnabled=false): only the gate is tested"
        : "enabled: full flow tested",
    });
    if (!gated) test.skip(true, "registry enabled: covered by the flow test");
    const calls: [Method, string, unknown][] = [
      [
        "POST",
        "/person-registry/persons",
        { athleteId: "ath_00000000000000000000000000", dateOfBirth: "2015-01-01" },
      ],
      [
        "POST",
        "/person-registry/lookup",
        { academorixId: "per_AAAAAAAAAAAA", dateOfBirth: "2015-01-01" },
      ],
      [
        "POST",
        "/person-registry/link-requests",
        {
          academorixId: "per_AAAAAAAAAAAA",
          dateOfBirth: "2015-01-01",
          fields: ["name"],
          purpose: "e2e gate check purpose",
        },
      ],
      [
        "POST",
        "/person-registry/link-requests/pln_00000000000000000000000000/decide",
        { approve: true },
      ],
      ["POST", "/person-registry/link-requests/pln_00000000000000000000000000/end", {}],
    ];
    for (const p of PERSONA_KEYS)
      for (const [m, path, body] of calls)
        verdict(
          await (await as(p)).call(m, path, { body }),
          p,
          [412, 400, 403],
          `${m} ${path} as ${p} while gated`,
        );
    for (const [m, path, body] of calls) {
      verdict(
        await anon.call(m, path, { body }),
        "anonymous",
        [401],
        `${m} ${path} unauthenticated`,
      );
      verdict(
        await tenantB.call(m, path, { body }),
        "tenantB",
        [412, 400],
        `${m} ${path} as tenant B while gated`,
      );
    }
    for (const path of [
      "/person-registry/overview",
      "/person-registry/my-ids",
      "/person-registry/link-requests/sent",
      "/person-registry/link-requests/received",
    ])
      for (const p of ["owner", "guardian", "coach"] as const)
        verdict(await (await as(p)).get(path), p, [200, 403, 412], `GET ${path} as ${p}`);
  });

  test("approve a link: lookup is {found} only, the family (not staff) decides, only granted fields are shared", async ({
    as,
    tenantB,
    cleanup,
  }) => {
    const owner = await as("owner");
    const probe = await owner.post("/person-registry/lookup", {
      academorixId: "per_AAAAAAAAAAAA",
      dateOfBirth: "2015-01-01",
    });
    test.skip(probe.status === 412, "registry gated off (personRegistryEnabled=false)");
    const sara = await as("guardian");
    const child = rec(arr(rec((await sara.get("/people/family")).json).children)[0]?.athlete);
    test.skip(!child.id, "the seeded guardian has no children");
    const athleteId = str(child.id);
    const dob = str(child.dateOfBirth);

    const reg = await must(
      owner,
      "owner",
      "POST",
      "/person-registry/persons",
      "2xx",
      "issue an Academorix ID",
      { body: { athleteId, dateOfBirth: dob } },
    );
    const pid = str(rec(reg.json).academorixId);
    expect(pid).toMatch(/^per_/);
    const again = await must(
      owner,
      "owner",
      "POST",
      "/person-registry/persons",
      "2xx",
      "issue again",
      { body: { athleteId, dateOfBirth: dob } },
    );
    expect(rec(again.json).academorixId, "one ID per athlete").toBe(pid);
    expect(rec(again.json).created).toBe(false);
    await matrix(as, ["owner", "admin", "frontDesk"], "issue ID", (c) =>
      c.post("/person-registry/persons", { athleteId, dateOfBirth: dob }),
    );

    // lookup returns { found } and nothing else; a wrong DOB looks exactly like a wrong ID
    const hit = await must(
      tenantB,
      "tenantB",
      "POST",
      "/person-registry/lookup",
      "2xx",
      "lookup hit",
      { body: { academorixId: pid, dateOfBirth: dob } },
    );
    expect(Object.keys(rec(hit.json))).toEqual(["found"]);
    expect(rec(hit.json).found).toBe(true);
    const wrongDob = await must(
      tenantB,
      "tenantB",
      "POST",
      "/person-registry/lookup",
      "2xx",
      "lookup wrong dob",
      { body: { academorixId: pid, dateOfBirth: "1999-01-01" } },
    );
    const wrongId = await must(
      tenantB,
      "tenantB",
      "POST",
      "/person-registry/lookup",
      "2xx",
      "lookup wrong id",
      { body: { academorixId: "per_ZZZZZZZZZZZZ", dateOfBirth: dob } },
    );
    expect(wrongDob.json).toEqual({ found: false });
    expect(wrongId.json, "wrong id and wrong dob are indistinguishable").toEqual(wrongDob.json);
    for (const p of ["finance", "coach", "guardian", "athlete"] as const)
      verdict(
        await (
          await as(p)
        ).post("/person-registry/lookup", { academorixId: pid, dateOfBirth: dob }),
        p,
        [403, 404],
        `lookup as ${p}`,
      );

    // request -> validation -> duplicate
    const reqBody = {
      academorixId: pid,
      dateOfBirth: dob,
      fields: ["name", "sportHistory"],
      purpose: "e2e: confirm the player's club history",
    };
    for (const [name, patch] of [
      ["unknown field", { fields: ["medical"] }],
      ["no fields", { fields: [] }],
      ["short purpose", { purpose: "short" }],
      ["long purpose", { purpose: "p".repeat(501) }],
    ] as const)
      verdict(
        await tenantB.post("/person-registry/link-requests", { ...reqBody, ...patch }),
        "tenantB",
        [400, 412],
        `request with ${name}`,
      );
    verdict(
      await tenantB.post("/person-registry/link-requests", {
        ...reqBody,
        dateOfBirth: "1999-01-01",
      }),
      "tenantB",
      [404],
      "request with the wrong DOB looks like a miss",
    );
    verdict(
      await owner.post("/person-registry/link-requests", reqBody),
      "owner",
      [412],
      "an academy can't link its own athlete",
    );
    const link = await must(
      tenantB,
      "tenantB",
      "POST",
      "/person-registry/link-requests",
      "2xx",
      "request a link",
      { body: reqBody },
    );
    const linkId = str(rec(link.json).id);
    cleanup.add("end link", () => tenantB.post(`/person-registry/link-requests/${linkId}/end`, {}));
    expect(rec(link.json).status).toBe("pending");
    verdict(
      await tenantB.post("/person-registry/link-requests", reqBody),
      "tenantB",
      [412],
      "a second request for the same person",
    );
    expect(
      arr(rec((await tenantB.get("/person-registry/link-requests/sent")).json).links).map(
        (l) => l.id,
      ),
    ).toContain(linkId);
    verdict(
      await tenantB.get(`/person-registry/link-requests/${linkId}/shared`),
      "tenantB",
      [404],
      "nothing is shared before approval",
    );

    // the family decides: staff (even the owner) and the requester can't
    verdict(
      await owner.post(`/person-registry/link-requests/${linkId}/decide`, {
        approve: true,
        fields: ["name"],
      }),
      "owner",
      [404],
      "staff decide for the family",
      "isolation",
    );
    verdict(
      await tenantB.post(`/person-registry/link-requests/${linkId}/decide`, {
        approve: true,
        fields: ["name"],
      }),
      "tenantB",
      [404],
      "the requester approves itself",
      "isolation",
    );
    verdict(
      await sara.post(`/person-registry/link-requests/${linkId}/decide`, {
        approve: true,
        fields: ["dateOfBirth"],
      }),
      "guardian",
      [412, 400],
      "approve a field that was not requested",
    );
    const ok = await must(
      sara,
      "guardian",
      "POST",
      `/person-registry/link-requests/${linkId}/decide`,
      "2xx",
      "the guardian approves a subset",
      { body: { approve: true, fields: ["name"] } },
    );
    expect(rec(ok.json).status).toBe("approved");
    expect(rec(ok.json).grantedFields).toEqual(["name"]);
    verdict(
      await sara.post(`/person-registry/link-requests/${linkId}/decide`, { approve: false }),
      "guardian",
      [412],
      "decide twice",
    );

    const shared = await must(
      tenantB,
      "tenantB",
      "GET",
      `/person-registry/link-requests/${linkId}/shared`,
      "2xx",
      "read the shared view",
    );
    flag(
      shared,
      "tenantB",
      "isolation",
      "shared view leaks a field that was not granted (date of birth)",
      !shared.text.includes(dob),
    );
    flag(
      shared,
      "tenantB",
      "isolation",
      "shared view carries medical or contact data",
      !/medical|phone|email|guardian/i.test(shared.text),
    );
    // a third party can't read it
    verdict(
      await owner.get(`/person-registry/link-requests/${linkId}/shared`),
      "owner",
      [404],
      "the home academy has nothing to read back",
      "isolation",
    );

    // the family revokes: access ends at once
    const end = await must(
      sara,
      "guardian",
      "POST",
      `/person-registry/link-requests/${linkId}/end`,
      "2xx",
      "the guardian revokes",
    );
    expect(rec(end.json).status).not.toBe("approved");
    verdict(
      await tenantB.get(`/person-registry/link-requests/${linkId}/shared`),
      "tenantB",
      [404],
      "revoked: nothing shared",
      "isolation",
    );
    verdict(
      await sara.post(`/person-registry/link-requests/${linkId}/end`, {}),
      "guardian",
      [412],
      "revoke twice",
    );
  });
});
