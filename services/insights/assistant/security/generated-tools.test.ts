import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { defaultFlags, FLAG_CATALOGUE, overrideRefusal } from "@academorix/api";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { endpointOf, generatedToolRefusal, type GeneratedToolSpec } from "../agent/tools/generated";
import { GENERATED_TOOLS, GENERATED_TOOL_NAMES } from "../generated/tool-table";
import settingsDefinition, {
  GENERATED_TOOLS_ON_KEY,
  generatedToolsOnError,
  parseGeneratedToolsOn,
} from "../settings";
import { tenantArgumentPaths } from "./deputy-rules";
import {
  channelWriteRefusal,
  NEVER_TOOL_SERVICES,
  rowService,
  toolKind,
  toolRowRefusal,
  type CatalogueRow,
} from "./safety-lines";
import { fieldPathRefusal } from "./tool-output";

/*
 * ACA-2721 done-when, threat SL: the denylist test over the generated tools
 * (generated/tool-table.ts, from docs/api/mcp-manifest.json). It fails on any L3 or L4 row, any
 * sensitive row, any row of the never-tool services (medical, safeguarding and the rest of
 * care/safety, documents and signatures, messaging, marketing, audit, identity, support), any
 * never-pattern (payroll and bank, exports, pickup, consents, message sends, deletes, secrets),
 * any output field classed special or secret (or personal, a name, a contact, free text …) judged
 * where it sits (a bare `name` under `taggedAthletes`, in a `pickupList` or at the top of a
 * visitor's answer is a person's), any write that reaches people outside the app with free text
 * the model writes (a plan note sent to coaches, a notification template's subject and body), any
 * tenant or scope argument, and any tool on by default. Each rule is also shown to fail on a row
 * planted for it, so the test can't pass by checking nothing.
 */

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");

const RowSchema = z.object({
  key: z.string(),
  name: z.string(),
  source: z.string(),
  write: z.boolean().nullable(),
  risk: z.string().nullable(),
  riskSource: z.enum(["permission", "declared", "unknown"]).nullable().optional(),
  sensitive: z.boolean(),
  actors: z.array(z.string()),
  endpoint: z.object({
    expose: z.boolean(),
    auth: z.boolean(),
    path: z.string().optional(),
    method: z.string().optional(),
  }),
  tool: z
    .object({ name: z.string(), default: z.boolean(), fields: z.array(z.string()).optional() })
    .nullable(),
});
const catalogue = z
  .object({ actions: z.array(RowSchema) })
  .parse(JSON.parse(readFileSync(resolve(root, "docs/api/actions.json"), "utf8"))).actions;
const byKey = new Map(catalogue.map((r) => [r.key, r]));

const FieldClasses = z.object({
  services: z.record(
    z.string(),
    z.object({
      entities: z.union([
        z.record(z.string(), z.object({ fields: z.record(z.string(), z.string()) })),
        z.number(),
      ]),
    }),
  ),
});
const fieldClasses = FieldClasses.parse(
  JSON.parse(readFileSync(resolve(root, "docs/privacy/field-classes.json"), "utf8")),
).services;

function classesOf(service: string) {
  const special = new Set<string>();
  const personal = new Set<string>();
  const entities = fieldClasses[service]?.entities;
  if (typeof entities === "object")
    for (const e of Object.values(entities))
      for (const [f, c] of Object.entries(e.fields)) {
        if (c === "special" || c === "secret") special.add(f);
        if (c === "special" || c === "secret" || c === "personal") personal.add(f);
      }
  return { special, personal };
}

const Manifest = z.object({
  actions: z.array(
    z.object({
      key: z.string(),
      source: z.string(),
      effects: z.array(z.string()),
      tool: z.object({ name: z.string(), fields: z.array(z.string()).optional() }),
    }),
  ),
});
const manifest = Manifest.parse(
  JSON.parse(readFileSync(resolve(root, "docs/api/mcp-manifest.json"), "utf8")),
).actions.filter((a) => a.source === "generated");

/** The property names an input schema declares, as an object skeleton. */
function skeleton(s: GeneratedToolSpec["input"] | undefined): unknown {
  if (!s) return 1;
  if (s.properties)
    return Object.fromEntries(Object.entries(s.properties).map(([k, v]) => [k, skeleton(v)]));
  if (s.items) return [skeleton(s.items)];
  return 1;
}

