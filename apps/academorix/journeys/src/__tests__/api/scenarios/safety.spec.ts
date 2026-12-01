import { randomUUID } from "node:crypto";

import { asRecord, type ApiClient, type ApiResponse } from "../support/api-client";
import { Cleanup, unique } from "../support/create";
import { record, type Severity } from "../support/findings";
import { expect, test } from "../support/fixtures";
import type { PersonaKey } from "../support/personas";

/*
 * Safety scenarios: consents, pickup (people, codes, gate), incidents + return-to-play, emergency
 * broadcasts, safeguarding cases, credentials, settings, session stages. Each test is
 * self-contained (no serial chain) and discovers its own data from the seed through the API.
 * Rules come from services/academorix/care/safety (api files + AGENTS.md) and packages/figentra/iam roles:
 *   console.access   owner admin branchManager frontDesk finance coach medical
 *   safety.manage    owner admin branchManager
 *   DSL rota         owner (reem) and branchManager (huda) only: "*" never reaches the restricted
 *                    safeguarding permissions, so admin is NOT a reader.
 * Every unexpected status is recorded as a finding by `must` and the assertion still fails.
 */
const SVC = "safety";
type Rec = Record<string, unknown>;
const obj = (v: unknown): Rec => asRecord(v);
const list = (v: unknown): Rec[] => (Array.isArray(v) ? v.map(obj) : []);
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const day = (offset = 0): string =>
  new Date(Date.now() + offset * 864e5).toISOString().slice(0, 10);
const ALL: PersonaKey[] = [
  "owner",
  "admin",
  "branchManager",
  "finance",
  "coach",
  "frontDesk",
  "medical",
  "guardian",
  "athlete",
];
const CONSOLE: PersonaKey[] = [
  "owner",
  "admin",
  "branchManager",
  "frontDesk",
  "finance",
  "coach",
  "medical",
];
const MANAGE: PersonaKey[] = ["owner", "admin", "branchManager"];
const notIn = (some: PersonaKey[]): PersonaKey[] => ALL.filter((p) => !some.includes(p));

type Want = "2xx" | "4xx" | number | readonly number[] | ((status: number) => boolean);

/** Assert the status. On a miss, record a finding (5xx / wrong-status / isolation) and then fail. */
function must(
  r: ApiResponse,
  want: Want,
  ep: string,
  who: string,
  what: string,
  body?: unknown,
  severity?: Severity,
): ApiResponse {
  const ok =
    typeof want === "function"
      ? want(r.status)
      : typeof want === "number"
        ? r.status === want
        : want === "2xx"
          ? r.status >= 200 && r.status < 300
          : want === "4xx"
            ? r.status >= 400 && r.status < 500 && !!r.code
            : want.includes(r.status);
  if (!ok)
    record({
      severity: r.status >= 500 ? "5xx" : (severity ?? "wrong-status"),
      check: "scenario",
      service: SVC,
      endpoint: ep,
      method: r.method,
      path: r.path,
      persona: who,
      summary: `${what}: got ${r.status} ${r.code ?? ""} ${r.message ?? ""}`.trim(),
      request: { body },
      res: r,
    });
  expect(
    ok,
    `${what}: ${r.method} ${r.path} -> ${r.status} ${r.code ?? ""} ${r.message ?? r.text.slice(0, 160)}`,
  ).toBe(true);
  return r;
}
const noServerError = (s: number): boolean => s < 500;

/** Required keys of a response object, by type. A gap is recorded as a schema-gap finding. */
function shape(
  r: ApiResponse,
  ep: string,
  who: string,
  spec: Record<string, "string" | "number" | "boolean" | "array" | "object">,
  node: Rec = obj(r.json),
): void {
  const bad = Object.entries(spec).filter(([k, t]) => {
    const v = node[k];
    return t === "array"
      ? !Array.isArray(v)
      : t === "object"
        ? !(v && typeof v === "object")
        : typeof v !== t;
  });
  if (bad.length)
    record({
      severity: "schema-gap",
      check: "scenario",
      service: SVC,
      endpoint: ep,
      method: r.method,
      path: r.path,
      persona: who,
      summary: `missing or mistyped: ${bad.map(([k, t]) => `${k}:${t}`).join(", ")}`,
      request: {},
      res: r,
    });
  expect(
    bad.map(([k]) => k),
    `${r.method} ${r.path} shape`,
  ).toEqual([]);
}

/** Every persona in `who` is refused (403 or 404) by `call`. */
async function refused(
  as: (p: PersonaKey) => Promise<ApiClient>,
  who: PersonaKey[],
  call: (c: ApiClient) => Promise<ApiResponse>,
  ep: string,
  what: string,
  body?: unknown,
): Promise<void> {
  for (const p of who)
    must(await call(await as(p)), [403, 404], ep, p, `${what} must be refused for ${p}`, body);
}

// --- discovery ---------------------------------------------------------------------------------

interface World {
  kids: string[];
  adam: string | undefined;
  other: string | undefined;
  /** A scheduled session the coach persona can open, with its roster. */
  session: { id: string; roster: string[] } | undefined;
}
let worldP: Promise<World> | undefined;
function world(
  as: (p: PersonaKey) => Promise<ApiClient>,
  ids: Record<string, string[] | undefined>,
): Promise<World> {
  worldP ??= (async () => {
    const fam = await (await as("guardian")).get("/safety/family");
    const kids = list(obj(fam.json).children)
      .map((c) => str(c.athleteId))
      .filter(Boolean);
    let session: World["session"];
    const cands = await (await as("owner")).get("/safety/emergency-candidates");
    const coach = await as("coach");
    for (const c of list(obj(cands.json).candidates)) {
      const id = str(obj(c.session).id);
      const s = id ? await coach.get(`/safety/sessions/${id}`) : undefined;
      if (s?.ok) {
        session = {
          id,
          roster: list(obj(s.json).roster)
            .map((x) => str(x.athleteId))
            .filter(Boolean),
        };
        break;
      }
    }
    // Someone else's child who is not on the session's roster either ("not on the roster" checks).
    const other = (ids.ath ?? []).find((x) => !kids.includes(x) && !session?.roster.includes(x));
    return { kids, adam: kids[0], other, session };
  })();
  return worldP;
}

// --- consents ----------------------------------------------------------------------------------

