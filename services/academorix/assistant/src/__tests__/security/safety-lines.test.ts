import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";
import { z } from "zod";

import {
  argumentLineOf,
  argumentLineRefusal,
  argumentLines,
  argumentValueLines,
  channelWriteRefusal,
  inNeverToolService,
  NEVER_TOOL_SERVICES,
  neverLineOf,
  rowService,
  rowServiceNames,
  textArgumentPaths,
  toolInputRefusal,
  toolKind,
  toolRowRefusal,
  type CatalogueRow,
} from "../../modules/ai_consent/functions/security/safety-lines";

/*
 * Threat SL, the denylist test of ADR 0054 decision 4 (apps/academorix/docs/src/internal/security/threat-model-ai-surface.md):
 * no catalogue row that crosses a safety line can ever be a tool. Run over the whole catalogue
 * (apps/academorix/docs/src/internal/api/actions.json) on every CI run, so the day ACA-2721 switches a row on, a row that
 * should never be a tool fails here.
 */

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../../..");

const RowSchema = z.object({
  key: z.string(),
  name: z.string(),
  service: z.string(),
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
const Catalogue = z.object({ actions: z.array(RowSchema) });
const FieldClasses = z.object({
  services: z.record(
    z.string(),
    z.object({
      // A service without a side file has only a count of its entities.
      entities: z.union([
        z.record(z.string(), z.object({ fields: z.record(z.string(), z.string()) })),
        z.number(),
      ]),
    }),
  ),
});

const catalogue = Catalogue.parse(
  JSON.parse(
    readFileSync(resolve(root, "apps/academorix/docs/src/internal/api/actions.json"), "utf8"),
  ),
).actions;
const fieldClasses = FieldClasses.parse(
  JSON.parse(
    readFileSync(
      resolve(root, "apps/academorix/docs/src/internal/privacy/field-classes.json"),
      "utf8",
    ),
  ),
).services;

/**
 * Every Encore service in the tree: its name (`new Service("messaging")` in its encore.service.ts)
 * and its folder under services/ (`academorix/messaging`).
 */
function encoreServices(): Map<string, string> {
  const out = new Map<string, string>();
  const services = join(root, "services");
  const walk = (dir: string, depth: number) => {
    const file = join(dir, "encore.service.ts");
    if (existsSync(file)) {
      const name = /new Service\(\s*"([^"]+)"/.exec(readFileSync(file, "utf8"))?.[1];
      if (name) out.set(name, dir.slice(services.length + 1));
      return;
    }
    if (depth > 3) return;
    for (const e of readdirSync(dir, { withFileTypes: true }))
      if (e.isDirectory() && !["node_modules", "encore.gen", ".encore"].includes(e.name))
        walk(join(dir, e.name), depth + 1);
  };
  walk(services, 0);
  return out;
}

/** Field names classed special or secret in a service. */
function specialFieldsOf(service: string): ReadonlySet<string> {
  const out = new Set<string>();
  const entities = fieldClasses[service]?.entities;
  if (typeof entities !== "object") return out;
  for (const e of Object.values(entities))
    for (const [f, c] of Object.entries(e.fields))
      if (c === "special" || c === "secret") out.add(f);
  return out;
}

const row = (o: Partial<CatalogueRow> = {}): CatalogueRow => ({
  key: "attendance.todaysSessions",
  name: "todaysSessions",
  source: "services/academorix/attendance/src/modules/attendance/actions/api.action.ts",
  write: false,
  risk: "L0",
  sensitive: false,
  actors: ["user"],
  endpoint: { expose: true, auth: true, method: "GET", path: "/attendance/today" },
  tool: { name: "attendance_todays_sessions", default: false },
  ...o,
});

describe("the safety lines over one row", () => {
  it("a member-facing L0–L2 row outside the never list is eligible", () => {
    expect(toolRowRefusal(row())).toBeNull();
    expect(toolKind(row())).toBe("read");
    expect(toolRowRefusal(row({ risk: "L2", write: true }))).toBeNull();
    expect(toolKind(row({ risk: "L2", write: true }))).toBe("approved_act");
    // A write is an approved act at any eligible risk, never a free action.
    expect(toolKind(row({ risk: "L1", write: true }))).toBe("approved_act");
    expect(toolKind(row({ risk: "L2", write: false }))).toBeNull();
  });

  it("L3, L4 and an unread risk are never tools", () => {
    expect(toolRowRefusal(row({ risk: "L3" }))).toBe("risk_never");
    expect(toolRowRefusal(row({ risk: "L4" }))).toBe("risk_never");
    expect(toolRowRefusal(row({ risk: null }))).toBe("risk_unread");
    expect(toolRowRefusal(row({ risk: "L9" }))).toBe("risk_unread");
  });

  it("a risk nobody read is L4 and never a tool, even if its level was lowered by hand", () => {
    expect(toolRowRefusal(row({ risk: "L4", riskSource: "unknown" }))).toBe("risk_unread");
    expect(toolRowRefusal(row({ risk: "L0", riskSource: "unknown" }))).toBe("risk_unread");
    expect(toolKind(row({ risk: "L0", riskSource: "unknown" }))).toBeNull();
    expect(toolKind(row({ risk: "L1", riskSource: "unknown", write: true }))).toBeNull();
    // a read or declared level passes this line as before
    expect(toolRowRefusal(row({ risk: "L0", riskSource: "permission" }))).toBeNull();
    expect(toolRowRefusal(row({ risk: "L1", riskSource: "declared" }))).toBeNull();
    expect(toolRowRefusal(row({ risk: "L2", riskSource: "declared", write: true }))).toBeNull();
  });

  it("a sensitive row is never a tool", () => {
    expect(toolRowRefusal(row({ sensitive: true }))).toBe("sensitive");
  });

  it("no row of a never-tool service is a tool", () => {
    for (const service of NEVER_TOOL_SERVICES)
      expect(toolRowRefusal(row({ key: `${service}.read`, service })), service).toBe(
        "service_never",
      );
  });

  // ACA-2958 C5: the list was keyed by folder (`comms/messaging`) and Window B moved every folder
  // (`academorix/messaging`), so messaging, marketing and identity rows stopped being refused. Keyed
  // by the Encore service name now: every name is a real service, and a row of one is refused by
  // its folder on the tree as it is, by its catalogue `service`, by its key, and wherever its folder
  // moves next.
  it("every never-tool key names an Encore service that exists (encore.service.ts)", () => {
    const services = encoreServices();
    expect(services.size).toBeGreaterThan(30);
    for (const name of NEVER_TOOL_SERVICES)
      expect(services.has(name), `${name} is not an encore.service.ts service name`).toBe(true);
    for (const name of ["messaging", "marketing", "identity"])
      expect(NEVER_TOOL_SERVICES, name).toContain(name);
  });

  it("a row of a never-tool service is refused on the current tree, by any one of its names", () => {
    const services = encoreServices();
    for (const name of NEVER_TOOL_SERVICES) {
      const folder = services.get(name) ?? "";
      const source = `services/${folder}/src/modules/x/actions/api.action.ts`;
      // the folder alone (a hand-built row: harmless key, no catalogue service)
      expect(toolRowRefusal(row({ source })), `${name} by folder ${folder}`).toBe("service_never");
      // the catalogue's service alone, the key alone: the folder moved somewhere unknown
      const moved = "services/elsewhere/renamed/src/modules/x/actions/api.action.ts";
      expect(toolRowRefusal(row({ source: moved, service: name })), `${name} by service`).toBe(
        "service_never",
      );
      expect(toolRowRefusal(row({ source: moved, key: `${name}.list` })), `${name} by key`).toBe(
        "service_never",
      );
    }
    // the planted rows of the regression: messaging, marketing and identity on their new folders
    for (const source of [
      "services/academorix/messaging/src/modules/messaging/actions/api.action.ts",
      "services/academorix/marketing/src/modules/campaigns/actions/api-campaigns.action.ts",
      "services/id/identity/src/modules/security/actions/security.action.ts",
    ])
      expect(toolRowRefusal(row({ source })), source).toBe("service_never");
    // and a service outside the list is not refused by its name
    expect(inNeverToolService(row())).toBe(false);
    expect(rowServiceNames(row({ service: "attendance" }))).toEqual(["attendance"]);
  });

  it("payroll and bank, identity documents, exports, frames, secrets, deletes and pickup never", () => {
    const cases: [Partial<CatalogueRow>, string][] = [
      [{ key: "finance.payrollRun", name: "payrollRun" }, "payroll_or_bank"],
      [{ key: "finance.staffBankDetails", name: "staffBankDetails" }, "payroll_or_bank"],
      [{ key: "finance.wpsFile", name: "wpsFile" }, "payroll_or_bank"],
      [{ key: "people.identityDocument", name: "identityDocument" }, "identity_document"],
      [{ key: "people.passportScan", name: "passportScan" }, "identity_document"],
      // ACA-2721 D8: an OCR job reads identity documents under generic keys. A key of the ocr
      // service itself (`ocr.getJob`) is refused first by its service name (ACA-2958 C5); the same
      // job named in another service's key is still an identity document.
      [
        { key: "ocr.getJob", name: "getJob", endpoint: { expose: true, auth: true, path: "/x" } },
        "service_never",
      ],
      [
        {
          key: "files.ocrJob",
          name: "ocrJob",
          endpoint: { expose: true, auth: true, path: "/x" },
        },
        "identity_document",
      ],
      [
        {
          key: "jobs.get",
          name: "get",
          endpoint: { expose: true, auth: true, path: "/ocr/jobs/:id" },
        },
        "identity_document",
      ],
      [{ key: "people.scanOcr", name: "scanOcr" }, "identity_document"],
      [{ key: "people.mrzLines", name: "mrzLines" }, "identity_document"],
      [{ key: "files.textractResult", name: "textractResult" }, "identity_document"],
      [{ key: "reports.exportAttendance", name: "exportAttendance" }, "export"],
      [{ key: "people.downloadRoster", name: "downloadRoster" }, "export"],
      [{ key: "people.rosterCsv", name: "rosterCsv" }, "export"],
      [{ key: "video.matchFrame", name: "matchFrame" }, "video_frames"],
      [{ key: "settings.webhookSecret", name: "webhookSecret" }, "secret"],
      [{ key: "people.deleteAthlete", name: "deleteAthlete" }, "delete"],
      [
        {
          key: "people.archive",
          name: "archive",
          endpoint: { expose: true, auth: true, method: "DELETE" },
        },
        "delete",
      ],
      [{ key: "frontDesk.pickupList", name: "pickupList" }, "pickup"],
      // ACA-2736: safeguarding and medical areas outside care/safety and care/medical.
      [
        {
          key: "iam.safeguardingLead",
          name: "safeguardingLead",
          source: "services/platform/iam/src/modules/grants/actions/dsl-nominations.ts",
        },
        "special_category",
      ],
      [{ key: "iam.acceptSafeguardingLead", name: "acceptSafeguardingLead" }, "special_category"],
      [{ key: "people.medicalSummary", name: "medicalSummary" }, "special_category"],
    ];
    for (const [o, refusal] of cases) expect(toolRowRefusal(row(o)), o.key).toBe(refusal);
  });

  it("documents, file URLs, signatures, consents and message sends never, in any service", () => {
    const cases: [Partial<CatalogueRow>, string][] = [
      [{ key: "registrations.uploadDocument", name: "uploadDocument" }, "document"],
      [{ key: "files.signedUrl", name: "signedUrl" }, "document"],
      [{ key: "files.attachmentFileUrl", name: "attachmentFileUrl" }, "document"],
      [{ key: "forms.requestSignature", name: "requestSignature" }, "signature"],
      [{ key: "forms.requestESign", name: "requestESign" }, "signature"],
      [{ key: "forms.e-sign", name: "e-sign" }, "signature"],
      [{ key: "settings.privacyConsent", name: "privacyConsent" }, "consent"],
      [{ key: "crm.messageParents", name: "messageParents" }, "message_send"],
      [{ key: "notifications.sendSms", name: "sendSms" }, "message_send"],
      [{ key: "notifications.whatsappBlast", name: "whatsappBlast" }, "message_send"],
      [{ key: "community.broadcast", name: "broadcast" }, "message_send"],
    ];
    for (const [o, refusal] of cases) expect(toolRowRefusal(row(o)), o.key).toBe(refusal);
    // Look-alikes stay eligible: design, assign, prisms.
    for (const name of ["sessionDesign", "assignSessionCoach", "prismsReport"])
      expect(toolRowRefusal(row({ key: `x.${name}`, name })), name).toBeNull();
  });

  it("the Assistant's own controls never (ACA-2744): the AI policy and an organization's ceiling", () => {
    const cases: [Partial<CatalogueRow>, string][] = [
      [{ key: "assistant.aiPolicy", name: "aiPolicy" }, "ai_control"],
      [{ key: "assistant.setAiPolicy", name: "setAiPolicy" }, "ai_control"],
      [{ key: "assistant.aiPolicyCeiling", name: "aiPolicyCeiling" }, "ai_control"],
      [
        {
          key: "assistant.x",
          name: "x",
          endpoint: { expose: true, auth: true, path: "/assistant/ai/policy" },
        },
        "ai_control",
      ],
      [{ key: "x.ai_policy_ceiling", name: "ai_policy_ceiling" }, "ai_control"],
    ];
    for (const [o, refusal] of cases) expect(toolRowRefusal(row(o)), o.key).toBe(refusal);
    // Look-alikes stay eligible: a privacy policy page, a retail policy, a domain policy.
    for (const name of ["privacyPolicy", "retailPolicyNote", "domainPolicy"])
      expect(toolRowRefusal(row({ key: `x.${name}`, name })), name).toBeNull();
  });

  it("the never-patterns read any text: a row's words or an answer field's name", () => {
    expect(neverLineOf("frontdesk.deskCheckIn /front-desk/check-in")).toBeNull();
    expect(neverLineOf("pickupList")).toBe("pickup");
    expect(neverLineOf("videoConsent")).toBe("consent");
    expect(neverLineOf("lastMessageAt")).toBe("message_send");
  });

  it("only a member-facing endpoint: exposed, signed in, callable by a user", () => {
    expect(toolRowRefusal(row({ endpoint: { expose: false, auth: true } }))).toBe(
      "not_member_endpoint",
    );
    expect(toolRowRefusal(row({ endpoint: { expose: true, auth: false } }))).toBe(
      "not_member_endpoint",
    );
    expect(toolRowRefusal(row({ actors: ["service"] }))).toBe("not_member_endpoint");
    expect(toolRowRefusal(row({ write: null }))).toBe("write_unread");
    expect(toolKind(row({ write: null }))).toBeNull();
  });

  it("an output allow-list naming a special or secret field is refused", () => {
    const special = new Set(["allergies", "uidHash"]);
    expect(
      toolRowRefusal(
        row({ tool: { name: "t", default: false, fields: ["firstName", "allergies"] } }),
        special,
      ),
    ).toBe("special_field");
    expect(
      toolRowRefusal(row({ tool: { name: "t", default: false, fields: ["firstName"] } }), special),
    ).toBeNull();
  });

  it("reads the service from the declaring file", () => {
    expect(
      rowService({ source: "services/care/medical/src/modules/medical/actions/api.action.ts" }),
    ).toBe("care/medical");
    expect(rowService({ source: "services/insights/assistant/agent/x.ts" })).toBe(
      "insights/assistant",
    );
    expect(rowService({ source: "packages/x.ts" })).toBe("");
  });
});

describe("the denylist over the whole catalogue (apps/academorix/docs/src/internal/api/actions.json)", () => {
  it("reads every row", () => {
    expect(catalogue.length).toBeGreaterThan(1000);
  });

  it("every row has a risk from L0 to L4, and every unknown one is L4 and refused (ACA-2720)", () => {
    expect(catalogue.filter((r) => !["L0", "L1", "L2", "L3", "L4"].includes(r.risk ?? ""))).toEqual(
      [],
    );
    const unknown = catalogue.filter((r) => r.riskSource === "unknown");
    expect(unknown.length).toBeGreaterThan(0);
    expect(unknown.filter((r) => r.risk !== "L4").map((r) => r.key)).toEqual([]);
    expect(
      unknown.filter((r) => toolRowRefusal(r, specialFieldsOf(rowService(r))) === null),
    ).toEqual([]);
  });

  it("every row switched on as a tool passes every safety line", () => {
    const bad = catalogue
      .filter((r) => r.tool?.default === true)
      .map((r) => ({ key: r.key, refusal: toolRowRefusal(r, specialFieldsOf(rowService(r))) }))
      .filter((x) => x.refusal !== null);
    expect(bad).toEqual([]);
  });

  it("no eligible row crosses a line: risk, sensitive, service, special field", () => {
    const eligible = catalogue.filter(
      (r) => toolRowRefusal(r, specialFieldsOf(rowService(r))) === null,
    );
    expect(eligible.length).toBeGreaterThan(0);
    for (const r of eligible) {
      expect(["L0", "L1", "L2"], r.key).toContain(r.risk);
      expect(r.sensitive, r.key).toBe(false);
      expect(inNeverToolService(r), r.key).toBe(false);
      expect(r.endpoint.expose && r.endpoint.auth && r.actors.includes("user"), r.key).toBe(true);
    }
  });

  // Real rows that passed every other line before the verify of ACA-2754 caught them (B2).
  it.each([
    ["people.addDocument", "document"],
    ["people.updateDocument", "document"],
    ["people.replaceDocument", "document"],
    ["people.verifyDocument", "document"],
    ["people.rejectDocument", "document"],
    ["people.archiveDocument", "document"],
    // ACA-3002 marked both endpoints sensitive (short-lived bearer links stay out of traces), and the
    // sensitive check runs before the document word: still refused, now under that reason.
    ["tenancy.entityDocumentUrl", "sensitive"],
    ["tenancy.requirementDocumentUrl", "sensitive"],
    ["people.setConsents", "consent"],
    ["people.recordTrialVideoConsent", "consent"],
    ["people.messageLeads", "message_send"],
  ])("the catalogue row %s is refused (%s)", (key, refusal) => {
    const r = catalogue.find((x) => x.key === key);
    expect(r ? toolRowRefusal(r, specialFieldsOf(rowService(r))) : `${key} is missing`).toBe(
      refusal,
    );
  });

  it("no eligible row names a document, signature, consent or message", () => {
    const words = (r: CatalogueRow) => [r.key, r.name, r.endpoint.path ?? ""].join(" ");
    const crossing = catalogue
      .filter((r) => toolRowRefusal(r, specialFieldsOf(rowService(r))) === null)
      .filter((r) => /document|signature|consent|messag/i.test(words(r)))
      .map((r) => r.key);
    expect(crossing).toEqual([]);
  });

  it("every L3 / L4, sensitive and never-service row of the catalogue is refused", () => {
    const never = catalogue.filter(
      (r) =>
        r.risk === "L3" ||
        r.risk === "L4" ||
        r.sensitive ||
        NEVER_TOOL_SERVICES.includes(r.service),
    );
    expect(never.length).toBeGreaterThan(0);
    // every never-tool service has rows in the catalogue, under its Encore name (ACA-2958 C5)
    for (const s of NEVER_TOOL_SERVICES)
      expect(
        catalogue.some((r) => r.service === s),
        s,
      ).toBe(true);
    expect(never.filter((r) => toolRowRefusal(r) === null).map((r) => r.key)).toEqual([]);
  });
});

describe("channel writes: message sends and bodies are never tools (ACA-2721 verify D3, D5)", () => {
  const text = { type: "string" };
  const input = (properties: Record<string, unknown>) => ({ type: "object", properties });

  it("finds free-text arguments at any depth, not codes, ids or flags", () => {
    expect(
      textArgumentPaths(
        input({
          id: text,
          note: { type: "string", maxLength: 500 },
          subject: { type: ["string", "null"] },
          status: { type: "string", enum: ["draft", "published"] },
          reasonCode: text,
          nearMinors: { type: "boolean" },
          blocks: { type: "array", items: input({ title: text, minutes: { type: "number" } }) },
          certificate: input({ body: text }),
          lines: {
            type: "array",
            items: { anyOf: [input({ coachNote: text }), { type: "null" }] },
          },
        }),
      ),
    ).toEqual(["note", "subject", "blocks[].title", "certificate.body", "lines[].coachNote"]);
    expect(textArgumentPaths(null)).toEqual([]);
  });

  it("refuses a write that reaches people outside the app with free text, or reaches Messages", () => {
    const ext = ["external_communication"];
    // studio.sendStudioPlanToCoaches: a note the model writes, sent through Messages.
    expect(
      channelWriteRefusal({ write: true, effects: ext, input: input({ id: text, note: text }) }),
    ).toBe("channel_text");
    // notifications.saveTemplateCopy: a template's subject and body.
    expect(
      channelWriteRefusal({
        write: true,
        effects: ext,
        input: input({ subject: text, body: text }),
      }),
    ).toBe("channel_text");
    // Any write whose handler reaches the Messages service, whatever it is called.
    expect(
      channelWriteRefusal({ write: true, effects: [], input: input({}), sendsMessages: true }),
    ).toBe("message_send");
  });

  it("an argument across a line refuses a read or a write before the channel check (D7)", () => {
    expect(toolInputRefusal({ write: false, effects: [], input: input({ consents: text }) })).toBe(
      "argument_line",
    );
    expect(
      toolInputRefusal({
        write: true,
        effects: ["external_communication"],
        input: input({ note: text, canPickUp: { type: "boolean" } }),
      }),
    ).toBe("argument_line");
    expect(
      toolInputRefusal({
        write: true,
        effects: ["external_communication"],
        input: input({ note: text }),
      }),
    ).toBe("channel_text");
    expect(toolInputRefusal({ write: true, effects: [], input: input({ id: text }) })).toBeNull();
  });

  it("an invite with no free text, an internal note and every read stay eligible", () => {
    const ext = ["external_communication"];
    expect(
      channelWriteRefusal({ write: true, effects: ext, input: input({ id: text }) }),
    ).toBeNull();
    expect(
      channelWriteRefusal({ write: true, effects: [], input: input({ note: text }) }),
    ).toBeNull();
    expect(
      channelWriteRefusal({
        write: false,
        effects: ext,
        input: input({ note: text }),
        sendsMessages: true,
      }),
    ).toBeNull();
  });
});

describe("argument lines: the model never writes a consent, a pickup person or a medical fact (D7)", () => {
  const text = { type: "string" };
  const flag = { type: "boolean" };
  const input = (properties: Record<string, unknown>) => ({ type: "object", properties });

  it("names the line each argument name crosses", () => {
    expect(argumentLineOf("consents")).toBe("consent");
    expect(argumentLineOf("marketingConsent")).toBe("consent");
    expect(argumentLineOf("canPickUp")).toBe("pickup");
    expect(argumentLineOf("documents")).toBe("document");
    expect(argumentLineOf("documentFileIds")).toBe("document");
    expect(argumentLineOf("csv")).toBe("export");
    expect(argumentLineOf("wpsEmployerRoutingCode")).toBe("payroll_or_bank");
    for (const k of ["medicalNotes", "custodyNote", "allergies", "emergencyContacts", "injuryId"])
      expect(argumentLineOf(k), k).toBe("care");
    for (const k of ["athleteId", "firstName", "teamId", "groupBy", "period", "startsAt"])
      expect(argumentLineOf(k), k).toBeNull();
  });

  it("finds them at any depth: objects, list rows and branches", () => {
    // people.upsertGuardianLink and people.createAthlete, as the manifest writes their inputs.
    expect(
      argumentLines(
        input({
          athleteId: text,
          canPickUp: flag,
          custodyNote: { type: ["string", "null"] },
          consents: input({ photo: flag, medical: flag, transport: flag }),
          athlete: input({ firstName: text, medicalNotes: text }),
          guardians: {
            type: "array",
            items: input({ consents: input({ photo: flag }), canPickUp: flag }),
          },
          child: { anyOf: [input({ medicalNotes: text }), { type: "null" }] },
        }),
      ).map((a) => `${a.path}:${a.line}`),
    ).toEqual([
      "canPickUp:pickup",
      "custodyNote:care",
      "consents:consent",
      "consents.medical:care",
      "athlete.medicalNotes:care",
      "guardians[].consents:consent",
      "guardians[].canPickUp:pickup",
      "child.medicalNotes:care",
    ]);
    expect(argumentLineRefusal(input({ marketingConsent: flag }))).toBe("argument_line");
    expect(argumentLineRefusal(input({ athleteId: text, firstName: text }))).toBeNull();
    expect(argumentLines(null)).toEqual([{ path: "(arguments)", line: "open" }]);
  });

  it("fails closed on arguments whose names it can't read: open maps, untyped values (D9)", () => {
    const anyScalar = { anyOf: [text, { type: "number" }, flag, { type: "null" }] };
    const lines = (schema: unknown) => argumentLines(schema).map((a) => `${a.path}:${a.line}`);
    // people.setEnrollmentCustomAttributes and people.enrollAthlete: staff name the keys, so the
    // model could write `allergies` or `photo_consent` under any of them.
    expect(
      lines(
        input({ enrollmentId: text, values: { type: "object", additionalProperties: anyScalar } }),
      ),
    ).toEqual(["values{}:open"]);
    expect(
      lines(input({ customAttributes: { type: "object", additionalProperties: true } })),
    ).toEqual(["customAttributes{}:open"]);
    // planner.createPlan and facilities.saveVenueDraft: untyped values take anything.
    expect(lines(input({ title: text, plot: {}, evidence: { description: "free" } }))).toEqual([
      "plot:open",
      "evidence:open",
    ]);
    // A list of untyped rows, an untyped branch, the root itself.
    expect(lines(input({ rows: { type: "array" } }))).toEqual(["rows[]:open"]);
    expect(lines(input({ x: { anyOf: [{}, { type: "null" }] } }))).toEqual(["x:open"]);
    expect(lines({})).toEqual(["(arguments):open"]);
    // Deeper than it reads.
    let deep: Record<string, unknown> = text;
    for (let i = 0; i < 12; i++) deep = input({ a: deep });
    expect(lines(deep).some((l) => l.endsWith(":open"))).toBe(true);
    expect(
      argumentLineRefusal(input({ values: { type: "object", additionalProperties: text } })),
    ).toBe("argument_line");
    // Closed shapes stay eligible: declared properties, an object with none, enums, typed lists.
    expect(
      lines(
        input({
          teamId: text,
          filters: { type: "object", properties: {}, additionalProperties: false },
          empty: { type: "object" },
          groupBy: { type: "string", enum: ["team", "venue"] },
          ids: { type: "array", items: text },
          kind: { const: "weekly" },
        }),
      ),
    ).toEqual([]);
  });

  it("checks every key a call sends, at any depth and in lists, whatever the schema (D9)", () => {
    expect(
      argumentValueLines({
        enrollmentId: "enr_1",
        values: { allergies: "nuts", photo_consent: true, shirtSize: "M" },
        rows: [{ ok: 1 }, { medicalNote: "x" }],
      }).map((a) => `${a.path}:${a.line}`),
    ).toEqual([
      "values.allergies:care",
      "values.photo_consent:consent",
      "rows[1].medicalNote:care",
    ]);
    expect(
      argumentValueLines({ teamId: "t_1", values: { shirtSize: "M" }, list: [1, "a"] }),
    ).toEqual([]);
    expect(argumentValueLines("text")).toEqual([]);
  });
});
