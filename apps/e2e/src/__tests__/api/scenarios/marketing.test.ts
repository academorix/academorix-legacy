import { randomUUID } from "node:crypto";

import { asRecord, type ApiClient, type ApiResponse } from "../support/api-client";
import { Cleanup, unique } from "../support/create";
import { record, type Severity } from "../support/findings";
import { expect, test } from "../support/fixtures";
import type { PersonaKey } from "../support/personas";

const SVC = "marketing";
type Rec = Record<string, unknown>;
const obj = (v: unknown): Rec => asRecord(v);
const list = (v: unknown): Rec[] => (Array.isArray(v) ? v.map(obj) : []);
const str = (v: unknown): string => (typeof v === "string" ? v : "");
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
 * Marketing scenarios (services/academorix/marketing). Rules (AGENTS.md, packages/academorix/domain/marketing):
 *   - marketing.view / manage / approve belong to owner and admin ("*"); settings.tenant.edit too.
 *     frontDesk may read and record consent through registrations.review; nobody else;
 *   - promotional messages reach guardians and adult athletes who opted in, never a minor;
 *   - consent is append-only; an opt-in must carry the CURRENT consent text version;
 *   - a draft schedules; over the approval threshold it waits for a DIFFERENT member to approve;
 *   - only draft / awaiting_approval campaigns are editable; scheduled -> cancelled; sent/cancelled
 *     are final; every write carries a version (stale -> 409);
 *   - templates and content may use only {{first_name}} {{academy_name}} {{team_name}}.
 * Tests use the in_app channel and a send time 30 days out, so nothing is delivered. Consent given
 * to the seeded guardians is withdrawn again in cleanup (the ledger keeps both rows).
 */
const ghost = (id: string): string => id.slice(0, -1) + (id.endsWith("0") ? "1" : "0");
const MKT: PersonaKey[] = ["owner", "admin"];
const CONSENT_STAFF: PersonaKey[] = ["owner", "admin", "frontDesk"];
const inDays = (d: number): string => new Date(Date.now() + d * 864e5).toISOString();

const filters = (over: Rec = {}): Rec => ({
  scopeIds: [],
  teamIds: [],
  sportKeys: [],
  personas: ["guardian"],
  languages: [],
  consentChannels: [],
  ...over,
});
const content = (over: Rec = {}): Rec => ({
  default: {
    en: { title: "Hello {{first_name}}", body: "Join us at {{academy_name}} this weekend." },
  },
  ...over,
});
const campaignBody = (over: Rec = {}): Rec => ({
  name: unique("campaign"),
  kind: "bulk",
  audience: filters({ consentChannels: ["in_app"] }),
  channels: ["in_app"],
  content: content(),
  ...over,
});

async function contactId(owner: ApiClient, q: string): Promise<string | undefined> {
  const r = await owner.get("/messages/contacts", { query: { q } });
  return (
    str(
      list(obj(r.json).contacts).find(
        (c) => c.kind === "guardian" && new RegExp(q, "i").test(str(c.name)),
      )?.userId,
    ) || undefined
  );
}

/**
 * Opt the named guardians in to in_app and withdraw it in cleanup; returns their user ids.
 * ACA-2584 (CTO ruling, FIG-88): staff can't record a marketing opt-in any more, so only a
 * guardian who signs in here (the seeded guardian persona) opts in, as themself; a named guardian
 * with no login here stays as they are and is left out of the answer.
 */
async function optIn(
  as: (p: PersonaKey) => Promise<ApiClient>,
  cleanup: Cleanup,
  names: string[],
): Promise<string[]> {
  const owner = await as("owner");
  const g = await as("guardian");
  const me = obj((await g.get("/identity/me")).json);
  const self = str(obj(me.user).id) || str(me.userId);
  const version = str(obj((await owner.get("/marketing/settings")).json).consentTextVersion);
  const out: string[] = [];
  for (const n of names) {
    const userId = await contactId(owner, n);
    if (!userId || userId !== self) continue;
    must(
      await g.put("/me/marketing-consent", {
        channel: "in_app",
        value: "opt_in",
        textVersion: version,
      }),
      "2xx",
      "setMyMarketingConsent",
      "guardian",
      `opt in ${n} (their own)`,
    );
    cleanup.add(`opt out ${n}`, () =>
      g.put("/me/marketing-consent", { channel: "in_app", value: "opt_out", textVersion: version }),
    );
    out.push(userId);
  }
  return out;
}

// The tests share the seeded guardians' consent and the academy's settings (approval threshold):
// one worker, in order, so one test's opt-out cleanup never lands inside another's send.
test.describe.configure({ mode: "default" });

test.describe("marketing: role matrix", () => {
  test("only owner and admin run marketing; the rest are refused everywhere", async ({ as }) => {
    const reads = [
      "/marketing/overview",
      "/marketing/campaigns",
      "/marketing/audiences",
      "/marketing/audience-options",
      "/marketing/templates",
      "/marketing/reports",
      "/marketing/reports/export",
      "/marketing/settings",
    ];
    for (const p of MKT)
      for (const path of reads)
        must(await (await as(p)).get(path), "2xx", path, p, `${path} for ${p}`);
    for (const path of reads)
      await refused(as, notIn(MKT), (c) => c.get(path), path, `read ${path}`);
    await refused(
      as,
      notIn(MKT),
      (c) => c.post("/marketing/campaigns", campaignBody()),
      "createCampaign",
      "create a campaign",
      campaignBody(),
    );
    await refused(
      as,
      notIn(MKT),
      (c) => c.post("/marketing/audiences", { name: unique("aud"), filters: filters() }),
      "createAudience",
      "create an audience",
    );
    await refused(
      as,
      notIn(MKT),
      (c) =>
        c.post("/marketing/templates", {
          name: unique("tpl"),
          channels: ["in_app"],
          content: content(),
        }),
      "createMarketingTemplate",
      "create a template",
    );
    await refused(
      as,
      notIn(MKT),
      (c) => c.post("/marketing/audiences/preview", { filters: filters(), channels: ["in_app"] }),
      "previewMarketingAudience",
      "preview an audience",
    );
    await refused(
      as,
      notIn(MKT),
      (c) => c.patch("/marketing/settings", { version: 1, frequencyCap: 3 }),
      "updateMarketingSettings",
      "change marketing settings",
    );
  });

  test("overview shape", async ({ as }) => {
    const r = must(
      await (await as("owner")).get("/marketing/overview"),
      "2xx",
      "marketingOverview",
      "owner",
      "overview",
    );
    shape(r, "marketingOverview", "owner", {
      campaigns: "object",
      latest: "array",
      consentedRecipients: "object",
      channels: "array",
    });
    const c = obj(obj(r.json).campaigns);
    for (const k of ["scheduled", "awaitingApproval", "sentThisMonth"])
      expect(typeof c[k], `campaigns.${k}`).toBe("number");
    expect(list(obj(r.json).latest).length).toBeLessThanOrEqual(3);
  });
});