test.describe("safety: consent center", () => {
  // One shared child: the "oversize note" write in a parallel test added a history row while the
  // append-only count ran, so these run one at a time.
  test.describe.configure({ mode: "serial" });
  test("guardian reads, toggles and restores a consent; history is append-only", async ({
    as,
    ids,
  }) => {
    const w = await world(as, ids);
    test.skip(!w.adam, "the guardian persona has no child in the seed");
    const g = await as("guardian");
    const base = `/safety/consents/${w.adam}`;
    const r0 = must(await g.get(base), "2xx", "consentCenter", "guardian", "read consents");
    shape(r0, "consentCenter", "guardian", {
      athleteId: "string",
      athleteName: "string",
      current: "object",
      history: "array",
    });
    for (const k of ["photo", "video", "medical_sharing", "data_sharing", "marketing"])
      expect(obj(obj(r0.json).current)[k], `current.${k}`).toBeTruthy();
    const was = obj(obj(obj(r0.json).current).photo).granted === true;
    const h0 = list(obj(r0.json).history).length;

    const r1 = must(
      await g.put(base, { kind: "photo", granted: !was, note: "e2e toggle" }),
      "2xx",
      "setConsent",
      "guardian",
      "toggle",
    );
    expect(obj(obj(obj(r1.json).current).photo).granted).toBe(!was);
    expect(list(obj(r1.json).history), "one decision added").toHaveLength(h0 + 1);

    const same = must(
      await g.put(base, { kind: "photo", granted: !was }),
      "2xx",
      "setConsent",
      "guardian",
      "repeat same decision",
    );
    expect(list(obj(same.json).history), "an unchanged decision adds no row").toHaveLength(h0 + 1);

    const key = randomUUID();
    const a = must(
      await g.put(base, { kind: "photo", granted: was }, { idempotencyKey: key }),
      "2xx",
      "setConsent",
      "guardian",
      "restore",
    );
    const b = must(
      await g.put(base, { kind: "photo", granted: was }, { idempotencyKey: key }),
      "2xx",
      "setConsent",
      "guardian",
      "restore replay",
    );
    expect(b.json, "same Idempotency-Key, same result").toEqual(a.json);
    const end = await g.get(base);
    expect(list(obj(end.json).history), "replay did not duplicate").toHaveLength(h0 + 2);
    expect(obj(obj(obj(end.json).current).photo).granted).toBe(was);
  });

  test("invalid consent input is a 4xx, never a 5xx", async ({ as, ids }) => {
    const w = await world(as, ids);
    test.skip(!w.adam, "no child");
    const g = await as("guardian");
    const p = `/safety/consents/${w.adam}`;
    must(
      await g.put(p, { kind: "nope", granted: true }),
      "4xx",
      "setConsent",
      "guardian",
      "unknown kind",
    );
    must(
      await g.put(p, { kind: "photo", granted: "yes" }),
      "4xx",
      "setConsent",
      "guardian",
      "granted must be boolean",
    );
    must(await g.put(p, { granted: true }), "4xx", "setConsent", "guardian", "missing kind");
    must(
      await g.call("PUT", p, { rawBody: "{not json" }),
      "4xx",
      "setConsent",
      "guardian",
      "malformed JSON",
    );
    must(
      await g.get("/safety/consents/not-an-id"),
      "4xx",
      "consentCenter",
      "guardian",
      "bad athlete id",
    );
    must(
      await g.put(p, { kind: "photo", granted: true, note: "x".repeat(20000) }),
      noServerError,
      "setConsent",
      "guardian",
      "oversize note",
    );
  });

  test("only the child's guardian reads or changes consents", async ({ as, tenantB, ids }) => {
    const w = await world(as, ids);
    test.skip(!w.adam, "no child");
    const p = `/safety/consents/${w.adam}`;
    await refused(
      as,
      notIn(["guardian"]),
      (c) => c.get(p),
      "consentCenter",
      "read another family's consents",
    );
    await refused(
      as,
      notIn(["guardian"]),
      (c) => c.put(p, { kind: "photo", granted: true }),
      "setConsent",
      "change consent",
      { kind: "photo" },
    );
    if (w.other) {
      const g = await as("guardian");
      must(
        await g.get(`/safety/consents/${w.other}`),
        404,
        "consentCenter",
        "guardian",
        "another family's child",
      );
      must(
        await g.get(`/safety/access-log/${w.other}`),
        404,
        "accessLog",
        "guardian",
        "another family's access log",
      );
    }
    must(
      await tenantB.get(p),
      [403, 404],
      "consentCenter",
      "tenantB",
      "tenant B reads A's consents",
      undefined,
      "isolation",
    );
    must(
      await tenantB.put(p, { kind: "photo", granted: true }),
      [403, 404],
      "setConsent",
      "tenantB",
      "tenant B writes A's consent",
      undefined,
      "isolation",
    );
  });

  test("console consent report: console roles read it, families do not", async ({
    as,
    tenantB,
  }) => {
    for (const p of CONSOLE) {
      const r = must(
        await (await as(p)).get("/safety/admin/consents"),
        "2xx",
        "consentReport",
        p,
        "report",
      );
      shape(r, "consentReport", p, { rows: "array", totals: "object" });
    }
    await refused(
      as,
      ["guardian", "athlete"],
      (c) => c.get("/safety/admin/consents"),
      "consentReport",
      "consent report",
    );
    const r = await tenantB.get("/safety/admin/consents", { query: { tenantId: "ignored" } });
    must(r, "2xx", "consentReport", "tenantB", "B's own report");
    const w = await world(as, {});
    if (w.adam)
      expect(
        list(obj(r.json).rows).map((x) => x.athleteId),
        "no tenant A athletes in B's report",
      ).not.toContain(w.adam);
  });
});

// --- pickup ------------------------------------------------------------------------------------

const person = (athleteId: string, over: Rec = {}): Rec => ({
  athleteId,
  name: unique("pickup"),
  relationship: "grandparent",
  phone: "+971 50 123 4567",
  photoRef: "care-files/e2e/photo.jpg",
  validFrom: day(-1),
  validUntil: day(30),
  days: [0, 1, 2, 3, 4, 5, 6],
  ...over,
});

