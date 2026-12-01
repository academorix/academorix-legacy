import { randomUUID } from "node:crypto";

import { asRecord, type ApiClient, type ApiResponse } from "../support/api-client";
import { Cleanup, unique } from "../support/create";
import { record, type Severity } from "../support/findings";
import { expect, test } from "../support/fixtures";
import type { PersonaKey } from "../support/personas";

const SVC = "medical";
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

/*
 * Medical scenarios (services/academorix/care/medical, own database; special category data).
 *   medical.profile.read / edit / clearance.manage   medical staff only (noor): restricted keys,
 *                                                     "*" never reaches them, so owner/admin see no profile
 *   medical.status.read                              owner admin branchManager medical + coaches on own teams
 *   guardian                                         reads and edits their own child's card
 *   coach                                            card only inside the 30-minute session window
 * Data is discovered through the API (guardian's children via /safety/family, roster via
 * /medical/roster) and every change a test makes is restored or resolved in cleanup.
 */
const sentinel = (topic: string): string =>
  `sentinel-${topic}-${randomUUID().slice(0, 8)}-never-printed`;

interface World {
  kids: string[];
  /** The guardian's first child. */
  adam: string | undefined;
  /** An athlete that is not the guardian's. */
  other: string | undefined;
  /** A team id from the seed. */
  team: string | undefined;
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
    const roster = await (await as("medical")).get("/medical/roster");
    const other = list(obj(roster.json).rows)
      .map((r) => str(r.athleteId))
      .find((x) => x && !kids.includes(x));
    return { kids, adam: kids[0], other, team: (ids.tea ?? [])[0] };
  })();
  return worldP;
}

const contact = (over: Rec = {}): Rec => ({
  name: "E2E Contact",
  relationship: "aunt",
  phone: "+971 55 000 1111",
  ...over,
});
const cardBody = (over: Rec = {}): Rec => ({
  allergies: [{ name: "Peanuts", severity: "severe", action: "Use the auto-injector, call 999" }],
  conditions: [{ name: "Asthma", notes: "Reliever inhaler in kit bag" }],
  medications: ["Salbutamol"],
  emergencyContacts: [contact()],
  bloodType: "O+",
  // A save names the version its form loaded; the cases that must succeed pass the real one.
  expectedVersion: 0,
  ...over,
});