test.describe("marketing: audiences", () => {
  test("save, list, rename, refilter, archive and restore", async ({ as }) => {
    const owner = await as("owner");
    const name = unique("aud");
    const key = randomUUID();
    const body = { name, filters: filters() };
    const r = must(
      await owner.post("/marketing/audiences", body, { idempotencyKey: key }),
      "2xx",
      "createAudience",
      "owner",
      "create",
      body,
    );
    shape(r, "createAudience", "owner", {
      id: "string",
      name: "string",
      filters: "object",
      description: "string",
      updatedAt: "string",
      lastCount: "number",
    });
    const id = str(obj(r.json).id);
    const replay = must(
      await owner.post("/marketing/audiences", body, { idempotencyKey: key }),
      "2xx",
      "createAudience",
      "owner",
      "create replay",
    );
    expect(obj(replay.json).id, "same key, one audience").toBe(id);
    const idsIn = async () =>
      list(obj((await owner.get("/marketing/audiences")).json).items).map((x) => x.id);
    expect(await idsIn()).toContain(id);

    const renamed = unique("aud-renamed");
    const up = must(
      await owner.patch(`/marketing/audiences/${id}`, {
        name: renamed,
        filters: filters({ personas: ["adult_athlete"] }),
      }),
      "2xx",
      "updateAudience",
      "owner",
      "rename + refilter",
    );
    expect(obj(up.json).name).toBe(renamed);
    expect(obj(obj(up.json).filters).personas).toEqual(["adult_athlete"]);
    const arch = must(
      await owner.patch(`/marketing/audiences/${id}`, { archived: true }),
      "2xx",
      "updateAudience",
      "owner",
      "archive",
    );
    expect(arch.ok).toBe(true);
    expect(await idsIn(), "archived audiences leave the list").not.toContain(id);
    must(
      await owner.patch(`/marketing/audiences/${id}`, { archived: false }),
      "2xx",
      "updateAudience",
      "owner",
      "restore",
    );
    expect(await idsIn()).toContain(id);
    must(
      await owner.patch(`/marketing/audiences/${id}`, { archived: true }),
      "2xx",
      "updateAudience",
      "owner",
      "archive again (cleanup)",
    );
  });

  test("audience validation", async ({ as }) => {
    const owner = await as("owner");
    const bad: [string, Rec][] = [
      ["name too short", { name: "x", filters: filters() }],
      ["name over 80", { name: "n".repeat(81), filters: filters() }],
      [
        "named people in a saved audience",
        { name: unique("aud"), filters: filters({ userIds: ["usr_00000000000000000000000000"] }) },
      ],
      ["unknown persona", { name: unique("aud"), filters: filters({ personas: ["martian"] }) }],
      ["unknown language", { name: unique("aud"), filters: filters({ languages: ["fr"] }) }],
      ["unknown channel", { name: unique("aud"), filters: filters({ consentChannels: ["fax"] }) }],
      [
        "scope id that is not an id",
        { name: unique("aud"), filters: filters({ scopeIds: ["nope"] }) },
      ],
      ["no filters", { name: unique("aud") }],
    ];
    for (const [what, b] of bad)
      must(await owner.post("/marketing/audiences", b), "4xx", "createAudience", "owner", what, b);
    must(
      await owner.patch(`/marketing/audiences/${ghost("aud_00000000000000000000000001")}`, {
        name: "ghost",
      }),
      404,
      "updateAudience",
      "owner",
      "unknown audience",
    );
    must(
      await owner.patch("/marketing/audiences/nope", { name: "ghost" }),
      404,
      "updateAudience",
      "owner",
      "malformed audience id",
    );
    must(
      await owner.post("/marketing/audiences/preview", {
        filters: filters({
          // Eleven distinct ids: duplicates collapse to one person.
          userIds: Array.from(
            { length: 11 },
            (_, i) => `usr_${"0".repeat(24)}${String(i).padStart(2, "0")}`,
          ),
        }),
        channels: [],
      }),
      "4xx",
      "previewMarketingAudience",
      "owner",
      "more than 10 named people",
    );
  });

  test("preview: counts, consent exclusion and options", async ({ as }) => {
    const owner = await as("owner");
    const r = must(
      await owner.post("/marketing/audiences/preview", {
        filters: filters(),
        channels: ["in_app", "email"],
      }),
      "2xx",
      "previewMarketingAudience",
      "owner",
      "preview",
    );
    shape(r, "previewMarketingAudience", "owner", {
      recipients: "number",
      reachable: "object",
      excludedNoConsent: "object",
      excludedBlocked: "number",
      byPersona: "object",
      description: "string",
      bucket: "string",
      approvalRequired: "boolean",
    });
    const p = obj(r.json);
    for (const ch of ["in_app", "email"])
      // Sparse by contract: a channel nobody is reachable on is absent (console reads `?? 0`).
      expect(
        Number(obj(p.reachable)[ch] ?? 0),
        `reachable.${ch} <= recipients`,
      ).toBeLessThanOrEqual(Number(p.recipients));
    expect(
      Number(obj(p.byPersona).guardian) + Number(obj(p.byPersona).adult_athlete),
      "persona split adds up",
    ).toBe(Number(p.recipients));
    expect(Number(obj(p.byPersona).adult_athlete), "a guardian-only filter has no athletes").toBe(
      0,
    );
    const all = must(
      await owner.post("/marketing/audiences/preview", {
        filters: filters({ personas: [] }),
        channels: [],
      }),
      "2xx",
      "previewMarketingAudience",
      "owner",
      "all personas, all channels",
    );
    expect(Number(obj(all.json).recipients)).toBeGreaterThanOrEqual(Number(p.recipients));
    must(
      await owner.post("/marketing/audiences/preview", { filters: filters(), channels: ["fax"] }),
      "2xx",
      "previewMarketingAudience",
      "owner",
      "unknown channels are ignored",
    );
    const opts = must(
      await owner.get("/marketing/audience-options"),
      "2xx",
      "audienceOptions",
      "owner",
      "options",
    );
    shape(opts, "audienceOptions", "owner", { branches: "array", teams: "array", sports: "array" });
  });

  test("tenant B cannot see or edit A's audiences", async ({ as, tenantB }) => {
    const owner = await as("owner");
    const a = must(
      await owner.post("/marketing/audiences", { name: unique("aud"), filters: filters() }),
      "2xx",
      "createAudience",
      "owner",
      "create",
    );
    const id = str(obj(a.json).id);
    expect(
      list(obj((await tenantB.get("/marketing/audiences")).json).items).map((x) => x.id),
    ).not.toContain(id);
    must(
      await tenantB.patch(`/marketing/audiences/${id}`, { name: "hijacked" }),
      404,
      "updateAudience",
      "tenantB",
      "tenant B renames A's audience",
      undefined,
      "isolation",
    );
    const t = await tenantB.post(
      "/marketing/campaigns",
      campaignBody({ audience: undefined, audienceId: id }),
    );
    must(
      t,
      (s) => s >= 400 && s < 500,
      "createCampaign",
      "tenantB",
      "tenant B builds a campaign on A's saved audience",
      undefined,
      "isolation",
    );
    await owner.patch(`/marketing/audiences/${id}`, { archived: true });
  });
});