test.describe("safety: pickup", () => {
  // One shared list (the seeded child's): the 10-person test fills it, so these run one at a time.
  test.describe.configure({ mode: "serial" });
  // Start from a list with room: revoke what an interrupted earlier run left behind (e2e names only).
  test.beforeAll(async ({ as, ids }) => {
    const w = await world(as, ids);
    if (!w.adam) return;
    const g = await as("guardian");
    const ov = await g.get(`/safety/pickup-overview/${w.adam}`);
    for (const p of list(obj(ov.json).people))
      if (!p.revokedAt && str(p.name).startsWith("e2e-pickup-"))
        await g.put(`/safety/pickup-people/${str(p.id)}/revoke`);
  });
  let cleanup: Cleanup;
  test.beforeEach(() => {
    cleanup = new Cleanup();
  });
  test.afterEach(async () => {
    await cleanup.run();
  });

  const add = async (g: ApiClient, athleteId: string, over: Rec = {}): Promise<Rec> => {
    const r = must(
      await g.post("/safety/pickup-people", person(athleteId, over)),
      "2xx",
      "savePickupPerson",
      "guardian",
      "add pickup person",
    );
    const id = str(obj(r.json).id);
    cleanup.add(`revoke ${id}`, () => g.put(`/safety/pickup-people/${id}/revoke`));
    return obj(r.json);
  };

  test("authorised person lifecycle: add, read, update, revoke", async ({ as, ids }) => {
    const w = await world(as, ids);
    test.skip(!w.adam, "no child");
    const g = await as("guardian");
    const created = await add(g, w.adam!);
    expect(str(created.id)).toMatch(/^pka_/);
    expect(created.state).toBe("active");
    expect(created.isGuardian).toBe(false);

    const ov = must(
      await g.get(`/safety/pickup-overview/${w.adam}`),
      "2xx",
      "pickupOverview",
      "guardian",
      "overview",
    );
    shape(ov, "pickupOverview", "guardian", {
      athleteId: "string",
      people: "array",
      codes: "array",
      history: "array",
      policy: "object",
    });
    expect(list(obj(ov.json).people).map((p) => p.id)).toContain(created.id);

    const renamed = unique("pickup-renamed");
    const upd = must(
      await g.post(
        "/safety/pickup-people",
        person(w.adam!, { id: created.id, name: renamed, relationship: "driver" }),
      ),
      "2xx",
      "savePickupPerson",
      "guardian",
      "update",
    );
    expect(obj(upd.json).id, "update keeps the id").toBe(created.id);
    expect(obj(upd.json).name).toBe(renamed);
    const ov2 = await g.get(`/safety/pickup-overview/${w.adam}`);
    const mine = list(obj(ov2.json).people).filter((p) => p.id === created.id);
    expect(mine, "updated in place, not duplicated").toHaveLength(1);
    expect(mine[0]?.relationship).toBe("driver");

    const rev = must(
      await g.put(`/safety/pickup-people/${created.id}/revoke`),
      "2xx",
      "revokePickupPerson",
      "guardian",
      "revoke",
    );
    expect(obj(rev.json).state).toBe("revoked");
    const revAt = obj(rev.json).revokedAt;
    expect(typeof revAt).toBe("string");
    const again = must(
      await g.put(`/safety/pickup-people/${created.id}/revoke`),
      "2xx",
      "revokePickupPerson",
      "guardian",
      "revoke twice",
    );
    expect(obj(again.json).revokedAt, "a second revoke is a no-op").toBe(revAt);
    must(
      await g.post("/safety/pickup-people", person(w.adam!, { id: created.id })),
      404,
      "savePickupPerson",
      "guardian",
      "edit a revoked person",
    );
  });

  test("validation: every bad field is a 4xx", async ({ as, ids }) => {
    const w = await world(as, ids);
    test.skip(!w.adam, "no child");
    const g = await as("guardian");
    const bad: [string, Rec][] = [
      ["name too short", { name: "A" }],
      ["unknown relationship", { relationship: "stranger" }],
      ["start date not a date", { validFrom: "tomorrow" }],
      ["end before start", { validFrom: day(5), validUntil: day(1) }],
      ["empty weekday list", { days: [] }],
      ["short phone", { phone: "123" }],
      ["photo as a link", { photoRef: "https://evil.example/x.jpg" }],
    ];
    for (const [what, over] of bad)
      must(
        await g.post("/safety/pickup-people", person(w.adam!, over)),
        "4xx",
        "savePickupPerson",
        "guardian",
        what,
        over,
      );
    must(
      await g.post("/safety/pickup-people", { athleteId: w.adam }),
      "4xx",
      "savePickupPerson",
      "guardian",
      "missing fields",
    );
    must(
      await g.post("/safety/pickup-people", person("not-an-id")),
      "4xx",
      "savePickupPerson",
      "guardian",
      "bad athlete id",
    );
    const oversize = must(
      await g.post("/safety/pickup-people", person(w.adam!, { name: "x".repeat(50000) })),
      noServerError,
      "savePickupPerson",
      "guardian",
      "oversize name",
    );
    // Accepted (clipped) or refused, it must not stay on the list for later tests.
    const leftover = str(obj(oversize.json).id);
    if (oversize.status < 300 && leftover) await g.put(`/safety/pickup-people/${leftover}/revoke`);
  });

  test("the pickup list holds at most 10 people", async ({ as, ids }) => {
    const w = await world(as, ids);
    test.skip(!w.adam, "no child");
    const g = await as("guardian");
    const ov = await g.get(`/safety/pickup-overview/${w.adam}`);
    const active = list(obj(ov.json).people).filter((p) => !p.revokedAt).length;
    for (let i = active; i < 10; i++) await add(g, w.adam!);
    must(
      await g.post("/safety/pickup-people", person(w.adam!)),
      412,
      "savePickupPerson",
      "guardian",
      "an 11th person",
    );
  });

  test("guardians on the family record cannot be edited or revoked here", async ({ as, ids }) => {
    const w = await world(as, ids);
    test.skip(!w.adam, "no child");
    const g = await as("guardian");
    const ov = await g.get(`/safety/pickup-overview/${w.adam}`);
    const gd = list(obj(ov.json).people).find((p) => p.isGuardian === true);
    test.skip(!gd, "no guardian entry in the pickup list");
    must(
      await g.put(`/safety/pickup-people/${gd!.id}/revoke`),
      412,
      "revokePickupPerson",
      "guardian",
      "revoke a guardian entry",
    );
    must(
      await g.post("/safety/pickup-people", person(w.adam!, { id: gd!.id })),
      412,
      "savePickupPerson",
      "guardian",
      "edit a guardian entry",
    );
  });

  test("one-time codes: issue once with digits, then masked; cancel is idempotent", async ({
    as,
    ids,
  }) => {
    const w = await world(as, ids);
    test.skip(!w.adam, "no child");
    const g = await as("guardian");
    const p = await add(g, w.adam!);
    const key = randomUUID();
    const issued = must(
      await g.post(
        "/safety/pickup-codes",
        { athleteId: w.adam, authorisationId: p.id },
        { idempotencyKey: key },
      ),
      "2xx",
      "issuePickupCode",
      "guardian",
      "issue",
    );
    shape(issued, "issuePickupCode", "guardian", {
      code: "string",
      athleteId: "string",
      issuedAt: "string",
      expiresAt: "string",
      state: "string",
    });
    const code = obj(issued.json);
    expect(str(code.code), "6 digits on the issuing response").toMatch(/^\d{6}$/);
    expect(code.state).toBe("live");
    expect(code.forName).toBe(p.name);
    const replay = must(
      await g.post(
        "/safety/pickup-codes",
        { athleteId: w.adam, authorisationId: p.id },
        { idempotencyKey: key },
      ),
      "2xx",
      "issuePickupCode",
      "guardian",
      "issue replay",
    );
    expect(obj(replay.json).codeId, "replay returns the same code, no duplicate").toBe(code.codeId);

    const ov = await g.get(`/safety/pickup-overview/${w.adam}`);
    const row = list(obj(ov.json).codes).find((c) => c.codeId === code.codeId);
    expect(row, "code is in the overview").toBeTruthy();
    expect(str(row?.code), "digits are never shown again").toMatch(/^••••\d{2}$/);
    expect(JSON.stringify(ov.json), "the digits are not anywhere in the overview").not.toContain(
      str(code.code),
    );

    await refused(
      as,
      ["coach", "owner", "athlete"],
      (c) => c.put("/safety/pickup-codes/cancel", { codeId: code.codeId }),
      "cancelPickupCode",
      "cancel a family's code",
    );
    const cancelled = must(
      await g.put("/safety/pickup-codes/cancel", { codeId: code.codeId }),
      "2xx",
      "cancelPickupCode",
      "guardian",
      "cancel",
    );
    expect(obj(cancelled.json).state).toBe("cancelled");
    const twice = must(
      await g.put("/safety/pickup-codes/cancel", { codeId: code.codeId }),
      "2xx",
      "cancelPickupCode",
      "guardian",
      "cancel again",
    );
    expect(obj(twice.json).state).toBe("cancelled");
    must(
      await g.put("/safety/pickup-codes/cancel", {}),
      404,
      "cancelPickupCode",
      "guardian",
      "cancel with neither code nor id",
    );
  });

  test("codes cannot be issued for a revoked person or another family's child", async ({
    as,
    ids,
  }) => {
    const w = await world(as, ids);
    test.skip(!w.adam, "no child");
    const g = await as("guardian");
    const p = await add(g, w.adam!);
    await g.put(`/safety/pickup-people/${p.id}/revoke`);
    must(
      await g.post("/safety/pickup-codes", { athleteId: w.adam, authorisationId: p.id }),
      412,
      "issuePickupCode",
      "guardian",
      "code for a revoked person",
    );
    if (w.other)
      must(
        await g.post("/safety/pickup-codes", { athleteId: w.other, authorisationId: null }),
        404,
        "issuePickupCode",
        "guardian",
        "code for another family's child",
      );
    must(
      await g.post("/safety/pickup-codes", { athleteId: w.adam }),
      "4xx",
      "issuePickupCode",
      "guardian",
      "missing authorisationId",
    );
  });

  test("pickup data is private to the family and the tenant", async ({ as, tenantB, ids }) => {
    const w = await world(as, ids);
    test.skip(!w.adam, "no child");
    const p = `/safety/pickup-overview/${w.adam}`;
    await refused(
      as,
      notIn(["guardian"]),
      (c) => c.get(p),
      "pickupOverview",
      "read the pickup overview",
    );
    await refused(
      as,
      notIn(["guardian"]),
      (c) => c.post("/safety/pickup-people", person(w.adam!)),
      "savePickupPerson",
      "add a pickup person",
    );
    must(
      await tenantB.get(p),
      [403, 404],
      "pickupOverview",
      "tenantB",
      "tenant B reads A's overview",
      undefined,
      "isolation",
    );
    must(
      await tenantB.post("/safety/pickup-people", person(w.adam!)),
      [403, 404],
      "savePickupPerson",
      "tenantB",
      "tenant B writes A's list",
      undefined,
      "isolation",
    );
    for (const p2 of CONSOLE)
      must(
        await (await as(p2)).get("/safety/admin/pickups"),
        "2xx",
        "adminPickupEvents",
        p2,
        "pickup log",
      );
    await refused(
      as,
      ["guardian", "athlete"],
      (c) => c.get("/safety/admin/pickups"),
      "adminPickupEvents",
      "pickup log",
    );
    const b = await tenantB.get("/safety/admin/pickups");
    must(b, "2xx", "adminPickupEvents", "tenantB", "B's own log");
    expect(list(obj(b.json).events).map((e) => e.athleteId)).not.toContain(w.adam);
  });

  test("gate: wrong, unknown and malformed presentations are handled", async ({ as, ids }) => {
    const w = await world(as, ids);
    test.skip(!w.session, "no session the coach can open in the next two days");
    const coach = await as("coach");
    const ev = w.session!.id;
    const blocked = must(
      await coach.post("/safety/pickup-verify", {
        eventId: ev,
        presented: { kind: "code", code: "000000" },
      }),
      "2xx",
      "verifyPickup",
      "coach",
      "a code that matches nobody",
    );
    expect(obj(blocked.json).outcome).toBe("blocked");
    expect(obj(blocked.json).alerted, "the pickup lead is alerted").toBe(true);
    must(
      await coach.post("/safety/pickup-verify", { eventId: ev, presented: { kind: "magic" } }),
      "4xx",
      "verifyPickup",
      "coach",
      "unknown presentation",
    );
    must(
      await coach.post("/safety/pickup-verify", { eventId: ev, presented: { kind: "person" } }),
      "4xx",
      "verifyPickup",
      "coach",
      "person without authorisationId",
    );
    must(
      await coach.post("/safety/pickup-verify", {
        eventId: ev,
        presented: { kind: "unknown", description: "man in a grey car" },
      }),
      "4xx",
      "verifyPickup",
      "coach",
      "unknown person without an athlete",
    );
    if (w.other)
      must(
        await coach.post("/safety/pickup-verify", {
          eventId: ev,
          athleteId: w.other,
          presented: { kind: "unknown", description: "x" },
        }),
        "4xx",
        "verifyPickup",
        "coach",
        "athlete not on the roster",
      );
    must(
      await coach.post("/safety/pickup-verify", { presented: { kind: "code", code: "1" } }),
      "4xx",
      "verifyPickup",
      "coach",
      "missing eventId",
    );
    await refused(
      as,
      ["guardian", "athlete", "finance", "medical"],
      (c) =>
        c.post("/safety/pickup-verify", {
          eventId: ev,
          presented: { kind: "code", code: "000000" },
        }),
      "verifyPickup",
      "gate verification",
    );
  });

  test("gate: a guardian's code releases the child once, then is spent", async ({ as, ids }) => {
    const w = await world(as, ids);
    const kid = w.kids.find((k) => w.session?.roster.includes(k));
    test.skip(
      !w.session || !kid,
      "none of the guardian's children is on a session the coach can open",
    );
    const g = await as("guardian");
    const coach = await as("coach");
    const issued = must(
      await g.post("/safety/pickup-codes", { athleteId: kid, authorisationId: null }),
      "2xx",
      "issuePickupCode",
      "guardian",
      "issue own code",
    );
    const digits = str(obj(issued.json).code);
    const body = { eventId: w.session!.id, presented: { kind: "code", code: digits } };
    const first = must(
      await coach.post("/safety/pickup-verify", body),
      "2xx",
      "verifyPickup",
      "coach",
      "verify the code",
    );
    expect(obj(first.json).outcome).toBe("released");
    expect(obj(first.json).athleteId).toBe(kid);
    const second = must(
      await coach.post("/safety/pickup-verify", body),
      "2xx",
      "verifyPickup",
      "coach",
      "verify the same code again",
    );
    expect(obj(second.json).outcome, "a spent code is blocked").toBe("blocked");
  });
});