/**
 * Every line a table crosses, judged against the catalogue (not the table's own copy of a row):
 * the denylist itself. Empty for the committed table; never empty for a row planted to cross one.
 */
function violations(
  table: readonly GeneratedToolSpec[],
  rows: ReadonlyMap<string, CatalogueRow>,
): string[] {
  const out: string[] = [];
  const names = new Set<string>();
  for (const spec of table) {
    const at = `${spec.name} (${spec.key})`;
    if (names.has(spec.name)) out.push(`${at}: duplicate name`);
    names.add(spec.name);
    const row = rows.get(spec.key);
    if (!row) {
      out.push(`${at}: not in the catalogue`);
      continue;
    }
    if (row.risk === "L3" || row.risk === "L4") out.push(`${at}: ${row.risk}`);
    if (!["L0", "L1", "L2"].includes(spec.risk)) out.push(`${at}: table risk ${spec.risk}`);
    if (row.sensitive) out.push(`${at}: sensitive`);
    const service = rowService(row);
    if (NEVER_TOOL_SERVICES.includes(service) || NEVER_TOOL_SERVICES.includes(rowService(spec)))
      out.push(`${at}: never-tool service ${service}`);
    const classes = classesOf(service);
    const refusal = toolRowRefusal(row, classes.special);
    if (refusal) out.push(`${at}: ${refusal}`);
    const kind = toolKind(row);
    if (kind === null || kind !== spec.kind) out.push(`${at}: kind ${spec.kind}, lines ${kind}`);
    if (spec.default !== false) out.push(`${at}: on by default`);
    const own = generatedToolRefusal(spec);
    if (own) out.push(`${at}: ${own}`);
    // The catalogue's write flag with the manifest's effects (not the table's own copy).
    const effects = manifestEffects.get(spec.key) ?? spec.effects;
    const channel = channelWriteRefusal({ write: row.write, effects, input: spec.input });
    if (channel) out.push(`${at}: ${channel}`);
    const endpoint = endpointOf(spec.key);
    for (const f of spec.fields) {
      const r = fieldPathRefusal(f, classes, endpoint);
      if (r) out.push(`${at}: field ${f} (${r})`);
    }
    const tenant = tenantArgumentPaths(skeleton(spec.input));
    if (tenant.length) out.push(`${at}: tenant argument ${tenant.join(", ")}`);
    if (!spec.description.trim()) out.push(`${at}: no description`);
  }
  return out;
}

const catalogueMap: ReadonlyMap<string, CatalogueRow> = byKey;
const manifestEffects: ReadonlyMap<string, readonly string[]> = new Map(
  manifest.map((a) => [a.key, a.effects]),
);

describe("the generated tools cross no safety line (the denylist test)", () => {
  it("the committed table has tools, and none crosses a line", () => {
    expect(GENERATED_TOOLS.length).toBeGreaterThan(100);
    expect(violations(GENERATED_TOOLS, catalogueMap)).toEqual([]);
  });

  it("is exactly the manifest's generated rows, with the same output allow-lists", () => {
    expect([...GENERATED_TOOL_NAMES].sort()).toEqual(manifest.map((a) => a.tool.name).sort());
    const fields = new Map(manifest.map((a) => [a.tool.name, a.tool.fields ?? null]));
    for (const t of GENERATED_TOOLS) expect(fields.get(t.name), t.name).toEqual([...t.fields]);
  });

  it("only L0-L1 reads and approved acts; every tool has a description and an allow-list", () => {
    const readsAboveL1 = GENERATED_TOOLS.filter(
      (t) => t.kind === "read" && t.risk !== "L0" && t.risk !== "L1",
    ).map((t) => t.name);
    expect(readsAboveL1).toEqual([]);
    for (const t of GENERATED_TOOLS) {
      expect(["L0", "L1", "L2"], t.name).toContain(t.risk);
      expect(t.description.length, t.name).toBeGreaterThan(0);
      expect(Array.isArray(t.fields), t.name).toBe(true);
      expect(t.default, t.name).toBe(false);
    }
  });

  it("no tool lives in a never-tool service or names one of its areas", () => {
    const services = new Set(GENERATED_TOOLS.map((t) => rowService(t)));
    for (const s of NEVER_TOOL_SERVICES) expect(services.has(s), s).toBe(false);
    for (const t of GENERATED_TOOLS)
      expect(t.key, t.name).not.toMatch(
        /medical|safeguard|pickup|payroll|payslip|iban|bank|export|signature|e-?sign|consent|messag|document/i,
      );
  });
});