test.describe("marketing: templates", () => {
  test("create, list, edit, archive", async ({ as }) => {
    const owner = await as("owner");
    const name = unique("tpl");
    const key = randomUUID();
    const body = {
      name,
      channels: ["in_app", "email"],
      content: content({
        email: {
          en: {
            subject: "Hi {{first_name}}",
            body: "Welcome to {{academy_name}}, see {{team_name}}.",
          },
        },
      }),
    };
    const r = must(
      await owner.post("/marketing/templates", body, { idempotencyKey: key }),
      "2xx",
      "createMarketingTemplate",
      "owner",
      "create",
      body,
    );
    shape(r, "createMarketingTemplate", "owner", {
      id: "string",
      name: "string",
      channels: "array",
      content: "object",
      updatedAt: "string",
      updatedByName: "string",
    });
    const id = str(obj(r.json).id);
    expect(
      obj(
        must(
          await owner.post("/marketing/templates", body, { idempotencyKey: key }),
          "2xx",
          "createMarketingTemplate",
          "owner",
          "replay",
        ).json,
      ).id,
      "same key, one template",
    ).toBe(id);
    const ls = must(
      await owner.get("/marketing/templates"),
      "2xx",
      "marketingTemplates",
      "owner",
      "list",
    );
    shape(ls, "marketingTemplates", "owner", { items: "array", fields: "array" });
    expect(
      list(obj(ls.json).fields)
        .map((f) => f.field)
        .sort(),
      "only non-sensitive fields are offered",
    ).toEqual(["academy_name", "first_name", "team_name"]);
    expect(list(obj(ls.json).items).filter((t) => t.id === id)).toHaveLength(1);

    const up = must(
      await owner.patch(`/marketing/templates/${id}`, {
        name: `${name}-v2`,
        channels: ["in_app"],
        content: content({
          default: { en: { title: "Updated", body: "New body for {{first_name}}." } },
        }),
      }),
      "2xx",
      "updateMarketingTemplate",
      "owner",
      "edit",
    );
    expect(obj(up.json).name).toBe(`${name}-v2`);
    expect(obj(up.json).channels).toEqual(["in_app"]);
    must(
      await owner.patch(`/marketing/templates/${id}`, { archived: true }),
      "2xx",
      "updateMarketingTemplate",
      "owner",
      "archive",
    );
    expect(
      list(obj((await owner.get("/marketing/templates")).json).items).map((t) => t.id),
      "archived templates are hidden",
    ).not.toContain(id);
  });

  test("template validation: allow-listed placeholders only", async ({ as }) => {
    const owner = await as("owner");
    const ok = { name: unique("tpl"), channels: ["in_app"], content: content() };
    const bad: [string, Rec][] = [
      ["name too short", { ...ok, name: "x" }],
      ["unknown channel", { ...ok, channels: ["fax"] }],
      [
        "a child's name as a field",
        {
          ...ok,
          content: content({ default: { en: { title: "t", body: "Hello {{child_name}}" } } }),
        },
      ],
      [
        "date of birth as a field",
        {
          ...ok,
          content: content({ default: { en: { title: "t", body: "Born {{date_of_birth}}" } } }),
        },
      ],
      ["empty body", { ...ok, content: content({ default: { en: { title: "t", body: "  " } } }) }],
      ["no default copy", { ...ok, content: {} }],
      [
        "title over 80",
        { ...ok, content: content({ default: { en: { title: "t".repeat(81), body: "ok" } } }) },
      ],
      [
        "body over 4000",
        { ...ok, content: content({ default: { en: { title: "t", body: "b".repeat(4001) } } }) },
      ],
    ];
    for (const [what, b] of bad)
      must(
        await owner.post("/marketing/templates", b),
        "4xx",
        "createMarketingTemplate",
        "owner",
        what,
        b,
      );
    // A language the product doesn't offer is not part of the content type: the boundary drops
    // it, so the template saves with the offered languages only and nothing else is stored.
    const fr = must(
      await owner.post("/marketing/templates", {
        ...ok,
        name: unique("tpl"),
        content: content({
          default: { en: { title: "t", body: "ok" }, fr: { title: "t", body: "ok" } },
        }),
      }),
      "2xx",
      "createMarketingTemplate",
      "owner",
      "unavailable language is dropped",
    );
    const frBody = fr.json as { id?: string; content?: { default?: Record<string, unknown> } };
    expect(Object.keys(frBody.content?.default ?? {})).not.toContain("fr");
    if (frBody.id) await owner.patch(`/marketing/templates/${frBody.id}`, { archived: true });
    must(
      await owner.post("/marketing/templates", { name: unique("tpl") }),
      "4xx",
      "createMarketingTemplate",
      "owner",
      "missing fields",
    );
    must(
      await owner.patch(`/marketing/templates/${ghost("tpl_00000000000000000000000001")}`, {
        name: "ghost",
      }),
      404,
      "updateMarketingTemplate",
      "owner",
      "unknown template",
    );
    must(
      await owner.patch("/marketing/templates/nope", { name: "ghost" }),
      404,
      "updateMarketingTemplate",
      "owner",
      "malformed template id",
    );
    must(
      await owner.post("/marketing/templates", {
        ...ok,
        content: content({
          default: { ar: { title: "مرحبا {{first_name}}", body: "أهلا بكم في {{academy_name}}" } },
        }),
      }),
      "2xx",
      "createMarketingTemplate",
      "owner",
      "Arabic-only copy is valid",
    );
  });

  test("tenant B cannot edit A's template", async ({ as, tenantB }) => {
    const owner = await as("owner");
    const t = await owner.post("/marketing/templates", {
      name: unique("tpl"),
      channels: ["in_app"],
      content: content(),
    });
    const id = str(obj(t.json).id);
    expect(
      list(obj((await tenantB.get("/marketing/templates")).json).items).map((x) => x.id),
    ).not.toContain(id);
    must(
      await tenantB.patch(`/marketing/templates/${id}`, { name: "hijacked" }),
      404,
      "updateMarketingTemplate",
      "tenantB",
      "tenant B edits A's template",
      undefined,
      "isolation",
    );
    await owner.patch(`/marketing/templates/${id}`, { archived: true });
  });
});