// --- incidents + return to play ------------------------------------------------------------------

test.describe("safety: incidents and return-to-play", () => {
  const incident = (athleteId: string, eventId: string, over: Rec = {}): Rec => ({
    athleteId,
    eventId,
    kind: "injury",
    occurredAt: new Date(Date.now() - 3 * 864e5).toISOString(),
    location: "Pitch 2",
    bodyPart: "ankle",
    description: "Rolled the ankle landing after a header, walked off unaided.",
    firstAidGiven: "Ice and rest",
    suspectedConcussion: false,
    outcome: "Collected by parent",
    ...over,
  });

  test("coach reports, guardian-side visibility, sign-off rules", async ({ as, ids }) => {
    const w = await world(as, ids);
    const athleteId = w.session?.roster[0];
    test.skip(!w.session || !athleteId, "no coachable session with a roster");
    const coach = await as("coach");
    const key = randomUUID();
    const body = incident(athleteId!, w.session!.id);
    const r = must(
      await coach.post("/safety/incidents", body, { idempotencyKey: key }),
      "2xx",
      "reportIncident",
      "coach",
      "report",
      body,
    );
    shape(r, "reportIncident", "coach", {
      id: "string",
      status: "string",
      athleteName: "string",
      kind: "string",
      canSignOff: "boolean",
    });
    const inc = obj(r.json);
    expect(str(inc.id)).toMatch(/^inc_/);
    expect(inc.status).toBe("awaiting_sign_off");
    expect(inc.rtp, "no concussion, no return-to-play plan").toBeFalsy();
    const replay = must(
      await coach.post("/safety/incidents", body, { idempotencyKey: key }),
      "2xx",
      "reportIncident",
      "coach",
      "report replay",
    );
    expect(obj(replay.json).id, "same key, one incident").toBe(inc.id);

    const get = must(
      await coach.get(`/safety/incidents/${inc.id}`),
      "2xx",
      "incident",
      "coach",
      "get",
    );
    expect(obj(get.json).description).toBe(body.description);
    const listed = await coach.get("/safety/incidents", { query: { athleteId: athleteId! } });
    must(listed, "2xx", "incidents", "coach", "list by athlete");
    expect(
      list(obj(listed.json).incidents).filter((x) => x.id === inc.id),
      "listed once",
    ).toHaveLength(1);
    for (const p of CONSOLE)
      must(
        await (await as(p)).get("/safety/admin/incidents"),
        "2xx",
        "adminIncidents",
        p,
        "console board",
      );
    await refused(
      as,
      ["guardian", "athlete"],
      (c) => c.get("/safety/admin/incidents"),
      "adminIncidents",
      "console incident board",
    );

    // Sign-off: staff cannot sign for the family; the guardian can, once.
    must(
      await coach.put(`/safety/incidents/${inc.id}/sign-off`, { agreed: true, comment: "ok" }),
      403,
      "signOffIncident",
      "coach",
      "staff sign-off",
    );
    const g = await as("guardian");
    if (w.kids.includes(athleteId!)) {
      must(
        await g.put(`/safety/incidents/${inc.id}/sign-off`, { agreed: false, comment: "" }),
        412,
        "signOffIncident",
        "guardian",
        "disagree without a reason",
      );
      const so = must(
        await g.put(`/safety/incidents/${inc.id}/sign-off`, {
          agreed: true,
          comment: "Thanks for the update",
        }),
        "2xx",
        "signOffIncident",
        "guardian",
        "sign off",
      );
      expect(obj(so.json).status).toBe("signed_off");
      must(
        await g.put(`/safety/incidents/${inc.id}/sign-off`, { agreed: true, comment: "again" }),
        412,
        "signOffIncident",
        "guardian",
        "sign off twice",
      );
    } else {
      must(
        await g.get(`/safety/incidents/${inc.id}`),
        404,
        "incident",
        "guardian",
        "another family's incident",
      );
    }
  });

  test("a suspected concussion starts a return-to-play plan with the 24h rule", async ({
    as,
    ids,
  }) => {
    const w = await world(as, ids);
    const athleteId = w.session?.roster[0];
    test.skip(!w.session || !athleteId, "no coachable session with a roster");
    const coach = await as("coach");
    const r = must(
      await coach.post(
        "/safety/incidents",
        incident(athleteId!, w.session!.id, {
          suspectedConcussion: true,
          description: "Clash of heads in a 50/50, dazed for a minute.",
        }),
      ),
      "2xx",
      "reportIncident",
      "coach",
      "report concussion",
    );
    const id = str(obj(r.json).id);
    const rtp = obj(obj(r.json).rtp);
    expect(Object.keys(rtp).length, "a plan exists").toBeGreaterThan(0);
    expect(list(rtp.completed)).toHaveLength(0);

    const step1 = must(
      await coach.put(`/safety/incidents/${id}/rtp`),
      "2xx",
      "advanceRtp",
      "coach",
      "first stage (3 days after the injury)",
    );
    expect(list(obj(obj(step1.json).rtp).completed)).toHaveLength(1);
    must(
      await coach.put(`/safety/incidents/${id}/rtp`),
      412,
      "advanceRtp",
      "coach",
      "second stage straight away (24h rule)",
    );
    await refused(
      as,
      ["guardian", "athlete", "finance", "frontDesk"],
      (c) => c.put(`/safety/incidents/${id}/rtp`),
      "advanceRtp",
      "advance return-to-play",
    );

    // Clearance: academy managers only, and it needs real values.
    must(
      await coach.put(`/safety/incidents/${id}/clearance`, {
        clinician: "Dr Who",
        reference: "REF-1",
      }),
      403,
      "recordRtpClearance",
      "coach",
      "coach cannot clear",
    );
    const owner = await as("owner");
    must(
      await owner.put(`/safety/incidents/${id}/clearance`, { clinician: "x", reference: "y" }),
      "4xx",
      "recordRtpClearance",
      "owner",
      "clearance without real values",
    );
    const cl = must(
      await owner.put(`/safety/incidents/${id}/clearance`, {
        clinician: "Dr E2E Clinician",
        reference: `E2E-${randomUUID().slice(0, 6)}`,
      }),
      "2xx",
      "recordRtpClearance",
      "owner",
      "record clearance",
    );
    expect(obj(obj(cl.json).rtp).medicalClearance).toBeTruthy();
  });

  test("an incident without a concussion has no plan to advance or clear", async ({ as, ids }) => {
    const w = await world(as, ids);
    const athleteId = w.session?.roster[0];
    test.skip(!w.session || !athleteId, "no coachable session with a roster");
    const coach = await as("coach");
    const r = await coach.post("/safety/incidents", incident(athleteId!, w.session!.id));
    const id = str(obj(r.json).id);
    must(r, "2xx", "reportIncident", "coach", "report");
    must(
      await coach.put(`/safety/incidents/${id}/rtp`),
      412,
      "advanceRtp",
      "coach",
      "advance with no plan",
    );
    must(
      await (
        await as("owner")
      ).put(`/safety/incidents/${id}/clearance`, { clinician: "Dr Nobody", reference: "REF-0001" }),
      412,
      "recordRtpClearance",
      "owner",
      "clear with no plan",
    );
  });

  test("incident validation", async ({ as, ids }) => {
    const w = await world(as, ids);
    const athleteId = w.session?.roster[0];
    test.skip(!w.session || !athleteId, "no coachable session with a roster");
    const coach = await as("coach");
    const bad: [string, Rec][] = [
      ["unknown kind", { kind: "explosion" }],
      ["bad date", { occurredAt: "yesterday" }],
      ["in the future", { occurredAt: new Date(Date.now() + 864e5).toISOString() }],
      ["description too short", { description: "hurt" }],
      ["injury without a body part", { bodyPart: "" }],
      ["no first aid recorded", { firstAidGiven: " " }],
      [
        "concussion that is not an injury",
        { kind: "illness", suspectedConcussion: true, bodyPart: "" },
      ],
    ];
    for (const [what, over] of bad)
      must(
        await coach.post("/safety/incidents", incident(athleteId!, w.session!.id, over)),
        "4xx",
        "reportIncident",
        "coach",
        what,
        over,
      );
    must(
      await coach.post("/safety/incidents", { athleteId }),
      "4xx",
      "reportIncident",
      "coach",
      "missing fields",
    );
    must(
      await coach.post("/safety/incidents", incident("bad", w.session!.id)),
      "4xx",
      "reportIncident",
      "coach",
      "bad athlete id",
    );
    must(
      await coach.post(
        "/safety/incidents",
        incident(athleteId!, w.session!.id, { description: "x".repeat(100000) }),
      ),
      noServerError,
      "reportIncident",
      "coach",
      "oversize description",
    );
  });

  test("who may report, and tenant isolation", async ({ as, tenantB, ids }) => {
    const w = await world(as, ids);
    const athleteId = w.session?.roster[0];
    test.skip(!w.session || !athleteId, "no coachable session with a roster");
    const body = incident(athleteId!, w.session!.id);
    await refused(
      as,
      ["guardian", "athlete", "finance", "medical"],
      (c) => c.post("/safety/incidents", body),
      "reportIncident",
      "report an incident",
      body,
    );
    must(
      await tenantB.post("/safety/incidents", body),
      [403, 404],
      "reportIncident",
      "tenantB",
      "tenant B reports on A's athlete",
      body,
      "isolation",
    );
    const coach = await as("coach");
    const made = must(
      await coach.post("/safety/incidents", body),
      "2xx",
      "reportIncident",
      "coach",
      "report",
    );
    const id = str(obj(made.json).id);
    must(
      await tenantB.get(`/safety/incidents/${id}`),
      [403, 404],
      "incident",
      "tenantB",
      "tenant B reads A's incident",
      undefined,
      "isolation",
    );
    must(
      await tenantB.put(`/safety/incidents/${id}/sign-off`, { agreed: true, comment: "x" }),
      [403, 404],
      "signOffIncident",
      "tenantB",
      "tenant B signs off A's incident",
      undefined,
      "isolation",
    );
    must(
      await tenantB.put(`/safety/incidents/${id}/rtp`),
      [403, 404],
      "advanceRtp",
      "tenantB",
      "tenant B advances A's plan",
      undefined,
      "isolation",
    );
    must(
      await tenantB.put(`/safety/incidents/${id}/clearance`, {
        clinician: "Dr X",
        reference: "REF-X",
      }),
      [403, 404],
      "recordRtpClearance",
      "tenantB",
      "tenant B clears A's plan",
      undefined,
      "isolation",
    );
    const bl = await tenantB.get("/safety/admin/incidents");
    expect(
      list(obj(bl.json).incidents).map((x) => x.id),
      "A's incident is not on B's board",
    ).not.toContain(id);
  });
});

