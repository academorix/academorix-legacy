import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";
import { z } from "zod";

import {
  argumentLineOf,
  argumentLineRefusal,
  argumentLines,
  channelWriteRefusal,
  NEVER_TOOL_SERVICES,
  neverLineOf,
  rowService,
  textArgumentPaths,
  toolInputRefusal,
  toolKind,
  toolRowRefusal,
  type CatalogueRow,
} from "./safety-lines";

/*
 * Threat SL, the denylist test of ADR 0054 decision 4 (docs/security/threat-model-ai-surface.md):
 * no catalogue row that crosses a safety line can ever be a tool. Run over the whole catalogue
 * (docs/api/actions.json) on every CI run, so the day ACA-2721 switches a row on, a row that
 * should never be a tool fails here.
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
  JSON.parse(readFileSync(resolve(root, "docs/api/actions.json"), "utf8")),
).actions;
const fieldClasses = FieldClasses.parse(
  JSON.parse(readFileSync(resolve(root, "docs/privacy/field-classes.json"), "utf8")),
).services;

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
  source: "services/academy/attendance/api.ts",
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
      expect(toolRowRefusal(row({ source: `services/${service}/api.ts` })), service).toBe(
        "service_never",
      );
  });

  it("payroll and bank, identity documents, exports, frames, secrets, deletes and pickup never", () => {
    const cases: [Partial<CatalogueRow>, string][] = [
      [{ key: "finance.payrollRun", name: "payrollRun" }, "payroll_or_bank"],
      [{ key: "finance.staffBankDetails", name: "staffBankDetails" }, "payroll_or_bank"],
      [{ key: "finance.wpsFile", name: "wpsFile" }, "payroll_or_bank"],
      [{ key: "people.identityDocument", name: "identityDocument" }, "identity_document"],
      [{ key: "people.passportScan", name: "passportScan" }, "identity_document"],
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
    expect(rowService({ source: "services/care/medical/api.ts" })).toBe("care/medical");
    expect(rowService({ source: "services/insights/assistant/agent/x.ts" })).toBe(
      "insights/assistant",
    );
    expect(rowService({ source: "packages/x.ts" })).toBe("");
  });
});

describe("the denylist over the whole catalogue (docs/api/actions.json)", () => {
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
      expect(NEVER_TOOL_SERVICES, r.key).not.toContain(rowService(r));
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
    ["tenancy.entityDocumentUrl", "document"],
    ["tenancy.requirementDocumentUrl", "document"],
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
        NEVER_TOOL_SERVICES.includes(rowService(r)),
    );
    expect(never.length).toBeGreaterThan(0);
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
    expect(argumentLines(null)).toEqual([]);
  });
});