test.describe("marketing: consent", () => {
  let cleanup: Cleanup;
  test.beforeEach(() => {
    cleanup = new Cleanup();
  });
  test.afterEach(async () => {
    await cleanup.run();
  });

  test("staff capture is append-only, versioned and recipients-only", async ({ as }) => {
    const owner = await as("owner");
    const sara = await contactId(owner, "Sara");
    test.skip(!sara, "Sara is not a contact");
    const settings = obj((await owner.get("/marketing/settings")).json);
    const version = str(settings.consentTextVersion);
    const view0 = must(
      await owner.get(`/marketing/consent/${sara}`),
      "2xx",
      "personMarketingConsent",
      "owner",
      "read",
    );
    shape(view0, "personMarketingConsent", "owner", {
      userId: "string",
      name: "string",
      channels: "array",
      history: "array",
      consentText: "object",
    });
    expect(
      list(obj(view0.json).channels)
        .map((c) => c.channel)
        .sort(),
    ).toEqual(["email", "in_app", "push", "sms"]);
    const h0 = list(obj(view0.json).history).length;

    const body = {
      userId: sara,
      channels: ["in_app"],
      value: "opt_in",
      source: "console_staff",
      textVersion: version,
      evidence: "e2e: said yes at the desk",
    };
    // ACA-2584 (CTO ruling, FIG-88): this test used to record the opt-in as staff capture; staff
    // can't give marketing consent any more, so it is refused and nothing is written. Staff still
    // record an opt-out the person asked for (a withdrawal is never a consent).
    must(
      await owner.post("/marketing/consent", body),
      403,
      "recordMarketingConsent",
      "owner",
      "staff can't record an opt-in",
      body,
    );
    const stop = { ...body, value: "opt_out", evidence: "e2e: asked by phone to stop" };
    const key = randomUUID();
    const r = must(
      await owner.post("/marketing/consent", stop, { idempotencyKey: key }),
      "2xx",
      "recordMarketingConsent",
      "owner",
      "opt out",
      stop,
    );
    expect(list(obj(r.json).channels).find((c) => c.channel === "in_app")?.value).toBe("opt_out");
    expect(list(obj(r.json).history), "one ledger row per channel").toHaveLength(h0 + 1);
    expect(obj(list(obj(r.json).history)[0]).source, "newest first").toBe("console_staff");
    const replay = must(
      await owner.post("/marketing/consent", stop, { idempotencyKey: key }),
      "2xx",
      "recordMarketingConsent",
      "owner",
      "opt out replay",
    );
    expect(list(obj(replay.json).history), "same key, no duplicate row").toHaveLength(h0 + 1);
    const out = must(
      await owner.post("/marketing/consent", { ...stop, textVersion: "stale-version" }),
      "2xx",
      "recordMarketingConsent",
      "owner",
      "opting out never needs the current text",
    );
    expect(list(obj(out.json).channels).find((c) => c.channel === "in_app")?.value).toBe("opt_out");
    expect(list(obj(out.json).history), "history only grows").toHaveLength(h0 + 2);

    const bad: [string, Rec, number | "4xx"][] = [
      ["no channels", { ...body, channels: [] }, "4xx"],
      ["only unknown channels", { ...body, channels: ["fax"] }, "4xx"],
      ["bad value", { ...body, value: "maybe" }, "4xx"],
      ["pending_double_opt_in from staff", { ...body, value: "pending_double_opt_in" }, "4xx"],
      ["self-service source from staff", { ...body, source: "mobile_self" }, "4xx"],
      // ACA-2584: any opt-in from staff is refused before its text is read.
      ["opt-in from staff, stale text or not", { ...body, textVersion: "stale-version" }, 403],
      ["unknown person", { ...stop, userId: "usr_00000000000000000000000000" }, 404],
      [
        "missing user",
        { channels: ["in_app"], value: "opt_in", source: "console_staff", textVersion: version },
        "4xx",
      ],
    ];
    for (const [what, b, want] of bad)
      must(
        await owner.post("/marketing/consent", b),
        want,
        "recordMarketingConsent",
        "owner",
        what,
        b,
      );
    must(
      await owner.get("/marketing/consent/not-a-user"),
      404,
      "personMarketingConsent",
      "owner",
      "malformed user id",
    );
    must(
      await owner.get(`/marketing/consent/${ghost(sara!)}`),
      404,
      "personMarketingConsent",
      "owner",
      "unknown person",
    );
  });

  test("a minor athlete is never a marketing recipient", async ({ as }) => {
    const owner = await as("owner");
    const me = obj((await (await as("athlete")).get("/identity/me")).json);
    const zain = str(obj(me.user).id) || str(me.userId);
    test.skip(!zain, "cannot resolve the athlete's user id");
    const version = str(obj((await owner.get("/marketing/settings")).json).consentTextVersion);
    must(
      await owner.post("/marketing/consent", {
        userId: zain,
        channels: ["in_app"],
        value: "opt_in",
        source: "console_staff",
        textVersion: version,
      }),
      // ACA-2584 (CTO ruling): every staff opt-in is refused now (it used to be not_found here).
      403,
      "recordMarketingConsent",
      "owner",
      "staff opt-in for a minor",
    );
    const a = await as("athlete");
    must(
      await a.put("/me/marketing-consent", {
        channel: "in_app",
        value: "opt_in",
        textVersion: version,
      }),
      412,
      "setMyMarketingConsent",
      "athlete",
      "a minor cannot opt themselves in",
    );
    must(
      await a.put("/me/marketing-consent", {
        channel: "in_app",
        value: "opt_out",
        textVersion: version,
      }),
      "2xx",
      "setMyMarketingConsent",
      "athlete",
      "opting out is always allowed",
    );
  });

  test("consent roles", async ({ as, tenantB }) => {
    const owner = await as("owner");
    const sara = await contactId(owner, "Sara");
    test.skip(!sara, "Sara is not a contact");
    for (const p of CONSENT_STAFF)
      must(
        await (await as(p)).get(`/marketing/consent/${sara}`),
        "2xx",
        "personMarketingConsent",
        p,
        "consent view",
      );
    await refused(
      as,
      notIn(CONSENT_STAFF),
      (c) => c.get(`/marketing/consent/${sara}`),
      "personMarketingConsent",
      "read a person's consent",
    );
    const version = str(obj((await owner.get("/marketing/settings")).json).consentTextVersion);
    const b = {
      userId: sara,
      channels: ["in_app"],
      value: "opt_out",
      source: "console_staff",
      textVersion: version,
    };
    await refused(
      as,
      notIn(CONSENT_STAFF),
      (c) => c.post("/marketing/consent", b),
      "recordMarketingConsent",
      "record consent",
      b,
    );
    must(
      await tenantB.get(`/marketing/consent/${sara}`),
      404,
      "personMarketingConsent",
      "tenantB",
      "tenant B reads A's person",
      undefined,
      "isolation",
    );
    must(
      await tenantB.post("/marketing/consent", b),
      404,
      "recordMarketingConsent",
      "tenantB",
      "tenant B records for A's person",
      b,
      "isolation",
    );
  });

  test("self-service: a guardian reads and changes their own consent", async ({ as }) => {
    const g = await as("guardian");
    const r0 = must(
      await g.get("/me/marketing-consent"),
      "2xx",
      "myMarketingConsent",
      "guardian",
      "read",
    );
    shape(r0, "myMarketingConsent", "guardian", {
      academyName: "string",
      channels: "array",
      consentText: "object",
    });
    const version = str(obj(obj(r0.json).consentText).version);
    const was = str(list(obj(r0.json).channels).find((c) => c.channel === "push")?.value);
    cleanup.add("restore push", () =>
      g.put("/me/marketing-consent", {
        channel: "push",
        value: was === "opt_in" ? "opt_in" : "opt_out",
        textVersion: version,
      }),
    );
    const key = randomUUID();
    const on = must(
      await g.put(
        "/me/marketing-consent",
        { channel: "push", value: "opt_in", textVersion: version },
        { idempotencyKey: key },
      ),
      "2xx",
      "setMyMarketingConsent",
      "guardian",
      "opt in",
    );
    expect(list(obj(on.json).channels).find((c) => c.channel === "push")?.value).toBe("opt_in");
    must(
      await g.put(
        "/me/marketing-consent",
        { channel: "push", value: "opt_in", textVersion: version },
        { idempotencyKey: key },
      ),
      "2xx",
      "setMyMarketingConsent",
      "guardian",
      "opt in replay",
    );
    must(
      await g.put("/me/marketing-consent", {
        channel: "push",
        value: "opt_in",
        textVersion: "stale",
      }),
      412,
      "setMyMarketingConsent",
      "guardian",
      "stale text version",
    );
    const off = must(
      await g.put("/me/marketing-consent", {
        channel: "push",
        value: "opt_out",
        textVersion: version,
      }),
      "2xx",
      "setMyMarketingConsent",
      "guardian",
      "opt out",
    );
    expect(list(obj(off.json).channels).find((c) => c.channel === "push")?.value).toBe("opt_out");
    must(
      await g.put("/me/marketing-consent", {
        channel: "fax",
        value: "opt_in",
        textVersion: version,
      }),
      "4xx",
      "setMyMarketingConsent",
      "guardian",
      "unknown channel",
    );
    must(
      await g.put("/me/marketing-consent", {
        channel: "push",
        value: "maybe",
        textVersion: version,
      }),
      "4xx",
      "setMyMarketingConsent",
      "guardian",
      "bad value",
    );
    must(
      await g.put("/me/marketing-consent", { channel: "push" }),
      "4xx",
      "setMyMarketingConsent",
      "guardian",
      "missing fields",
    );
    for (const p of ALL)
      must(
        await (await as(p)).get("/me/marketing-consent"),
        "2xx",
        "myMarketingConsent",
        p,
        "everyone can read their own consent",
      );
    // Self-service changes show up in the ledger staff read, with the right source.
    const owner = await as("owner");
    const mine = obj((await g.get("/identity/me")).json);
    const uid = str(obj(mine.user).id) || str(mine.userId);
    if (uid) {
      const hist = list(obj((await owner.get(`/marketing/consent/${uid}`)).json).history);
      expect(hist.some((h) => h.source === "mobile_self" && h.channel === "push")).toBe(true);
    }
  });
});