// --- session stages ----------------------------------------------------------------------------

test.describe("safety: session stages", () => {
  test("coach marks arrivals; repeating a stage is a no-op; invalid stages are 4xx", async ({
    as,
    ids,
  }) => {
    const w = await world(as, ids);
    test.skip(!w.session?.roster[0], "no coachable session with a roster");
    const coach = await as("coach");
    const path = `/safety/sessions/${w.session!.id}/stage`;
    const view = must(
      await coach.get(`/safety/sessions/${w.session!.id}`),
      "2xx",
      "sessionSafety",
      "coach",
      "read session",
    );
    shape(view, "sessionSafety", "coach", {
      session: "object",
      ratio: "object",
      staff: "array",
      roster: "array",
      canStart: "boolean",
      started: "boolean",
      activeAlerts: "array",
    });
    // A child the seeded world (or the pickup tests) already released stays picked_up: stages
    // never go back, so take one still at the session.
    const athleteId = str(
      list(obj(view.json).roster).find((x) => str(x.stage) !== "picked_up")?.athleteId,
    );
    test.skip(!athleteId, "everyone on the roster has been picked up");

    const key = randomUUID();
    const a = must(
      await coach.post(
        path,
        { athleteIds: [athleteId], stage: "arrived" },
        { idempotencyKey: key },
      ),
      "2xx",
      "advanceSession",
      "coach",
      "arrived",
    );
    const mark = (res: ApiResponse) =>
      str(list(obj(res.json).roster).find((x) => x.athleteId === athleteId)?.stage);
    expect(["arrived", "checked_in", "running", "ended"]).toContain(mark(a));
    const b = must(
      await coach.post(path, { athleteIds: [athleteId], stage: "arrived" }),
      "2xx",
      "advanceSession",
      "coach",
      "arrived again",
    );
    expect(mark(b), "a repeated stage changes nothing").toBe(mark(a));

    must(
      await coach.post(path, { athleteIds: [athleteId], stage: "picked_up" }),
      "4xx",
      "advanceSession",
      "coach",
      "picked_up is the gate's, not a stage call",
    );
    must(
      await coach.post(path, { athleteIds: [athleteId], stage: "teleport" }),
      "4xx",
      "advanceSession",
      "coach",
      "unknown stage",
    );
    if (w.other && !w.session!.roster.includes(w.other))
      must(
        await coach.post(path, { athleteIds: [w.other], stage: "arrived" }),
        "4xx",
        "advanceSession",
        "coach",
        "athlete not on the roster",
      );
    must(
      await coach.post(path, { stage: "arrived" }),
      "4xx",
      "advanceSession",
      "coach",
      "missing athleteIds",
    );
    await refused(
      as,
      ["guardian", "athlete", "finance", "medical"],
      (c) => c.post(path, { athleteIds: [athleteId], stage: "arrived" }),
      "advanceSession",
      "advance a session",
    );
    // The desk records arrivals only; starting and ending is the coach's.
    must(
      await (await as("frontDesk")).post(path, { athleteIds: [athleteId], stage: "ended" }),
      [403, 404],
      "advanceSession",
      "frontDesk",
      "desk ends a session",
    );
  });

  test("a stranger's or foreign session id is a clean 4xx", async ({ as, tenantB, ids }) => {
    const w = await world(as, ids);
    test.skip(!w.session, "no session");
    must(
      await (await as("coach")).get("/safety/sessions/not-an-id"),
      "4xx",
      "sessionSafety",
      "coach",
      "bad event id",
    );
    must(
      await tenantB.get(`/safety/sessions/${w.session!.id}`),
      [403, 404],
      "sessionSafety",
      "tenantB",
      "tenant B reads A's session",
      undefined,
      "isolation",
    );
    must(
      await tenantB.post(`/safety/sessions/${w.session!.id}/stage`, {
        athleteIds: [],
        stage: "arrived",
      }),
      [403, 404],
      "advanceSession",
      "tenantB",
      "tenant B marks A's session",
      undefined,
      "isolation",
    );
    await refused(
      as,
      ["guardian", "athlete"],
      (c) => c.get(`/safety/sessions/${w.session!.id}`),
      "sessionSafety",
      "read a session",
    );
  });

  test("tracker: guardian reads their child's day, nobody else does", async ({ as, ids }) => {
    const w = await world(as, ids);
    test.skip(!w.adam, "no child");
    const r = must(
      await (await as("guardian")).get(`/safety/tracker/${w.adam}`),
      "2xx",
      "sessionTracker",
      "guardian",
      "tracker",
    );
    shape(
      r,
      "sessionTracker",
      "guardian",
      { athleteId: "string", athleteName: "string", stage: "string", steps: "array" },
      { ...obj(r.json), stage: obj(r.json).stage ?? "" },
    );
    await refused(
      as,
      ["coach", "owner", "frontDesk", "finance"],
      (c) => c.get(`/safety/tracker/${w.adam}`),
      "sessionTracker",
      "read a child's tracker",
    );
  });
});

// --- emergency broadcasts ----------------------------------------------------------------------