test.describe("medical: roster and team status", () => {
  test("who sees the roster, and what clinical detail it carries", async ({ as }) => {
    const med = must(
      await (await as("medical")).get("/medical/roster"),
      "2xx",
      "medicalRoster",
      "medical",
      "roster",
    );
    shape(med, "medicalRoster", "medical", {
      rows: "array",
      counts: "object",
      clinical: "boolean",
    });
    expect(obj(med.json).clinical, "medical staff see the clinical columns").toBe(true);
    const counts = obj(obj(med.json).counts);
    for (const k of ["injured", "cleared", "clearanceExpired", "noClearance"])
      expect(typeof counts[k], `counts.${k}`).toBe("number");
    for (const row of list(obj(med.json).rows))
      shape(
        med,
        "medicalRoster",
        "medical",
        {
          athleteId: "string",
          name: "string",
          clearance: "string",
          status: "object",
          openInjuries: "number",
        },
        row,
      );

    for (const p of ["owner", "admin", "branchManager"] as PersonaKey[]) {
      const r = must(
        await (await as(p)).get("/medical/roster"),
        "2xx",
        "medicalRoster",
        p,
        "status-level roster",
      );
      expect(obj(r.json).clinical, `${p} must not see clinical columns`).toBe(false);
      for (const row of list(obj(r.json).rows)) {
        expect(row.immunisationsDue ?? null, `${p}: immunisationsDue is clinical`).toBeNull();
        expect(row.severeAllergy ?? null, `${p}: severeAllergy is clinical`).toBeNull();
      }
    }
    // A coach sees only the teams they coach (or is refused when they coach none).
    const coach = await (await as("coach")).get("/medical/roster");
    must(coach, (s) => s === 200 || s === 403, "medicalRoster", "coach", "coach roster");
    if (coach.ok)
      expect(list(obj(coach.json).rows).length).toBeLessThanOrEqual(
        list(obj(med.json).rows).length,
      );
    await refused(
      as,
      ["finance", "frontDesk", "guardian", "athlete"],
      (c) => c.get("/medical/roster"),
      "medicalRoster",
      "read the medical roster",
    );
  });

  test("roster filters narrow the result", async ({ as, ids }) => {
    const w = await world(as, ids);
    const med = await as("medical");
    const all = list(obj((await med.get("/medical/roster")).json).rows);
    test.skip(!all.length, "empty roster");
    const needle = str(all[0]?.name).split(" ")[0]!.slice(0, 3).toLowerCase();
    const hit = must(
      await med.get("/medical/roster", { query: { q: needle } }),
      "2xx",
      "medicalRoster",
      "medical",
      "name filter",
    );
    const rows = list(obj(hit.json).rows);
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) expect(str(r.name).toLowerCase()).toContain(needle);
    const none = await med.get("/medical/roster", { query: { q: "zzz-no-such-athlete-zzz" } });
    expect(list(obj(none.json).rows)).toHaveLength(0);
    if (w.team)
      must(
        await med.get("/medical/roster", { query: { teamId: w.team } }),
        "2xx",
        "medicalRoster",
        "medical",
        "team filter",
      );
    must(
      await med.get("/medical/roster", { query: { teamId: "not-an-id" } }),
      noServerError,
      "medicalRoster",
      "medical",
      "bad team id",
    );
  });

  test("team status: status words for staff, nothing for families, nothing across tenants", async ({
    as,
    tenantB,
    ids,
  }) => {
    const w = await world(as, ids);
    test.skip(!w.team, "no team id harvested");
    for (const p of ["owner", "admin", "branchManager", "medical"] as PersonaKey[]) {
      const r = must(
        await (await as(p)).get(`/medical/teams/${w.team}/status`),
        "2xx",
        "teamMedicalStatus",
        p,
        "team status",
      );
      shape(r, "teamMedicalStatus", p, { athletes: "array" });
      for (const a of list(obj(r.json).athletes))
        shape(
          r,
          "teamMedicalStatus",
          p,
          { athleteId: "string", name: "string", status: "object", clearance: "string" },
          a,
        );
    }
    await refused(
      as,
      ["guardian", "athlete", "finance", "frontDesk"],
      (c) => c.get(`/medical/teams/${w.team}/status`),
      "teamMedicalStatus",
      "read team status",
    );
    must(
      await (await as("owner")).get("/medical/teams/not-an-id/status"),
      "4xx",
      "teamMedicalStatus",
      "owner",
      "bad team id",
    );
    must(
      await tenantB.get(`/medical/teams/${w.team}/status`),
      [403, 404],
      "teamMedicalStatus",
      "tenantB",
      "tenant B reads A's team",
      undefined,
      "isolation",
    );
  });
});