test.describe("marketing: campaigns", () => {
  let cleanup: Cleanup;
  test.beforeEach(() => {
    cleanup = new Cleanup();
  });
  test.afterEach(async () => {
    await cleanup.run();
  });

  const make = async (owner: ApiClient, over: Rec = {}): Promise<Rec> => {
    const r = must(
      await owner.post("/marketing/campaigns", campaignBody(over)),
      "2xx",
      "createCampaign",
      "owner",
      "create campaign",
      over,
    );
    const c = obj(r.json);
    cleanup.add(`cancel ${c.id}`, async () => {
      const cur = obj((await owner.get(`/marketing/campaigns/${c.id}`)).json);
      if (cur.state === "draft" || cur.state === "scheduled" || cur.state === "awaiting_approval")
        return owner.put(`/marketing/campaigns/${c.id}/cancel`, { version: cur.version });
    });
    return c;
  };

  test("draft lifecycle: create, read, list, edit with versions", async ({ as }) => {
    const owner = await as("owner");
    const key = randomUUID();
    const body = campaignBody();
    const r = must(
      await owner.post("/marketing/campaigns", body, { idempotencyKey: key }),
      "2xx",
      "createCampaign",
      "owner",
      "create",
      body,
    );
    shape(r, "createCampaign", "owner", {
      id: "string",
      name: "string",
      kind: "string",
      state: "string",
      channels: "array",
      audienceLabel: "string",
      recipients: "number",
      createdAt: "string",
      results: "object",
      version: "number",
      can: "object",
      content: "object",
      audience: "object",
      nextSendTimes: "array",
      approvalRequired: "boolean",
    });
    const c = obj(r.json);
    cleanup.add("cancel", async () =>
      owner.put(`/marketing/campaigns/${c.id}/cancel`, {
        version: obj((await owner.get(`/marketing/campaigns/${c.id}`)).json).version,
      }),
    );
    expect(str(c.id)).toMatch(/^mca_/);
    expect(c.state).toBe("draft");
    expect(c.version).toBe(1);
    expect(obj(c.can)).toMatchObject({ edit: true, send: true, cancel: true });
    const replay = must(
      await owner.post("/marketing/campaigns", body, { idempotencyKey: key }),
      "2xx",
      "createCampaign",
      "owner",
      "create replay",
    );
    expect(obj(replay.json).id, "same key, one campaign").toBe(c.id);

    const got = must(
      await owner.get(`/marketing/campaigns/${c.id}`),
      "2xx",
      "campaign",
      "owner",
      "get",
    );
    expect(obj(got.json).name).toBe(body.name);
    const drafts = await owner.get("/marketing/campaigns", {
      query: { state: "draft", limit: 100 },
    });
    expect(list(obj(drafts.json).items).map((x) => x.id)).toContain(c.id);
    for (const x of list(obj(drafts.json).items)) expect(x.state).toBe("draft");

    const up = must(
      await owner.patch(`/marketing/campaigns/${c.id}`, {
        version: 1,
        name: `${body.name}-v2`,
        content: content({ default: { en: { title: "Edited", body: "Edited body." } } }),
      }),
      "2xx",
      "updateCampaign",
      "owner",
      "edit",
    );
    expect(obj(up.json).version, "each edit bumps the version").toBe(2);
    expect(obj(up.json).name).toBe(`${body.name}-v2`);
    must(
      await owner.patch(`/marketing/campaigns/${c.id}`, { version: 1, name: "stale write" }),
      409,
      "updateCampaign",
      "owner",
      "stale version",
    );
    expect(
      obj((await owner.get(`/marketing/campaigns/${c.id}`)).json).name,
      "the stale write changed nothing",
    ).toBe(`${body.name}-v2`);
    must(
      await owner.patch(`/marketing/campaigns/${c.id}`, { version: 2, name: "x" }),
      "4xx",
      "updateCampaign",
      "owner",
      "name too short",
    );
    must(
      await owner.patch(`/marketing/campaigns/${c.id}`, { version: 2, channels: ["fax"] }),
      "4xx",
      "updateCampaign",
      "owner",
      "unknown channel",
    );
    must(
      await owner.patch(`/marketing/campaigns/${c.id}`, {
        version: 2,
        content: content({ default: { en: { title: "t", body: "Hi {{child_name}}" } } }),
      }),
      "4xx",
      "updateCampaign",
      "owner",
      "child name placeholder",
    );
    must(
      await owner.patch(`/marketing/campaigns/${c.id}`, { name: "no version" }),
      "4xx",
      "updateCampaign",
      "owner",
      "missing version",
    );
  });

  test("pagination walks campaigns without repeats; bad cursor is a 4xx", async ({ as }) => {
    const owner = await as("owner");
    await make(owner);
    await make(owner);
    const p1 = must(
      await owner.get("/marketing/campaigns", { query: { limit: 1 } }),
      "2xx",
      "campaigns",
      "owner",
      "page 1",
    );
    expect(list(obj(p1.json).items)).toHaveLength(1);
    expect(typeof obj(p1.json).nextCursor).toBe("string");
    const p2 = must(
      await owner.get("/marketing/campaigns", {
        query: { limit: 1, cursor: str(obj(p1.json).nextCursor) },
      }),
      "2xx",
      "campaigns",
      "owner",
      "page 2",
    );
    expect(list(obj(p2.json).items)[0]?.id).not.toBe(list(obj(p1.json).items)[0]?.id);
    must(
      await owner.get("/marketing/campaigns", { query: { cursor: "garbage" } }),
      400,
      "campaigns",
      "owner",
      "malformed cursor",
    );
    must(
      await owner.get("/marketing/campaigns", { query: { limit: 100000 } }),
      "2xx",
      "campaigns",
      "owner",
      "limit is capped",
    );
    must(
      await owner.get("/marketing/campaigns", { query: { state: "nonsense" } }),
      noServerError,
      "campaigns",
      "owner",
      "unknown state filter",
    );
  });

  test("campaign validation", async ({ as }) => {
    const owner = await as("owner");
    const bad: [string, Rec][] = [
      ["name too short", campaignBody({ name: "x" })],
      ["name over 120", campaignBody({ name: "n".repeat(121) })],
      ["unknown kind", campaignBody({ kind: "mass" })],
      ["single without people", campaignBody({ kind: "single" })],
      ["no channels", campaignBody({ channels: [] })],
      ["unknown channel", campaignBody({ channels: ["fax"] })],
      ["duplicate channels", campaignBody({ channels: ["in_app", "in_app"] })],
      ["no content", campaignBody({ content: {} })],
      [
        "child name placeholder",
        campaignBody({
          content: content({ default: { en: { title: "t", body: "Hi {{child_name}}" } } }),
        }),
      ],
      ["unknown audience id", campaignBody({ audience: undefined, audienceId: "nope" })],
      ["unknown template id", campaignBody({ templateId: "nope" })],
      ["audience of the wrong type", campaignBody({ audience: "everyone" })],
    ];
    for (const [what, b] of bad)
      must(await owner.post("/marketing/campaigns", b), "4xx", "createCampaign", "owner", what, b);
    must(
      await owner.post("/marketing/campaigns", { name: "only a name" }),
      "4xx",
      "createCampaign",
      "owner",
      "missing fields",
    );
    must(
      await owner.call("POST", "/marketing/campaigns", { rawBody: "{nope" }),
      "4xx",
      "createCampaign",
      "owner",
      "malformed JSON",
    );
    must(
      await owner.get("/marketing/campaigns/nope"),
      404,
      "campaign",
      "owner",
      "malformed campaign id",
    );
    must(
      await owner.get("/marketing/campaigns/nope/results"),
      404,
      "campaignResults",
      "owner",
      "results of a malformed id",
    );
    must(
      await owner.put("/marketing/campaigns/nope/cancel", { version: 1 }),
      404,
      "cancelCampaign",
      "owner",
      "cancel a malformed id",
    );
  });

  test("schedule validation and the no-recipients guard", async ({ as }) => {
    const owner = await as("owner");
    const c = await make(owner, {
      audience: filters({ languages: ["ru"], consentChannels: ["in_app"], teamIds: [] }),
    });
    const path = `/marketing/campaigns/${c.id}/schedule`;
    const bad: [string, Rec][] = [
      ["time in the past", { kind: "at", at: "2020-01-01T10:00:00Z" }],
      ["time not a date", { kind: "at", at: "tomorrow" }],
      ["weekly with no days", { kind: "weekly", days: [], time: "10:00" }],
      ["weekly with day 9", { kind: "weekly", days: [9], time: "10:00" }],
      ["weekly with a bad time", { kind: "weekly", days: [1], time: "ten" }],
      ["weekly with a bad end date", { kind: "weekly", days: [1], time: "10:00", until: "later" }],
      ["unknown kind", { kind: "sometime" }],
    ];
    for (const [what, schedule] of bad)
      must(
        await owner.put(path, { version: 1, schedule }),
        "4xx",
        "scheduleCampaign",
        "owner",
        what,
        schedule,
      );
    must(
      await owner.put(path, { schedule: { kind: "now" } }),
      "4xx",
      "scheduleCampaign",
      "owner",
      "missing version",
    );
    must(
      await owner.put(path, { version: 9, schedule: { kind: "at", at: inDays(30) } }),
      409,
      "scheduleCampaign",
      "owner",
      "stale version",
    );
    expect(
      obj((await owner.get(`/marketing/campaigns/${c.id}`)).json).state,
      "a failed schedule leaves the draft alone",
    ).toBe("draft");
    // Nobody speaks Russian and opted in on in_app in the seed: nothing reachable, nothing queued.
    const none = await owner.put(path, { version: 1, schedule: { kind: "at", at: inDays(30) } });
    must(
      none,
      (s) => s === 412 || s === 200,
      "scheduleCampaign",
      "owner",
      "an audience with nobody reachable",
    );
    if (none.status === 200)
      expect(
        Number(obj(none.json).recipients),
        "a campaign must never be scheduled for nobody",
      ).toBeGreaterThan(0);
  });

  test("schedule, then cancel; closed campaigns refuse everything", async ({ as }) => {
    const owner = await as("owner");
    const ids = await optIn(as, cleanup, ["Sara", "Khalid"]);
    test.skip(ids.length === 0, "no seeded guardians to opt in");
    const settings = obj((await owner.get("/marketing/settings")).json);
    const c = await make(owner);
    const preview = obj(
      (
        await owner.post("/marketing/audiences/preview", {
          filters: c.audience,
          channels: ["in_app"],
        })
      ).json,
    );
    test.skip(Number(obj(preview.reachable).in_app) < 1, "nobody reachable on in_app");
    const needsApproval =
      Number(obj(preview.reachable).in_app) > Number(settings.approvalThreshold);
    test.skip(
      needsApproval,
      "audience exceeds the approval threshold; the approval test covers this",
    );

    const key = randomUUID();
    const body = { version: 1, schedule: { kind: "at", at: inDays(30) } };
    const s = must(
      await owner.put(`/marketing/campaigns/${c.id}/schedule`, body, { idempotencyKey: key }),
      "2xx",
      "scheduleCampaign",
      "owner",
      "schedule",
    );
    const sc = obj(s.json);
    expect(sc.state).toBe("scheduled");
    expect(Number(sc.recipients)).toBeGreaterThan(0);
    expect(list(sc.nextSendTimes).length, "the console shows upcoming send times").toBeGreaterThan(
      0,
    );
    expect(obj(sc.can).edit, "a scheduled campaign is not editable").toBe(false);
    const replay = must(
      await owner.put(`/marketing/campaigns/${c.id}/schedule`, body, { idempotencyKey: key }),
      "2xx",
      "scheduleCampaign",
      "owner",
      "schedule replay",
    );
    expect(obj(replay.json).version, "same key, applied once").toBe(sc.version);

    must(
      await owner.patch(`/marketing/campaigns/${c.id}`, {
        version: sc.version,
        name: "edit while scheduled",
      }),
      412,
      "updateCampaign",
      "owner",
      "edit a scheduled campaign",
    );
    must(
      await owner.put(`/marketing/campaigns/${c.id}/schedule`, {
        version: sc.version,
        schedule: { kind: "at", at: inDays(40) },
      }),
      412,
      "scheduleCampaign",
      "owner",
      "schedule twice",
    );
    must(
      await owner.put(`/marketing/campaigns/${c.id}/approve`, { version: sc.version }),
      412,
      "approveCampaign",
      "owner",
      "approve a campaign that is not waiting",
    );
    must(
      await owner.put(`/marketing/campaigns/${c.id}/cancel`, { version: 1 }),
      409,
      "cancelCampaign",
      "owner",
      "cancel with a stale version",
    );
    const cancelled = must(
      await owner.put(`/marketing/campaigns/${c.id}/cancel`, { version: sc.version }),
      "2xx",
      "cancelCampaign",
      "owner",
      "cancel",
    );
    expect(obj(cancelled.json).state).toBe("cancelled");
    expect(obj(cancelled.json).cancelledAt).toBeTruthy();
    const cv = Number(obj(cancelled.json).version);
    must(
      await owner.put(`/marketing/campaigns/${c.id}/cancel`, { version: cv }),
      412,
      "cancelCampaign",
      "owner",
      "cancel a cancelled campaign",
    );
    must(
      await owner.put(`/marketing/campaigns/${c.id}/schedule`, {
        version: cv,
        schedule: { kind: "at", at: inDays(30) },
      }),
      412,
      "scheduleCampaign",
      "owner",
      "schedule a cancelled campaign",
    );
    must(
      await owner.patch(`/marketing/campaigns/${c.id}`, { version: cv, name: "revive" }),
      412,
      "updateCampaign",
      "owner",
      "edit a cancelled campaign",
    );
    const res = must(
      await owner.get(`/marketing/campaigns/${c.id}/results`),
      "2xx",
      "campaignResults",
      "owner",
      "results",
    );
    shape(res, "campaignResults", "owner", {
      campaignId: "string",
      state: "string",
      results: "object",
      recent: "array",
      updatedAt: "string",
    });
    expect(obj(res.json).state).toBe("cancelled");
    expect(obj(obj(res.json).results).sent, "a cancelled campaign sent nothing").toBe(0);
  });

  test("over the approval threshold: a different member approves", async ({ as }) => {
    const owner = await as("owner");
    const admin = await as("admin");
    const ids = await optIn(as, cleanup, ["Sara", "Khalid"]);
    test.skip(ids.length < 2, "need two seeded guardians");
    const cur = obj((await owner.get("/marketing/settings")).json);
    cleanup.add("restore threshold", async () => {
      const now = obj((await owner.get("/marketing/settings")).json);
      return owner.patch("/marketing/settings", {
        version: now.version,
        approvalThreshold: cur.approvalThreshold,
      });
    });
    must(
      await owner.patch("/marketing/settings", { version: cur.version, approvalThreshold: 1 }),
      "2xx",
      "updateMarketingSettings",
      "owner",
      "lower the threshold to 1",
    );

    const c = await make(owner);
    const s = must(
      await owner.put(`/marketing/campaigns/${c.id}/schedule`, {
        version: 1,
        schedule: { kind: "at", at: inDays(30) },
      }),
      "2xx",
      "scheduleCampaign",
      "owner",
      "schedule over the threshold",
    );
    expect(obj(s.json).state, "over the threshold it waits").toBe("awaiting_approval");
    expect(obj(s.json).approvalRequired).toBe(true);
    expect(obj(obj(s.json).can).approve, "the requester cannot approve their own").toBe(false);
    const v = Number(obj(s.json).version);

    must(
      await owner.put(`/marketing/campaigns/${c.id}/approve`, { version: v }),
      403,
      "approveCampaign",
      "owner",
      "the requester approves their own campaign",
    );
    must(
      await admin.put(`/marketing/campaigns/${c.id}/approve`, { version: v - 1 }),
      409,
      "approveCampaign",
      "admin",
      "stale version",
    );
    await refused(
      as,
      notIn(MKT),
      (x) => x.put(`/marketing/campaigns/${c.id}/approve`, { version: v }),
      "approveCampaign",
      "approve a campaign",
    );
    const key = randomUUID();
    const ok = must(
      await admin.put(
        `/marketing/campaigns/${c.id}/approve`,
        { version: v },
        { idempotencyKey: key },
      ),
      "2xx",
      "approveCampaign",
      "admin",
      "approve",
    );
    expect(obj(ok.json).state).toBe("scheduled");
    expect(obj(ok.json).approvedByName).toBeTruthy();
    const replay = must(
      await admin.put(
        `/marketing/campaigns/${c.id}/approve`,
        { version: v },
        { idempotencyKey: key },
      ),
      "2xx",
      "approveCampaign",
      "admin",
      "approve replay",
    );
    expect(obj(replay.json).version, "same key, applied once").toBe(obj(ok.json).version);
    must(
      await admin.put(`/marketing/campaigns/${c.id}/approve`, {
        version: Number(obj(ok.json).version),
      }),
      412,
      "approveCampaign",
      "admin",
      "approve twice",
    );
    must(
      await admin.put(`/marketing/campaigns/${c.id}/cancel`, {
        version: Number(obj(ok.json).version),
      }),
      "2xx",
      "cancelCampaign",
      "admin",
      "a different member may cancel it",
    );
  });

  test("editing an awaiting-approval campaign sends it back to draft", async ({ as }) => {
    const owner = await as("owner");
    const ids = await optIn(as, cleanup, ["Sara", "Khalid"]);
    test.skip(ids.length < 2, "need two seeded guardians");
    const cur = obj((await owner.get("/marketing/settings")).json);
    cleanup.add("restore threshold", async () => {
      const now = obj((await owner.get("/marketing/settings")).json);
      return owner.patch("/marketing/settings", {
        version: now.version,
        approvalThreshold: cur.approvalThreshold,
      });
    });
    await owner.patch("/marketing/settings", { version: cur.version, approvalThreshold: 1 });
    const c = await make(owner);
    const s = obj(
      (
        await owner.put(`/marketing/campaigns/${c.id}/schedule`, {
          version: 1,
          schedule: { kind: "at", at: inDays(30) },
        })
      ).json,
    );
    test.skip(s.state !== "awaiting_approval", "did not reach awaiting approval");
    const back = must(
      await owner.patch(`/marketing/campaigns/${c.id}`, {
        version: s.version,
        name: unique("renamed"),
      }),
      "2xx",
      "updateCampaign",
      "owner",
      "edit while awaiting approval",
    );
    expect(obj(back.json).state, "an edit withdraws the request").toBe("draft");
    expect(obj(back.json).approvedByName ?? null).toBeNull();
  });

  test("test-send validation, role and rate shape", async ({ as }) => {
    const owner = await as("owner");
    const c = await make(owner);
    const path = `/marketing/campaigns/${c.id}/test-send`;
    must(
      await owner.post(path, { channels: [], locale: "en" }),
      "4xx",
      "testSendCampaign",
      "owner",
      "no channels",
    );
    must(
      await owner.post(path, { channels: ["fax"], locale: "en" }),
      "4xx",
      "testSendCampaign",
      "owner",
      "unknown channel",
    );
    must(
      await owner.post(path, { channels: ["in_app"] }),
      "4xx",
      "testSendCampaign",
      "owner",
      "missing locale",
    );
    const ok = must(
      await owner.post(path, { channels: ["in_app"], locale: "ar" }),
      "2xx",
      "testSendCampaign",
      "owner",
      "test send to myself",
    );
    shape(ok, "testSendCampaign", "owner", { results: "array" });
    for (const r of list(obj(ok.json).results))
      expect(["sent", "skipped", "failed"]).toContain(str(r.status));
    must(
      await owner.post(`/marketing/campaigns/${ghost(str(c.id))}/test-send`, {
        channels: ["in_app"],
        locale: "en",
      }),
      404,
      "testSendCampaign",
      "owner",
      "unknown campaign",
    );
    await refused(
      as,
      notIn(MKT),
      (x) => x.post(path, { channels: ["in_app"], locale: "en" }),
      "testSendCampaign",
      "test-send",
    );
  });

  test("a single send names the household", async ({ as }) => {
    const owner = await as("owner");
    const sara = await contactId(owner, "Sara");
    test.skip(!sara, "Sara is not a contact");
    const c = await make(owner, {
      kind: "single",
      audience: filters({ personas: [], userIds: [sara] }),
    });
    expect(c.kind).toBe("single");
    expect(obj(c.audience).userIds).toEqual([sara]);
    must(
      await owner.patch(`/marketing/campaigns/${c.id}`, {
        version: c.version,
        audience: filters({ personas: [], userIds: [] }),
      }),
      "4xx",
      "updateCampaign",
      "owner",
      "a single send cannot lose its people",
    );
  });

  test("tenant B cannot read, edit, schedule or cancel A's campaign", async ({ as, tenantB }) => {
    const owner = await as("owner");
    const c = await make(owner);
    must(
      await tenantB.get(`/marketing/campaigns/${c.id}`),
      404,
      "campaign",
      "tenantB",
      "read",
      undefined,
      "isolation",
    );
    must(
      await tenantB.get(`/marketing/campaigns/${c.id}/results`),
      404,
      "campaignResults",
      "tenantB",
      "results",
      undefined,
      "isolation",
    );
    must(
      await tenantB.patch(`/marketing/campaigns/${c.id}`, { version: 1, name: "hijacked" }),
      404,
      "updateCampaign",
      "tenantB",
      "edit",
      undefined,
      "isolation",
    );
    must(
      await tenantB.put(`/marketing/campaigns/${c.id}/schedule`, {
        version: 1,
        schedule: { kind: "now" },
      }),
      404,
      "scheduleCampaign",
      "tenantB",
      "schedule",
      undefined,
      "isolation",
    );
    must(
      await tenantB.put(`/marketing/campaigns/${c.id}/approve`, { version: 1 }),
      404,
      "approveCampaign",
      "tenantB",
      "approve",
      undefined,
      "isolation",
    );
    must(
      await tenantB.put(`/marketing/campaigns/${c.id}/cancel`, { version: 1 }),
      404,
      "cancelCampaign",
      "tenantB",
      "cancel",
      undefined,
      "isolation",
    );
    must(
      await tenantB.post(`/marketing/campaigns/${c.id}/test-send`, {
        channels: ["in_app"],
        locale: "en",
      }),
      404,
      "testSendCampaign",
      "tenantB",
      "test-send",
      undefined,
      "isolation",
    );
    const bl = await tenantB.get("/marketing/campaigns", {
      query: { limit: 100, tenantId: "ignored" },
    });
    expect(
      list(obj(bl.json).items).map((x) => x.id),
      "A's campaigns are not in B's list",
    ).not.toContain(c.id);
    expect(obj((await owner.get(`/marketing/campaigns/${c.id}`)).json).name, "unchanged").toBe(
      c.name,
    );
  });
});