test.describe("safety: emergency broadcasts", () => {
  const send = (eventIds: string[], over: Rec = {}): Rec => ({
    kind: "weather",
    title: unique("storm"),
    message: "Training is paused because of lightning. Stay indoors until we confirm.",
    eventIds,
    cancelSessions: false,
    ...over,
  });

  test("lifecycle: send, read, list, acknowledge, close", async ({ as, ids }) => {
    const w = await world(as, ids);
    test.skip(!w.session, "no scheduled session in the next two days");
    const owner = await as("owner");
    const key = randomUUID();
    const body = send([w.session!.id]);
    const r = must(
      await owner.post("/safety/emergency-broadcasts", body, { idempotencyKey: key }),
      "2xx",
      "sendEmergencyBroadcast",
      "owner",
      "send",
      body,
    );
    shape(r, "sendEmergencyBroadcast", "owner", {
      id: "string",
      kind: "string",
      title: "string",
      message: "string",
      sentAt: "string",
      recipients: "array",
      rollCall: "object",
      sessions: "array",
    });
    const b = obj(r.json);
    expect(str(b.id)).toMatch(/^emb_/);
    expect(b.closedAt).toBeFalsy();
    expect(obj(b.rollCall).total).toBe(list(b.recipients).length);
    const replay = must(
      await owner.post("/safety/emergency-broadcasts", body, { idempotencyKey: key }),
      "2xx",
      "sendEmergencyBroadcast",
      "owner",
      "send replay",
    );
    expect(obj(replay.json).id, "same key, one broadcast").toBe(b.id);

    const got = must(
      await owner.get(`/safety/emergency-broadcasts/${b.id}`),
      "2xx",
      "emergencyBroadcast",
      "owner",
      "get",
    );
    expect(obj(got.json).title).toBe(body.title);
    const all = await owner.get("/safety/emergency-broadcasts");
    expect(
      list(obj(all.json).broadcasts).filter((x) => x.id === b.id),
      "listed once",
    ).toHaveLength(1);
    must(
      await (await as("coach")).get(`/safety/emergency-broadcasts/${b.id}`),
      "2xx",
      "emergencyBroadcast",
      "coach",
      "coach reads the roll-call",
    );
    await refused(
      as,
      ["guardian", "athlete"],
      (c) => c.get(`/safety/emergency-broadcasts/${b.id}`),
      "emergencyBroadcast",
      "read a roll-call",
    );

    // A recipient guardian acknowledges; need_help can replace safe.
    const g = await as("guardian");
    const mine = list(obj((await g.get("/safety/alerts/mine")).json).alerts).find(
      (x) => x.id === b.id,
    );
    if (mine) {
      must(
        await g.put(`/safety/alerts/${b.id}/ack`, { status: "maybe" }),
        "4xx",
        "acknowledgeEmergency",
        "guardian",
        "invalid ack status",
      );
      const ack = must(
        await g.put(`/safety/alerts/${b.id}/ack`, { status: "safe", note: "all good" }),
        "2xx",
        "acknowledgeEmergency",
        "guardian",
        "ack safe",
      );
      expect(obj(obj(ack.json).myAck).status).toBe("safe");
      const help = must(
        await g.put(`/safety/alerts/${b.id}/ack`, { status: "need_help" }),
        "2xx",
        "acknowledgeEmergency",
        "guardian",
        "change to need_help",
      );
      expect(obj(obj(help.json).myAck).status).toBe("need_help");
    }
    // Non-recipients cannot acknowledge.
    must(
      await (await as("athlete")).put(`/safety/alerts/${b.id}/ack`, { status: "safe" }),
      404,
      "acknowledgeEmergency",
      "athlete",
      "non-recipient ack",
    );

    await refused(
      as,
      notIn(MANAGE),
      (c) => c.put(`/safety/emergency-broadcasts/${b.id}/close`),
      "closeEmergencyBroadcast",
      "close a broadcast",
    );
    const closed = must(
      await owner.put(`/safety/emergency-broadcasts/${b.id}/close`),
      "2xx",
      "closeEmergencyBroadcast",
      "owner",
      "close",
    );
    expect(obj(closed.json).closedAt).toBeTruthy();
    const closedAt = obj(closed.json).closedAt;
    const twice = must(
      await owner.put(`/safety/emergency-broadcasts/${b.id}/close`),
      "2xx",
      "closeEmergencyBroadcast",
      "owner",
      "close again",
    );
    expect(obj(twice.json).closedAt, "closing twice keeps the first time").toBe(closedAt);
    if (mine)
      must(
        await g.put(`/safety/alerts/${b.id}/ack`, { status: "safe" }),
        412,
        "acknowledgeEmergency",
        "guardian",
        "ack a closed alert",
      );
  });

  test("validation", async ({ as, ids }) => {
    const w = await world(as, ids);
    test.skip(!w.session, "no scheduled session");
    const owner = await as("owner");
    const ev = [w.session!.id];
    const bad: [string, Rec][] = [
      ["unknown kind", send(ev, { kind: "zombies" })],
      ["title too short", send(ev, { title: "no" })],
      ["message too short", send(ev, { message: "short" })],
      ["message over 500 characters", send(ev, { message: "m".repeat(501) })],
      ["no sessions", send([])],
      ["malformed session id", send(["nope"])],
    ];
    for (const [what, b] of bad)
      must(
        await owner.post("/safety/emergency-broadcasts", b),
        "4xx",
        "sendEmergencyBroadcast",
        "owner",
        what,
        b,
      );
    must(
      await owner.post("/safety/emergency-broadcasts", { kind: "weather" }),
      "4xx",
      "sendEmergencyBroadcast",
      "owner",
      "missing fields",
    );
    must(
      await owner.get("/safety/emergency-broadcasts/not-an-id"),
      "4xx",
      "emergencyBroadcast",
      "owner",
      "bad id",
    );
  });

  test("who may send, who may read, tenant isolation", async ({ as, tenantB, ids }) => {
    const w = await world(as, ids);
    test.skip(!w.session, "no scheduled session");
    const b = send([w.session!.id]);
    await refused(
      as,
      notIn(MANAGE),
      (c) => c.post("/safety/emergency-broadcasts", b),
      "sendEmergencyBroadcast",
      "send an emergency broadcast",
      b,
    );
    for (const p of CONSOLE)
      must(
        await (await as(p)).get("/safety/emergency-candidates"),
        "2xx",
        "emergencyCandidates",
        p,
        "candidates",
      );
    await refused(
      as,
      ["guardian", "athlete"],
      (c) => c.get("/safety/emergency-broadcasts"),
      "emergencyBroadcasts",
      "list broadcasts",
    );
    must(
      await tenantB.post("/safety/emergency-broadcasts", b),
      (s) => s >= 400 && s < 500,
      "sendEmergencyBroadcast",
      "tenantB",
      "tenant B targets A's session",
      b,
      "isolation",
    );
    const cand = await tenantB.get("/safety/emergency-candidates");
    expect(
      list(obj(cand.json).candidates).map((c) => obj(c.session).id),
      "A's sessions are not B's candidates",
    ).not.toContain(w.session!.id);
  });
});

// --- safeguarding cases ------------------------------------------------------------------------