describe("the denylist test fails on every row it must refuse", () => {
  const found = GENERATED_TOOLS.find((t) => t.kind === "read");
  if (!found) throw new Error("the table has no read tool");
  const foundRow = byKey.get(found.key);
  if (!foundRow) throw new Error(`${found.key} is not in the catalogue`);
  const base: GeneratedToolSpec = found;
  const baseRow: CatalogueRow = foundRow;

  /** The table plus one planted tool, with its catalogue row. */
  function planted(spec: Partial<GeneratedToolSpec>, row: Partial<CatalogueRow>): string[] {
    const s: GeneratedToolSpec = { ...base, name: "planted_tool", key: "planted.row", ...spec };
    const r: CatalogueRow = { ...baseRow, key: s.key, name: "row", source: s.source, ...row };
    const rows = new Map(catalogueMap);
    rows.set(s.key, r);
    return violations([...GENERATED_TOOLS, s], rows).filter((v) => v.startsWith("planted_tool"));
  }

  it("any L3 or L4 row", () => {
    expect(planted({ risk: "L3" }, { risk: "L3" }).length).toBeGreaterThan(0);
    expect(planted({}, { risk: "L4" }).length).toBeGreaterThan(0);
    expect(planted({}, { risk: "L1", riskSource: "unknown" }).length).toBeGreaterThan(0);
  });

  it("any sensitive row", () => {
    expect(planted({}, { sensitive: true })).toContain("planted_tool (planted.row): sensitive");
  });

  it("the named services: medical, safeguarding, messaging, documents and signatures", () => {
    for (const service of [
      "care/medical",
      "care/safety",
      "comms/messaging",
      "care/documents",
      "comms/marketing",
      "platform/audit",
      "platform/identity",
      "platform/support",
    ]) {
      const source = `services/${service}/api.ts`;
      expect(planted({ source }, { source }).length, service).toBeGreaterThan(0);
    }
  });

  it("pickup, payroll and bank details, exports, documents, signatures, consents, message sends", () => {
    for (const key of [
      "frontdesk.pickupCodes",
      "finance.payrollRun",
      "finance.payslips",
      "finance.staffBankDetails",
      "reports.exportAttendance",
      "people.rosterCsv",
      "people.verifyDocument",
      "people.requestESign",
      "people.setConsents",
      "people.messageLeads",
      "people.deleteAthlete",
    ])
      expect(planted({ key }, { key }).length, key).toBeGreaterThan(0);
  });

  it("any output field classed special or secret, or a name, contact or free text", () => {
    for (const f of [
      "allergies",
      "medicalNotes",
      "inviteToken",
      "athletes[].firstName",
      "guardian.email",
      "coachNote",
      "photoUrl",
    ])
      expect(planted({ fields: [...base.fields, f] }, {}).length, f).toBeGreaterThan(0);
  });

  it("a person's name where it sits: a tagged child, a pickup person, a visitor, a staff hit", () => {
    // D1, D2, D4 of the ACA-2721 verify: each field name alone looks harmless.
    const cases: [key: string, field: string][] = [
      ["community.updatePost", "taggedAthletes[].name"],
      ["community.communityOversight", "items[].taggedAthletes[].name"],
      ["frontdesk.deskCheckIn", "arrivals[].pickupList[].name"],
      ["frontdesk.deskCheckIn", "arrivals[].pickupList[].relationship"],
      ["frontdesk.deskCheckIn", "arrivals[].pickupList[].isGuardian"],
      ["frontdesk.checkInVisitor", "name"],
      ["frontdesk.walkInLookupEndpoint", "matches[].name"],
      ["tenancy.searchStaff", "items[].title"],
      ["iam.staffInvites", "invites[].name"],
    ];
    for (const [key, f] of cases) {
      const hits = planted({ key, fields: [...base.fields, f] }, { key });
      expect(
        hits.some((v) => v.startsWith(`planted_tool (${key}): field ${f} (`)),
        `${key} ${f}: ${hits.join("; ")}`,
      ).toBe(true);
    }
    // A label staff set stays: a team's name, a session's title.
    for (const f of ["teams[].name", "session.title"])
      expect(planted({ fields: [...base.fields, f] }, {}), f).toEqual([]);
  });

  it("a write that reaches people outside the app with text the model writes", () => {
    // D3 and D5: a plan note sent to coaches through Messages, a template's subject and body.
    const write: Pick<GeneratedToolSpec, "kind" | "write" | "risk"> = {
      kind: "approved_act",
      write: true,
      risk: "L2",
    };
    const sendNote = planted(
      {
        ...write,
        key: "studio.sendStudioPlanToCoaches",
        effects: ["external_communication"],
        input: {
          type: "object",
          properties: { id: { type: "string" }, note: { type: "string", maxLength: 500 } },
        },
      },
      { key: "studio.sendStudioPlanToCoaches", write: true, risk: "L2" },
    );
    expect(sendNote).toContain("planted_tool (studio.sendStudioPlanToCoaches): channel_text");
    const template = planted(
      {
        ...write,
        key: "notifications.saveTemplateCopy",
        effects: ["external_communication"],
        input: {
          type: "object",
          properties: {
            subject: { type: ["string", "null"] },
            body: { type: "string" },
            status: { type: "string", enum: ["draft", "published"] },
          },
        },
      },
      { key: "notifications.saveTemplateCopy", write: true, risk: "L2" },
    );
    expect(template).toContain("planted_tool (notifications.saveTemplateCopy): channel_text");
    // A handler that reaches Messages is a send whatever its arguments (the manifest reads it).
    expect(channelWriteRefusal({ write: true, effects: [], input: {}, sendsMessages: true })).toBe(
      "message_send",
    );
    // An invite with no free text, and a write that reaches no one outside, stay eligible.
    expect(
      channelWriteRefusal({
        write: true,
        effects: ["external_communication"],
        input: { type: "object", properties: { id: { type: "string" } } },
      }),
    ).toBeNull();
    expect(
      channelWriteRefusal({
        write: true,
        effects: [],
        input: { type: "object", properties: { note: { type: "string" } } },
      }),
    ).toBeNull();
  });

  it("a tenant or scope argument, a tool on by default, a duplicate name", () => {
    expect(
      planted({ input: { type: "object", properties: { scopeId: { type: "string" } } } }, {})
        .length,
    ).toBeGreaterThan(0);
    expect(planted({ default: true }, {}).length).toBeGreaterThan(0);
    expect(violations([base, base], catalogueMap)).toContain(
      `${base.name} (${base.key}): duplicate name`,
    );
  });
});