test.describe("marketing: settings and reports", () => {
  test("settings: versioned, bounded by the legal floor, restorable", async ({ as }) => {
    const owner = await as("owner");
    const r0 = must(
      await owner.get("/marketing/settings"),
      "2xx",
      "marketingSettings",
      "owner",
      "read",
    );
    shape(r0, "marketingSettings", "owner", {
      emailFromName: "string",
      consentTextVersion: "string",
      consentText: "object",
      quietHours: "object",
      frequencyCap: "number",
      approvalThreshold: "number",
      timezone: "string",
      canEdit: "boolean",
      version: "number",
    });
    const cur = obj(r0.json);
    const v = Number(cur.version);
    const bad: [string, Rec][] = [
      ["quiet hours start after 21:00", { quietHours: { start: "22:00", end: "08:00" } }],
      ["quiet hours end before 07:00", { quietHours: { start: "21:00", end: "06:00" } }],
      ["quiet hours not times", { quietHours: { start: "evening", end: "morning" } }],
      ["frequency cap 0", { frequencyCap: 0 }],
      ["frequency cap 8", { frequencyCap: 8 }],
      ["fractional cap", { frequencyCap: 2.5 }],
      ["threshold 0", { approvalThreshold: 0 }],
      ["threshold over 100,000", { approvalThreshold: 100001 }],
    ];
    for (const [what, b] of bad)
      must(
        await owner.patch("/marketing/settings", { version: v, ...b }),
        "4xx",
        "updateMarketingSettings",
        "owner",
        what,
        b,
      );
    must(
      await owner.patch("/marketing/settings", { frequencyCap: 3 }),
      "4xx",
      "updateMarketingSettings",
      "owner",
      "missing version",
    );
    must(
      await owner.patch("/marketing/settings", { version: v + 7, frequencyCap: 3 }),
      409,
      "updateMarketingSettings",
      "owner",
      "stale version",
    );

    const next = Number(cur.frequencyCap) === 4 ? 5 : 4;
    try {
      const key = randomUUID();
      const ok = must(
        await owner.patch(
          "/marketing/settings",
          { version: v, frequencyCap: next },
          { idempotencyKey: key },
        ),
        "2xx",
        "updateMarketingSettings",
        "owner",
        "change the cap",
      );
      expect(obj(ok.json).frequencyCap).toBe(next);
      expect(obj(ok.json).version).toBe(v + 1);
      const replay = must(
        await owner.patch(
          "/marketing/settings",
          { version: v, frequencyCap: next },
          { idempotencyKey: key },
        ),
        "2xx",
        "updateMarketingSettings",
        "owner",
        "replay",
      );
      expect(obj(replay.json).version, "same key, applied once").toBe(v + 1);
      expect(obj((await owner.get("/marketing/settings")).json).frequencyCap, "persisted").toBe(
        next,
      );
    } finally {
      const now = obj((await owner.get("/marketing/settings")).json);
      await owner.patch("/marketing/settings", {
        version: now.version,
        frequencyCap: cur.frequencyCap,
      });
    }
  });

  test("reports: months, CSV export, bad ranges", async ({ as }) => {
    const owner = await as("owner");
    const r = must(
      await owner.get("/marketing/reports"),
      "2xx",
      "marketingReport",
      "owner",
      "default range",
    );
    shape(r, "marketingReport", "owner", { from: "string", to: "string", rows: "array" });
    expect(str(obj(r.json).from)).toMatch(/^\d{4}-\d{2}$/);
    const csv = must(
      await owner.get("/marketing/reports/export"),
      "2xx",
      "marketingReportCsv",
      "owner",
      "export",
    );
    // Row 20.14: the export is a background job; the file arrives with the finished job.
    shape(csv, "marketingReportCsv", "owner", { jobId: "string" });
    must(
      await owner.get("/marketing/reports", { query: { from: "2026-13", to: "2026-14" } }),
      "4xx",
      "marketingReport",
      "owner",
      "month 13",
    );
    must(
      await owner.get("/marketing/reports", { query: { from: "2026-12", to: "2026-01" } }),
      "4xx",
      "marketingReport",
      "owner",
      "from after to",
    );
    must(
      await owner.get("/marketing/reports", { query: { from: "last month" } }),
      "4xx",
      "marketingReport",
      "owner",
      "not a month",
    );
    must(
      await owner.get("/marketing/reports/export", { query: { from: "nope" } }),
      "4xx",
      "marketingReportCsv",
      "owner",
      "export bad range",
    );
    must(
      await owner.get("/marketing/reports", { query: { from: "2026-01", to: "2026-12" } }),
      "2xx",
      "marketingReport",
      "owner",
      "explicit range",
    );
  });

  test("the public unsubscribe link rejects garbage tokens without leaking", async ({ anon }) => {
    const r = await anon.call("GET", "/marketing/unsubscribe/not-a-real-token");
    must(r, (s) => s >= 200 && s < 500, "unsubscribe", "anon", "garbage token");
    expect(r.text, "no stack trace or SQL in the response").not.toMatch(
      /at \w+ \(|SELECT |error:|node_modules/i,
    );
    const p = await anon.call("POST", "/marketing/unsubscribe/not-a-real-token", { body: {} });
    must(p, (s) => s < 500, "unsubscribe", "anon", "POST with a garbage token");
  });
});