test.describe("safety: safeguarding cases", () => {
  const concern = (athleteId: string, over: Rec = {}): Rec => ({
    athleteId,
    category: "welfare",
    severity: "low",
    summary: `e2e concern ${randomUUID().slice(0, 8)}: seemed withdrawn and tired at training.`,
    ...over,
  });

  test("raise, triage, investigate, close, reopen; the DSL rota alone reads it", async ({
    as,
    ids,
  }) => {
    const w = await world(as, ids);
    test.skip(!w.adam, "no child");
    const g = await as("guardian");
    const key = randomUUID();
    const body = concern(w.adam!);
    const raised = must(
      await g.post("/safety/concerns", body, { idempotencyKey: key }),
      "2xx",
      "raiseConcern",
      "guardian",
      "raise",
      body,
    );
    shape(raised, "raiseConcern", "guardian", { reference: "string", routedTo: "string" });
    const ref = str(obj(raised.json).reference);
    expect(ref).toMatch(/^SG-\d{4}-\d+$/);
    const replay = must(
      await g.post("/safety/concerns", body, { idempotencyKey: key }),
      "2xx",
      "raiseConcern",
      "guardian",
      "raise replay",
    );
    expect(obj(replay.json).reference, "same key, one case").toBe(ref);

    // The raiser cannot read it back.
    must(
      await g.get("/safety/safeguarding/cases"),
      [403, 404],
      "safeguardingCases",
      "guardian",
      "raiser reads the log",
    );
    const gAccess = await g.get(`/safety/access-log/${w.adam}`);
    expect(
      JSON.stringify(gAccess.json),
      "safeguarding reads are hidden from the family's access log",
    ).not.toContain("safeguarding_case");

    const owner = await as("owner");
    const q = must(
      await owner.get("/safety/safeguarding/cases"),
      "2xx",
      "safeguardingCases",
      "owner",
      "DSL reads the queue",
    );
    shape(q, "safeguardingCases", "owner", { queue: "array", closed: "array", dslNames: "array" });
    const row = [...list(obj(q.json).queue), ...list(obj(q.json).closed)].find(
      (c) => c.reference === ref,
    );
    expect(row, "the new case is in the DSL queue").toBeTruthy();
    const id = str(row?.id);
    const path = `/safety/safeguarding/cases/${id}`;

    const d0 = must(await owner.get(path), "2xx", "safeguardingCase", "owner", "open the case");
    shape(d0, "safeguardingCase", "owner", {
      summary: "string",
      notes: "array",
      readers: "array",
      allowedTransitions: "array",
      status: "string",
    });
    expect(obj(d0.json).status).toBe("new");
    expect(obj(d0.json).allowedTransitions).toEqual(expect.arrayContaining(["triage"]));

    const patch = (b: Rec) => owner.patch(path, b);
    must(
      await patch({ status: "closed", note: "Closing this one straight away." }),
      412,
      "updateSafeguardingCase",
      "owner",
      "new -> closed is not allowed",
    );
    must(
      await patch({ status: "bogus", note: "x" }),
      412,
      "updateSafeguardingCase",
      "owner",
      "unknown status",
    );
    must(await patch({ note: "" }), "4xx", "updateSafeguardingCase", "owner", "empty update");
    const t = must(
      await patch({ status: "triage", note: "Reviewed by the DSL." }),
      "2xx",
      "updateSafeguardingCase",
      "owner",
      "-> triage",
    );
    expect(obj(t.json).status).toBe("triage");
    must(
      await patch({ status: "closed", note: "short" }),
      412,
      "updateSafeguardingCase",
      "owner",
      "closing needs an outcome note",
    );
    must(
      await patch({ status: "investigating", note: "Gathering more information." }),
      "2xx",
      "updateSafeguardingCase",
      "owner",
      "-> investigating",
    );
    const c = must(
      await patch({ status: "closed", note: "No further action; family spoken to." }),
      "2xx",
      "updateSafeguardingCase",
      "owner",
      "-> closed",
    );
    expect(obj(c.json).status).toBe("closed");
    expect(list(obj(c.json).notes).length, "notes are append-only").toBeGreaterThanOrEqual(3);
    const re = must(
      await patch({ status: "investigating", note: "Reopened after new information." }),
      "2xx",
      "updateSafeguardingCase",
      "owner",
      "reopen",
    );
    expect(obj(re.json).status).toBe("investigating");
    must(
      await patch({ status: "closed", note: "Resolved; closing the reopened case." }),
      "2xx",
      "updateSafeguardingCase",
      "owner",
      "close again",
    );

    // Sharing a case widens it: DSL rota only. Huda is on the rota and can read it.
    must(
      await patch({ note: "Adding a reader.", addReader: "usr_00000000000000000000000000" }),
      noServerError,
      "updateSafeguardingCase",
      "owner",
      "add an unknown reader",
    );
    const huda = await as("branchManager");
    must(
      await huda.get(path),
      "2xx",
      "safeguardingCase",
      "branchManager",
      "second DSL reads the case",
    );
  });

  test("owner-style roles without a DSL grant cannot open the log or a case", async ({
    as,
    ids,
  }) => {
    const w = await world(as, ids);
    test.skip(!w.adam, "no child");
    const raised = must(
      await (await as("guardian")).post("/safety/concerns", concern(w.adam!)),
      "2xx",
      "raiseConcern",
      "guardian",
      "raise",
    );
    const ref = str(obj(raised.json).reference);
    const q = await (await as("owner")).get("/safety/safeguarding/cases");
    const id = str(list(obj(q.json).queue).find((c) => c.reference === ref)?.id);
    test.skip(!id, "case not visible to the DSL");
    const noDsl = ["admin", "finance", "coach", "frontDesk", "medical", "athlete"] as PersonaKey[];
    await refused(
      as,
      noDsl,
      (c) => c.get("/safety/safeguarding/cases"),
      "safeguardingCases",
      "open the case log",
    );
    await refused(
      as,
      noDsl,
      (c) => c.get(`/safety/safeguarding/cases/${id}`),
      "safeguardingCase",
      "open a case",
    );
    await refused(
      as,
      noDsl,
      (c) => c.patch(`/safety/safeguarding/cases/${id}`, { note: "I should not be able to" }),
      "updateSafeguardingCase",
      "update a case",
    );
  });

  test("concern validation and who may raise one", async ({ as, tenantB, ids }) => {
    const w = await world(as, ids);
    test.skip(!w.adam, "no child");
    const g = await as("guardian");
    const bad: [string, Rec][] = [
      ["unknown category", { category: "gossip" }],
      ["unknown severity", { severity: "apocalyptic" }],
      ["summary too short", { summary: "bad" }],
    ];
    for (const [what, over] of bad)
      must(
        await g.post("/safety/concerns", concern(w.adam!, over)),
        "4xx",
        "raiseConcern",
        "guardian",
        what,
        over,
      );
    must(
      await g.post("/safety/concerns", { athleteId: w.adam }),
      "4xx",
      "raiseConcern",
      "guardian",
      "missing fields",
    );
    must(
      await g.post("/safety/concerns", concern("not-an-id")),
      "4xx",
      "raiseConcern",
      "guardian",
      "bad athlete id",
    );
    must(
      await g.post("/safety/concerns", concern(w.adam!, { summary: "x".repeat(200000) })),
      noServerError,
      "raiseConcern",
      "guardian",
      "oversize summary",
    );
    if (w.other)
      must(
        await g.post("/safety/concerns", concern(w.other)),
        404,
        "raiseConcern",
        "guardian",
        "a child that is not theirs",
      );
    must(
      await tenantB.post("/safety/concerns", concern(w.adam!)),
      [403, 404],
      "raiseConcern",
      "tenantB",
      "tenant B raises on A's athlete",
      undefined,
      "isolation",
    );
  });

  test("tenant B cannot reach tenant A's cases", async ({ as, tenantB, ids }) => {
    const w = await world(as, ids);
    test.skip(!w.adam, "no child");
    await (await as("guardian")).post("/safety/concerns", concern(w.adam!));
    const q = await (await as("owner")).get("/safety/safeguarding/cases");
    const row = list(obj(q.json).queue)[0];
    test.skip(!row, "no case");
    must(
      await tenantB.get(`/safety/safeguarding/cases/${row!.id}`),
      [403, 404],
      "safeguardingCase",
      "tenantB",
      "tenant B opens A's case",
      undefined,
      "isolation",
    );
    must(
      await tenantB.patch(`/safety/safeguarding/cases/${row!.id}`, { note: "tenant B note" }),
      [403, 404],
      "updateSafeguardingCase",
      "tenantB",
      "tenant B updates A's case",
      undefined,
      "isolation",
    );
    const bq = await tenantB.get("/safety/safeguarding/cases");
    expect(
      [...list(obj(bq.json).queue), ...list(obj(bq.json).closed)].map((c) => c.id),
      "A's cases are not in B's log",
    ).not.toContain(row!.id);
  });
});

// --- credentials, settings, access log ---------------------------------------------------------

test.describe("safety: credentials", () => {
  const cred = (staffId: string, over: Rec = {}): Rec => ({
    staffId,
    kind: "safeguarding_training", // not a required credential, so it cannot block a coach
    issuer: "E2E Training Ltd",
    referenceLast4: "AB12",
    issuedOn: "2026-01-01",
    expiresOn: "2028-01-01",
    ...over,
  });

  test("board is for console roles; saving needs safety.manage and valid input", async ({
    as,
    tenantB,
  }) => {
    for (const p of CONSOLE) {
      const r = must(
        await (await as(p)).get("/safety/credentials"),
        "2xx",
        "credentialBoard",
        p,
        "board",
      );
      shape(r, "credentialBoard", p, { rows: "array", counts: "object", kinds: "array" });
    }
    await refused(
      as,
      ["guardian", "athlete"],
      (c) => c.get("/safety/credentials"),
      "credentialBoard",
      "credential board",
    );
    const owner = await as("owner");
    const rows = list(obj((await owner.get("/safety/credentials")).json).rows);
    const staffId = str(rows[0]?.staffId);
    test.skip(!staffId, "no staff in the seed");

    const saved = must(
      await owner.post("/safety/credentials", cred(staffId)),
      "2xx",
      "saveCredential",
      "owner",
      "save",
    );
    shape(saved, "saveCredential", "owner", {
      staffId: "string",
      name: "string",
      verified: "boolean",
      credentials: "array",
    });
    expect(
      list(obj(saved.json).credentials).some(
        (c) => c.kind === "safeguarding_training" && c.issuer === "E2E Training Ltd",
      ),
    ).toBe(true);

    const bad: [string, Rec][] = [
      ["unknown kind", { kind: "wizardry" }],
      ["expiry before issue", { expiresOn: "2025-01-01" }],
      ["bad date", { issuedOn: "01/01/2026" }],
      ["reference longer than 4", { referenceLast4: "ABCDE" }],
      ["empty issuer", { issuer: "  " }],
    ];
    for (const [what, over] of bad)
      must(
        await owner.post("/safety/credentials", cred(staffId, over)),
        "4xx",
        "saveCredential",
        "owner",
        what,
        over,
      );
    must(
      await owner.post("/safety/credentials", { staffId }),
      "4xx",
      "saveCredential",
      "owner",
      "missing fields",
    );
    must(
      await owner.post("/safety/credentials", cred("nope")),
      "4xx",
      "saveCredential",
      "owner",
      "bad staff id",
    );
    await refused(
      as,
      notIn(MANAGE),
      (c) => c.post("/safety/credentials", cred(staffId)),
      "saveCredential",
      "save a credential",
    );
    must(
      await tenantB.post("/safety/credentials", cred(staffId)),
      [403, 404],
      "saveCredential",
      "tenantB",
      "tenant B writes A's staff",
      undefined,
      "isolation",
    );
    const b = await tenantB.get("/safety/credentials");
    expect(
      list(obj(b.json).rows).map((r) => r.staffId),
      "A's staff are not on B's board",
    ).not.toContain(staffId);
  });
});