test.describe("medical: the card", () => {
  let cleanup: Cleanup;
  test.beforeEach(() => {
    cleanup = new Cleanup();
  });
  test.afterEach(async () => {
    await cleanup.run();
  });

  test("guardian reads, updates and re-reads the card; staff reads stay off the card for owner/admin", async ({
    as,
    ids,
  }) => {
    const w = await world(as, ids);
    test.skip(!w.adam, "no child");
    const g = await as("guardian");
    const path = `/medical/cards/${w.adam}`;
    const r0 = must(await g.get(path), "2xx", "medicalCard", "guardian", "read card");
    shape(r0, "medicalCard", "guardian", {
      athleteId: "string",
      athleteName: "string",
      access: "object",
      canEdit: "boolean",
    });
    expect(obj(obj(r0.json).access).allowed).toBe(true);
    expect(obj(r0.json).canEdit).toBe(true);
    const original = obj(obj(r0.json).card);
    if (original.emergencyContacts && list(original.emergencyContacts).length)
      cleanup.add("restore card", async () =>
        g.put(path, {
          allergies: original.allergies,
          conditions: original.conditions,
          medications: original.medications,
          emergencyContacts: original.emergencyContacts,
          bloodType: original.bloodType ?? "",
          expectedVersion: Number(obj(obj((await g.get(path)).json).card).version ?? 0),
        }),
      );

    const note = sentinel("allergy");
    const body = cardBody({
      allergies: [{ name: note, severity: "anaphylaxis", action: "Adrenaline, call 999" }],
      bloodType: "AB-",
      expectedVersion: Number(original.version ?? 0),
    });
    const key = randomUUID();
    const put = must(
      await g.put(path, body, { idempotencyKey: key }),
      "2xx",
      "updateMedicalCard",
      "guardian",
      "update",
      body,
    );
    const card = obj(obj(put.json).card);
    expect(list(card.allergies).map((a) => a.name)).toContain(note);
    expect(card.bloodType).toBe("AB-");
    const replay = must(
      await g.put(path, body, { idempotencyKey: key }),
      "2xx",
      "updateMedicalCard",
      "guardian",
      "update replay",
    );
    expect(obj(obj(replay.json).card).updatedAt, "a replay does not re-write the card").toBe(
      card.updatedAt,
    );
    // A second form that loaded the card before this save is refused, not merged over it.
    must(
      await g.put(path, { ...body, medications: ["Stale form"] }),
      [409],
      "updateMedicalCard",
      "guardian",
      "save from a stale form",
    );
    const again = await g.get(path);
    expect(list(obj(obj(again.json).card).allergies).map((a) => a.name)).toContain(note);

    // The medical team sees the change; owner/admin never hold a restricted key.
    const med = must(
      await (await as("medical")).get(path),
      "2xx",
      "medicalCard",
      "medical",
      "medical staff read the card",
    );
    expect(list(obj(obj(med.json).card).allergies).map((a) => a.name)).toContain(note);
    for (const p of ["owner", "admin", "frontDesk", "finance", "athlete"] as PersonaKey[]) {
      const r = await (await as(p)).get(path);
      must(
        r,
        (s) => s === 403 || s === 404 || s === 200,
        "medicalCard",
        p,
        "card for a non-clinical role",
      );
      if (r.ok) {
        expect(obj(r.json).card, `${p} must not receive the card`).toBeNull();
        expect(JSON.stringify(r.json), `${p}: the allergy text must not leak`).not.toContain(note);
      }
    }
  });

  test("a coach outside a session window never gets the card; card is null whenever access is denied", async ({
    as,
    ids,
  }) => {
    const w = await world(as, ids);
    test.skip(!w.adam, "no child");
    const r = await (await as("coach")).get(`/medical/cards/${w.adam}`);
    must(r, (s) => s === 200 || s === 404, "medicalCard", "coach", "coach card read");
    if (r.ok) {
      const access = obj(obj(r.json).access);
      if (access.allowed !== true) {
        expect(obj(r.json).card, "no access, no card").toBeNull();
        expect(typeof access.reason).toBe("string");
      } else expect(obj(access.window), "coach access is time-boxed").toBeTruthy();
    }
  });

  test("card validation", async ({ as, ids }) => {
    const w = await world(as, ids);
    test.skip(!w.adam, "no child");
    const g = await as("guardian");
    const p = `/medical/cards/${w.adam}`;
    const bad: [string, Rec][] = [
      ["no emergency contact", { emergencyContacts: [] }],
      ["contact name too short", { emergencyContacts: [contact({ name: "A" })] }],
      ["contact phone too short", { emergencyContacts: [contact({ phone: "123" })] }],
      [
        "severe allergy without an action",
        { allergies: [{ name: "Nuts", severity: "severe", action: "" }] },
      ],
      ["unknown severity", { allergies: [{ name: "Nuts", severity: "extreme", action: "x" }] }],
      ["unnamed allergy", { allergies: [{ name: " ", severity: "mild", action: "" }] }],
      ["unnamed condition", { conditions: [{ name: "", notes: "x" }] }],
    ];
    for (const [what, over] of bad)
      must(await g.put(p, cardBody(over)), "4xx", "updateMedicalCard", "guardian", what, over);
    must(
      await g.put(p, { allergies: [] }),
      "4xx",
      "updateMedicalCard",
      "guardian",
      "missing fields",
    );
    must(
      await g.put(p, cardBody({ allergies: "peanuts" })),
      "4xx",
      "updateMedicalCard",
      "guardian",
      "wrong types",
    );
    must(
      await g.put("/medical/cards/not-an-id", cardBody()),
      "4xx",
      "updateMedicalCard",
      "guardian",
      "bad athlete id",
    );
    must(
      await g.put(p, cardBody({ medications: ["m".repeat(100000)] })),
      noServerError,
      "updateMedicalCard",
      "guardian",
      "oversize medication",
    );
  });

  test("only the child's guardian edits the card; no other family or tenant reads it", async ({
    as,
    tenantB,
    ids,
  }) => {
    const w = await world(as, ids);
    test.skip(!w.adam, "no child");
    const p = `/medical/cards/${w.adam}`;
    await refused(
      as,
      notIn(["guardian"]),
      (c) => c.put(p, cardBody()),
      "updateMedicalCard",
      "edit a child's card as a non-guardian",
      cardBody(),
    );
    if (w.other) {
      const g = await as("guardian");
      must(
        await g.get(`/medical/cards/${w.other}`),
        [403, 404],
        "medicalCard",
        "guardian",
        "another family's card",
      );
      must(
        await g.get(`/medical/profiles/${w.other}`),
        [403, 404],
        "medicalProfile",
        "guardian",
        "another family's profile",
      );
    }
    must(
      await tenantB.get(p),
      [403, 404],
      "medicalCard",
      "tenantB",
      "tenant B reads A's card",
      undefined,
      "isolation",
    );
    must(
      await tenantB.put(p, cardBody()),
      [403, 404],
      "updateMedicalCard",
      "tenantB",
      "tenant B writes A's card",
      undefined,
      "isolation",
    );
    must(
      await tenantB.get(`/medical/profiles/${w.adam}`),
      [403, 404],
      "medicalProfile",
      "tenantB",
      "tenant B reads A's profile",
      undefined,
      "isolation",
    );
  });

  test("a client-sent tenant id is ignored", async ({ tenantB, as, ids }) => {
    const w = await world(as, ids);
    test.skip(!w.adam, "no child");
    const r = await tenantB.get(`/medical/cards/${w.adam}`, {
      query: { tenantId: "ignored" },
      headers: { "X-Tenant-Id": "ignored" },
    });
    must(
      r,
      [403, 404],
      "medicalCard",
      "tenantB",
      "tenant hints change nothing",
      undefined,
      "isolation",
    );
  });
});