describe("off by default: in production, and per academy", () => {
  it("ai.tools.generated is off in every environment and never per member", () => {
    const envs: readonly Parameters<typeof defaultFlags>[0][] = [
      "development",
      "staging",
      "production",
    ];
    for (const env of envs)
      expect([env, defaultFlags(env)["ai.tools.generated"]]).toEqual([env, false]);
    expect(overrideRefusal(FLAG_CATALOGUE, "ai.tools.generated", "user", true)).toBe(
      "not_overridable",
    );
  });

  it("no all-on list switches it on (the config migrations that turn flags on)", () => {
    const dir = resolve(root, "services/platform/config/migrations");
    for (const f of readdirSync(dir).filter((n) => n.endsWith(".sql")))
      expect(readFileSync(join(dir, f), "utf8"), f).not.toContain("ai.tools.generated");
  });

  it("an academy's own list starts empty, and a malformed one reads as nothing switched on", () => {
    const def = settingsDefinition[GENERATED_TOOLS_ON_KEY];
    expect(def.default).toEqual([]);
    expect(def.scopes).toEqual(["tenant"]);
    expect(def.permission).toEqual({ tenant: "settings.tenant.edit" });
    expect(generatedToolsOnError([])).toBeNull();
    expect(generatedToolsOnError(["attendance_todays_sessions"])).toBeNull();
    for (const bad of ["all", [1], ["A"], ["x", "x"], [""], null])
      expect(generatedToolsOnError(bad), JSON.stringify(bad)).not.toBeNull();
    expect([...parseGeneratedToolsOn(["a_tool", "b_tool"])]).toEqual(["a_tool", "b_tool"]);
    expect(parseGeneratedToolsOn("all").size).toBe(0);
    expect(parseGeneratedToolsOn(["ok_tool", "Bad"]).size).toBe(0);
    expect(parseGeneratedToolsOn(undefined).size).toBe(0);
  });
});