test.describe("safety: settings", () => {
  // One pickup policy per academy: the round-trip test's writes raced the "A untouched by B"
  // read, so these run one at a time.
  test.describe.configure({ mode: "serial" });
  test("read by console roles; policy validation; round-trip and restore", async ({ as }) => {
    for (const p of CONSOLE) {
      const r = must(
        await (await as(p)).get("/safety/settings"),
        "2xx",
        "safetySettings",
        p,
        "read",
      );
      shape(r, "safetySettings", p, {
        ratioRules: "array",
        pickupPolicy: "object",
        autonomy: "array",
        dslNames: "array",
      });
    }
    await refused(
      as,
      ["guardian", "athlete"],
      (c) => c.get("/safety/settings"),
      "safetySettings",
      "read settings",
    );

    const owner = await as("owner");
    const cur = obj((await owner.get("/safety/settings")).json);
    const policy = obj(cur.pickupPolicy);
    const ttl = Number(policy.codeTtlMinutes);
    for (const [what, v] of [
      ["below 15", 14],
      ["above 24h", 1441],
      ["fractional", 30.5],
    ] as const)
      must(
        await owner.put("/safety/settings/pickup", { policy: { ...policy, codeTtlMinutes: v } }),
        "4xx",
        "savePickupPolicy",
        "owner",
        `ttl ${what}`,
      );
    must(
      await owner.put("/safety/settings/pickup", { policy: { ...policy, alertUserId: "nope" } }),
      "4xx",
      "savePickupPolicy",
      "owner",
      "bad alert user id",
    );
    must(
      await owner.put("/safety/settings/pickup", {}),
      "4xx",
      "savePickupPolicy",
      "owner",
      "missing policy",
    );

    const next = ttl === 90 ? 120 : 90;
    try {
      const r = must(
        await owner.put("/safety/settings/pickup", { policy: { ...policy, codeTtlMinutes: next } }),
        "2xx",
        "savePickupPolicy",
        "owner",
        "change ttl",
      );
      expect(obj(obj(r.json).pickupPolicy).codeTtlMinutes).toBe(next);
      expect(
        obj(obj((await owner.get("/safety/settings")).json).pickupPolicy).codeTtlMinutes,
        "persisted",
      ).toBe(next);
    } finally {
      await owner.put("/safety/settings/pickup", { policy });
    }

    const rules = list(cur.ratioRules);
    must(
      await owner.put("/safety/settings/ratio", { rules: [] }),
      "4xx",
      "saveRatioRules",
      "owner",
      "no rules",
    );
    must(
      await owner.put("/safety/settings/ratio", {
        rules: rules.map((r) => ({ ...r, underAge: null })),
      }),
      "4xx",
      "saveRatioRules",
      "owner",
      "two oldest-age rules",
    );
    must(
      await owner.put("/safety/settings/ratio", {
        rules: rules.map((r, i) => (i === 0 ? { ...r, athletesPerStaff: 0 } : r)),
      }),
      "4xx",
      "saveRatioRules",
      "owner",
      "zero athletes per staff",
    );
    must(
      await owner.put("/safety/settings/ratio", {
        rules: rules.map((r, i) => (i === 0 ? { ...r, minStaff: 9 } : r)),
      }),
      "4xx",
      "saveRatioRules",
      "owner",
      "min staff 9",
    );
    if (rules.length)
      must(
        await owner.put("/safety/settings/ratio", { rules }),
        "2xx",
        "saveRatioRules",
        "owner",
        "re-save current rules",
      );

    must(
      await owner.put("/safety/settings/autonomy", { policy: { region: "", bands: [] } }),
      noServerError,
      "saveAutonomyPolicy",
      "owner",
      "empty autonomy policy",
    );
    must(
      await owner.put("/safety/settings/autonomy", {}),
      "4xx",
      "saveAutonomyPolicy",
      "owner",
      "missing policy",
    );
  });

  test("changing settings needs safety.manage; tenant B's settings are its own", async ({
    as,
    tenantB,
  }) => {
    const policy = obj(obj((await (await as("owner")).get("/safety/settings")).json).pickupPolicy);
    await refused(
      as,
      notIn(MANAGE),
      (c) => c.put("/safety/settings/pickup", { policy }),
      "savePickupPolicy",
      "change pickup policy",
    );
    await refused(
      as,
      notIn(MANAGE),
      (c) => c.put("/safety/settings/ratio", { rules: [] }),
      "saveRatioRules",
      "change ratio rules",
    );
    await refused(
      as,
      notIn(MANAGE),
      (c) => c.put("/safety/settings/autonomy", { policy: { region: "x", bands: [] } }),
      "saveAutonomyPolicy",
      "change autonomy",
    );
    // A client-sent tenant id is ignored: B's write lands in B only, A's value is untouched.
    const before = obj(obj((await (await as("owner")).get("/safety/settings")).json).pickupPolicy);
    const r = await tenantB.put("/safety/settings/pickup", {
      policy: { ...policy, codeTtlMinutes: 61 },
      tenantId: "ten_x",
    } as never);
    must(r, noServerError, "savePickupPolicy", "tenantB", "B changes its own policy");
    const after = obj(obj((await (await as("owner")).get("/safety/settings")).json).pickupPolicy);
    expect(after.codeTtlMinutes, "A's policy untouched by B").toBe(before.codeTtlMinutes);
    await tenantB.put("/safety/settings/pickup", { policy: { ...policy, codeTtlMinutes: 240 } });
  });
});

test.describe("safety: access log", () => {
  test("guardian sees who viewed their child; console log is console-only", async ({ as, ids }) => {
    const w = await world(as, ids);
    test.skip(!w.adam, "no child");
    const r = must(
      await (await as("guardian")).get(`/safety/access-log/${w.adam}`),
      "2xx",
      "accessLog",
      "guardian",
      "family access log",
    );
    shape(r, "accessLog", "guardian", {
      athleteId: "string",
      athleteName: "string",
      entries: "array",
      summary: "array",
    });
    for (const p of CONSOLE)
      must(
        await (await as(p)).get("/safety/admin/access-log"),
        "2xx",
        "adminAccessLog",
        p,
        "console log",
      );
    await refused(
      as,
      ["guardian", "athlete"],
      (c) => c.get("/safety/admin/access-log"),
      "adminAccessLog",
      "console access log",
    );
    must(
      await (
        await as("owner")
      ).get("/safety/admin/access-log", { query: { athleteId: w.adam!, resource: "incident" } }),
      "2xx",
      "adminAccessLog",
      "owner",
      "filtered log",
    );
    must(
      await (
        await as("owner")
      ).get("/safety/admin/access-log", { query: { athleteId: "not-an-id" } }),
      noServerError,
      "adminAccessLog",
      "owner",
      "bad athlete filter",
    );
  });

  test("family and staff summary endpoints", async ({ as }) => {
    const g = await as("guardian");
    const fam = must(
      await g.get("/safety/family"),
      "2xx",
      "familySafety",
      "guardian",
      "family overview",
    );
    shape(fam, "familySafety", "guardian", { children: "array", openAlerts: "number" });
    for (const k of list(obj(fam.json).children))
      shape(
        fam,
        "familySafety",
        "guardian",
        {
          athleteId: "string",
          name: "string",
          age: "number",
          liveCodes: "number",
          incidentsAwaitingSignOff: "number",
          inTeamPhotos: "boolean",
        },
        k,
      );
    const mine = must(
      await g.get("/safety/alerts/mine"),
      "2xx",
      "myEmergencyAlerts",
      "guardian",
      "my alerts",
    );
    shape(mine, "myEmergencyAlerts", "guardian", { alerts: "array" });
    for (const p of ALL)
      must(
        await (await as(p)).get("/safety/family"),
        "2xx",
        "familySafety",
        p,
        "family overview never errors",
      );
  });
});