test.describe("medical: the profile", () => {
  let cleanup: Cleanup;
  test.beforeEach(() => {
    cleanup = new Cleanup();
  });
  test.afterEach(async () => {
    await cleanup.run();
  });

  const profileBody = (over: Rec = {}): Rec => ({
    immunisations: [{ name: "Tetanus", givenOn: "2024-01-10", dueOn: "2034-01-10" }],
    emergencyPlan: {
      summary: "Asthma: reliever inhaler first",
      steps: ["Sit upright", "Two puffs", "Call 999 if no relief"],
      hospital: "City Hospital",
    },
    clinicalNotes: "e2e clinical note",
    expectedVersion: 0,
    ...over,
  });

  test("medical staff read and edit; clinical notes never reach family or coach", async ({
    as,
    ids,
  }) => {
    const w = await world(as, ids);
    test.skip(!w.adam, "no child");
    const med = await as("medical");
    const path = `/medical/profiles/${w.adam}`;
    const r0 = must(await med.get(path), "2xx", "medicalProfile", "medical", "read profile");
    shape(r0, "medicalProfile", "medical", {
      athleteId: "string",
      athleteName: "string",
      access: "object",
      status: "object",
      clearance: "string",
      clearances: "array",
      injuries: "array",
      canEditProfile: "boolean",
      canManageClearances: "boolean",
    });
    expect(obj(obj(r0.json).access).clinical).toBe(true);
    expect(obj(r0.json).canEditProfile).toBe(true);
    const before = obj(obj(r0.json).profile);
    cleanup.add("restore profile", async () =>
      med.put(path, {
        immunisations: before.immunisations ?? [],
        emergencyPlan: before.emergencyPlan ?? null,
        clinicalNotes: str(before.clinicalNotes),
        expectedVersion: Number(obj(obj((await med.get(path)).json).profile).version ?? 0),
      }),
    );

    const secret = sentinel("clinical");
    const body = profileBody({
      clinicalNotes: secret,
      expectedVersion: Number(before.version ?? 0),
    });
    const key = randomUUID();
    const put = must(
      await med.put(path, body, { idempotencyKey: key }),
      "2xx",
      "updateMedicalProfile",
      "medical",
      "update",
      body,
    );
    expect(obj(obj(put.json).profile).clinicalNotes).toBe(secret);
    expect(list(obj(obj(put.json).profile).immunisations).map((i) => i.name)).toContain("Tetanus");
    must(
      await med.put(path, body, { idempotencyKey: key }),
      "2xx",
      "updateMedicalProfile",
      "medical",
      "update replay",
    );
    const re = await med.get(path);
    expect(obj(obj(re.json).profile).clinicalNotes, "persisted").toBe(secret);

    // Clinical notes stay behind the restrictive policy: nobody else can read them.
    for (const p of [
      "guardian",
      "coach",
      "owner",
      "admin",
      "branchManager",
      "frontDesk",
      "finance",
      "athlete",
    ] as PersonaKey[]) {
      const r = await (await as(p)).get(path);
      must(
        r,
        (s) => s === 200 || s === 403 || s === 404,
        "medicalProfile",
        p,
        "profile for a non-clinical role",
      );
      expect(r.text, `${p} must never receive the clinical note`).not.toContain(secret);
    }
    // Other services' audit trail must not carry the note (counts and the fact of a change only).
    const audit = await (
      await as("owner")
    ).get("/audit/log", { query: { athleteId: w.adam!, limit: 100 } });
    if (audit.ok)
      expect(audit.text, "clinical text must not be copied into the audit chain").not.toContain(
        secret,
      );
  });

  test("the family sees the profile without clinical notes", async ({ as, ids }) => {
    const w = await world(as, ids);
    test.skip(!w.adam, "no child");
    const r = await (await as("guardian")).get(`/medical/profiles/${w.adam}`);
    must(
      r,
      (s) => s === 200 || s === 403 || s === 404,
      "medicalProfile",
      "guardian",
      "family profile",
    );
    if (r.ok) {
      expect(obj(obj(r.json).access).clinical, "families never get the clinical scope").toBe(false);
      expect(str(obj(obj(r.json).profile).clinicalNotes), "no clinical notes for the family").toBe(
        "",
      );
    }
  });

  test("owner and admin hold no restricted key: no profile", async ({ as, ids }) => {
    const w = await world(as, ids);
    test.skip(!w.adam, "no child");
    for (const p of ["owner", "admin"] as PersonaKey[]) {
      const r = await (await as(p)).get(`/medical/profiles/${w.adam}`);
      must(
        r,
        (s) => s === 200 || s === 403 || s === 404,
        "medicalProfile",
        p,
        "profile for owner/admin",
      );
      if (r.ok) expect(obj(r.json).profile, `${p}: profile body must be withheld`).toBeNull();
    }
  });

  test("profile validation", async ({ as, ids }) => {
    const w = await world(as, ids);
    test.skip(!w.adam, "no child");
    const med = await as("medical");
    const p = `/medical/profiles/${w.adam}`;
    const bad: [string, Rec][] = [
      ["unnamed immunisation", { immunisations: [{ name: " ", givenOn: null, dueOn: null }] }],
      [
        "booster due before it was given",
        { immunisations: [{ name: "MMR", givenOn: "2024-05-01", dueOn: "2024-01-01" }] },
      ],
      ["plan summary too short", { emergencyPlan: { summary: "x", steps: ["a"], hospital: null } }],
      [
        "plan summary too long",
        { emergencyPlan: { summary: "s".repeat(201), steps: ["a"], hospital: null } },
      ],
      [
        "plan with no steps",
        { emergencyPlan: { summary: "A fine summary", steps: [], hospital: null } },
      ],
      [
        "plan with 11 steps",
        {
          emergencyPlan: {
            summary: "A fine summary",
            steps: Array.from({ length: 11 }, (_, i) => `step ${i}`),
            hospital: null,
          },
        },
      ],
      ["clinical notes over 10,000", { clinicalNotes: "n".repeat(10001) }],
      ["invalid embedded card", { card: cardBody({ emergencyContacts: [] }) }],
    ];
    for (const [what, over] of bad)
      must(
        await med.put(p, profileBody(over)),
        "4xx",
        "updateMedicalProfile",
        "medical",
        what,
        over,
      );
    must(await med.put(p, {}), "4xx", "updateMedicalProfile", "medical", "missing fields");
    must(
      await med.put("/medical/profiles/not-an-id", profileBody()),
      "4xx",
      "updateMedicalProfile",
      "medical",
      "bad athlete id",
    );
  });

  test("only medical staff edit a profile", async ({ as, ids }) => {
    const w = await world(as, ids);
    test.skip(!w.adam, "no child");
    await refused(
      as,
      notIn(["medical"]),
      (c) => c.put(`/medical/profiles/${w.adam}`, profileBody()),
      "updateMedicalProfile",
      "edit a profile",
      profileBody(),
    );
  });

  test("a staff read reaches the family's access log", async ({ as, ids }) => {
    const w = await world(as, ids);
    test.skip(!w.adam, "no child");
    must(
      await (
        await as("medical")
      ).get(`/medical/profiles/${w.adam}`, { query: { reason: "e2e access-log check" } }),
      "2xx",
      "medicalProfile",
      "medical",
      "read",
    );
    const g = await as("guardian");
    await expect
      .poll(
        async () =>
          list(obj((await g.get(`/safety/access-log/${w.adam}`)).json).entries).some((e) =>
            /noor/i.test(str(e.actorName)),
          ),
        { message: "medical staff read should appear in the family's access log", timeout: 20_000 },
      )
      .toBe(true);
  });
});

test.describe("medical: injuries and clearances", () => {
  let cleanup: Cleanup;
  test.beforeEach(() => {
    cleanup = new Cleanup();
  });
  test.afterEach(async () => {
    await cleanup.run();
  });

  const resolveAfter = (med: ApiClient, athleteId: string, injuryId: string) =>
    cleanup.add(`resolve ${injuryId}`, () =>
      med.post("/medical/clearances", {
        athleteId,
        kind: "return_to_play",
        outcome: "cleared",
        issuedOn: day(0),
        injuryId,
      }),
    );

  test("injury -> not cleared (stays open) -> cleared (resolves); clearances append", async ({
    as,
    ids,
  }) => {
    const w = await world(as, ids);
    test.skip(!w.adam, "no child");
    const med = await as("medical");
    const label = unique("ankle").slice(0, 40);
    const key = randomUUID();
    const body = { athleteId: w.adam, label, occurredOn: day(-2) };
    const inj = must(
      await med.post("/medical/injuries", body, { idempotencyKey: key }),
      "2xx",
      "recordInjury",
      "medical",
      "record injury",
      body,
    );
    shape(inj, "recordInjury", "medical", {
      injuries: "array",
      clearances: "array",
      status: "object",
    });
    const mine = list(obj(inj.json).injuries).filter((i) => i.label === label);
    expect(mine, "recorded once").toHaveLength(1);
    const injuryId = str(mine[0]?.id);
    expect(injuryId).toMatch(/^inj_/);
    expect(mine[0]?.status).toBe("open");
    resolveAfter(med, w.adam!, injuryId);
    const replay = must(
      await med.post("/medical/injuries", body, { idempotencyKey: key }),
      "2xx",
      "recordInjury",
      "medical",
      "record injury replay",
    );
    expect(
      list(obj(replay.json).injuries).filter((i) => i.label === label),
      "same key, no duplicate",
    ).toHaveLength(1);
    expect(obj(obj(replay.json).status).status, "an open injury shows as injured").toMatch(
      /injur/i,
    );

    const c0 = list(obj(inj.json).clearances).length;
    const notCleared = must(
      await med.post("/medical/clearances", {
        athleteId: w.adam,
        kind: "return_to_play",
        outcome: "not_cleared",
        issuedOn: day(0),
        injuryId,
        reference: "E2E-REF-1",
      }),
      "2xx",
      "recordClearance",
      "medical",
      "not cleared",
    );
    expect(
      list(obj(notCleared.json).injuries).find((i) => i.id === injuryId)?.status,
      "not_cleared leaves it open",
    ).toBe("open");
    // Count this injury's clearances: parallel tests add others for the same child.
    const forInjury = (j: unknown) =>
      list(obj(j).clearances).filter((c) => c.injuryId === injuryId);
    expect(forInjury(notCleared.json)).toHaveLength(1);

    const cleared = must(
      await med.post("/medical/clearances", {
        athleteId: w.adam,
        kind: "return_to_play",
        outcome: "cleared",
        issuedOn: day(0),
        injuryId,
      }),
      "2xx",
      "recordClearance",
      "medical",
      "cleared",
    );
    const resolved = list(obj(cleared.json).injuries).find((i) => i.id === injuryId);
    expect(resolved?.status).toBe("resolved");
    expect(resolved?.resolvedOn).toBe(day(0));
    expect(forInjury(cleared.json), "append-only history").toHaveLength(2);
    expect(list(obj(cleared.json).clearances).length).toBeGreaterThanOrEqual(c0 + 2);
    must(
      await med.post("/medical/clearances", {
        athleteId: w.adam,
        kind: "return_to_play",
        outcome: "cleared",
        issuedOn: day(0),
        injuryId,
      }),
      "4xx",
      "recordClearance",
      "medical",
      "clearing an already-resolved injury",
    );
  });

  test("pre-participation clearance defaults to 12 months and keeps restriction words", async ({
    as,
    ids,
  }) => {
    const w = await world(as, ids);
    test.skip(!w.adam, "no child");
    const med = await as("medical");
    const issuedOn = day(0);
    const r = must(
      await med.post("/medical/clearances", {
        athleteId: w.adam,
        kind: "pre_participation",
        outcome: "cleared_with_restrictions",
        restrictions: "No contact drills for 2 weeks",
        issuedOn,
      }),
      "2xx",
      "recordClearance",
      "medical",
      "pre-participation",
    );
    const row = list(obj(r.json).clearances).find(
      (c) => c.restrictions === "No contact drills for 2 weeks" && c.issuedOn === issuedOn,
    );
    expect(row, "clearance is listed").toBeTruthy();
    expect(str(row?.expiresOn).slice(5), "expires on the same day next year").toBe(
      issuedOn.slice(5),
    );
    expect(Number(str(row?.expiresOn).slice(0, 4))).toBe(Number(issuedOn.slice(0, 4)) + 1);
  });

  test("injury and clearance validation", async ({ as, ids }) => {
    const w = await world(as, ids);
    test.skip(!w.adam, "no child");
    const med = await as("medical");
    const a = w.adam;
    const inj = (over: Rec): Rec => ({ athleteId: a, label: "Knee", occurredOn: day(-1), ...over });
    const bad: [string, Rec][] = [
      ["label too short", inj({ label: "K" })],
      ["label over 60", inj({ label: "L".repeat(61) })],
      ["injury in the future", inj({ occurredOn: day(3) })],
      ["no date", { athleteId: a, label: "Knee" }],
    ];
    for (const [what, b] of bad)
      must(await med.post("/medical/injuries", b), "4xx", "recordInjury", "medical", what, b);
    must(
      await med.post("/medical/injuries", inj({ athleteId: "not-an-id" })),
      "4xx",
      "recordInjury",
      "medical",
      "bad athlete id",
    );

    const cl = (over: Rec): Rec => ({
      athleteId: a,
      kind: "pre_participation",
      outcome: "cleared",
      issuedOn: day(0),
      ...over,
    });
    const badC: [string, Rec][] = [
      ["unknown kind", cl({ kind: "magic" })],
      ["unknown outcome", cl({ outcome: "maybe" })],
      ["issued in the future", cl({ issuedOn: day(5) })],
      ["issue date not a date", cl({ issuedOn: "05/10/2026" })],
      ["expiry not after issue", cl({ expiresOn: day(-1) })],
      ["restrictions missing", cl({ outcome: "cleared_with_restrictions" })],
      [
        "restrictions over 200",
        cl({ outcome: "cleared_with_restrictions", restrictions: "r".repeat(201) }),
      ],
      ["return to play without an injury", cl({ kind: "return_to_play" })],
      [
        "return to play for an unknown injury",
        cl({ kind: "return_to_play", injuryId: "inj_00000000000000000000000000" }),
      ],
      ["malformed injury id", cl({ kind: "return_to_play", injuryId: "nope" })],
    ];
    for (const [what, b] of badC)
      must(await med.post("/medical/clearances", b), "4xx", "recordClearance", "medical", what, b);
    must(
      await med.post("/medical/clearances", {}),
      "4xx",
      "recordClearance",
      "medical",
      "empty body",
    );
  });

  test("only medical staff record injuries and clearances; tenant B cannot", async ({
    as,
    tenantB,
    ids,
  }) => {
    const w = await world(as, ids);
    test.skip(!w.adam, "no child");
    const inj = { athleteId: w.adam, label: "Wrist", occurredOn: day(-1) };
    const cl = {
      athleteId: w.adam,
      kind: "pre_participation",
      outcome: "cleared",
      issuedOn: day(0),
    };
    await refused(
      as,
      notIn(["medical"]),
      (c) => c.post("/medical/injuries", inj),
      "recordInjury",
      "record an injury",
      inj,
    );
    await refused(
      as,
      notIn(["medical"]),
      (c) => c.post("/medical/clearances", cl),
      "recordClearance",
      "record a clearance",
      cl,
    );
    must(
      await tenantB.post("/medical/injuries", inj),
      [403, 404],
      "recordInjury",
      "tenantB",
      "tenant B records on A's athlete",
      inj,
      "isolation",
    );
    must(
      await tenantB.post("/medical/clearances", cl),
      [403, 404],
      "recordClearance",
      "tenantB",
      "tenant B clears A's athlete",
      cl,
      "isolation",
    );
    const roster = await tenantB.get("/medical/roster");
    must(roster, (s) => s === 200 || s === 403, "medicalRoster", "tenantB", "B's roster");
    if (roster.ok)
      expect(
        list(obj(roster.json).rows).map((r) => r.athleteId),
        "A's athletes are not on B's roster",
      ).not.toContain(w.adam);
  });
});
