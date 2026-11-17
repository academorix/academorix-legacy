import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";

import { AI_PERMISSIONS, type ActionRisk } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import type { AuthData } from "../../../../lib/auth-data";
import { mcpToolsFromSource } from "../../evals/coverage";
import { profileOf } from "../profile";
import { toolsFor } from ".";
import {
  DENIED_SOURCE_PREFIXES,
  GENERATED_INVOKERS,
  GeneratedToolRefused,
  generatedMcpTools,
  generatedReadTool,
  generatedToolRefusal,
  generatedToolsFor,
  denyReason,
  inputJsonSchemaOf,
  inputSchemaOf,
  isSessionField,
  pickAllowed,
  sensitiveEntries,
  toolDefinition,
  type DenyInput,
  type GeneratedToolRow,
} from "./generated";
import { GENERATED_TOOL_TABLE } from "./generated-table";
import { NO_PERSONAS, PERSONA_KEYS } from "./names";

/*
 * Tools made from the action catalogue (platform foundations F18). They are off: the flag
 * `ai.tools.generated` is off everywhere and the table is empty. This file proves three things:
 *   1. with the flag off the chat agent's and the MCP server's tool lists are exactly today's;
 *   2. the denylist holds over the real catalogue (no medical, safeguarding, pickup, messaging or
 *      sensitive row can be a tool; no allow-list names a special or secret field);
 *   3. a row that is allowed becomes a tool that shows the model only its allow-listed fields.
 * Pure: no database, no model.
 */

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "../../../../..");
const readJson = (rel: string) => JSON.parse(readFileSync(resolve(repo, rel), "utf8"));

const g = (role: string) => ({ role, scopePath: "t.academy" });
const caller = (...roles: string[]) =>
  ({
    tenantID: "tnt_x",
    userID: "usr_x",
    grants: roles.map(g),
    grantedPaths: ["t.academy"],
  }) as unknown as AuthData & { tenantID: string; userID: string };

/** A row that passes every rule: a read of L1 for staff. */
const ROW: GeneratedToolRow = {
  key: "demo.listThings",
  tool: "demo_list_things",
  service: "demo",
  endpoint: "listThings",
  method: "GET",
  path: "/demo/things",
  description: "The academy's things with their title, so the person can pick one.",
  permission: ["demo.view"],
  aiPermission: "schedule.read",
  audiences: ["staff"],
  risk: "L1",
  write: false,
  sensitive: false,
  actors: ["user"],
  guards: [],
  source: "services/demo/things/api.ts",
  input: [
    {
      name: "tenantId",
      wireName: "tenantId",
      in: "query",
      required: true,
      schema: { type: "string" },
    },
    {
      name: "status",
      wireName: "status",
      in: "query",
      required: false,
      schema: { type: "string", enum: ["open", "done"] },
    },
    { name: "limit", wireName: "limit", in: "query", required: false, schema: { type: "number" } },
    {
      name: "idempotencyKey",
      wireName: "Idempotency-Key",
      in: "header",
      required: false,
      schema: { type: "string" },
    },
  ],
  output: ["items.id", "items.title", "total"],
};
const row = (over: Partial<GeneratedToolRow>): GeneratedToolRow => ({ ...ROW, ...over });

const ALL_ON = Object.fromEntries(PERSONA_KEYS.map((k) => [k, true])) as Record<
  (typeof PERSONA_KEYS)[number],
  boolean
>;

// ---- 1. the flag off: today's lists -----------------------------------------------------------------

describe("generated tools off: the chat agent's tool list is today's", () => {
  const callers = [
    caller("guardian"),
    caller("coach"),
    caller("athlete"),
    caller("owner"),
    caller("finance"),
    caller("coach", "guardian"),
  ];
  const options = [
    {},
    { studio: true },
    { studio: true, video: true, videoAsk: true, personas: ALL_ON },
    { personas: NO_PERSONAS },
  ];
  const names = (tools: { name: string }[]) => tools.map((t) => t.name);
  const invokers = { [ROW.key]: async () => ({}) };

  it("the table is empty today and no invoker is registered", () => {
    expect(GENERATED_TOOL_TABLE).toEqual([]);
    expect(GENERATED_INVOKERS).toEqual({});
  });

  it("flag off, or on with the empty table: the same names in the same order", () => {
    for (const a of callers)
      for (const opts of options) {
        const profile = profileOf(a);
        const today = names(toolsFor(a, profile, true, opts));
        expect(names(toolsFor(a, profile, true, { ...opts, generated: { on: false } }))).toEqual(
          today,
        );
        expect(names(toolsFor(a, profile, true, { ...opts, generated: { on: true } }))).toEqual(
          today,
        );
        // Even with a valid row and an invoker, the flag off adds nothing.
        expect(
          names(
            toolsFor(a, profile, true, {
              ...opts,
              generated: { on: false, table: [ROW], invokers },
            }),
          ),
        ).toEqual(today);
      }
  });

  it("flag on with a valid row: staff get it after today's tools, a guardian does not", () => {
    const coach = caller("coach");
    const guardian = caller("guardian");
    const opts = { generated: { on: true, table: [ROW], invokers } };
    const today = names(toolsFor(coach, profileOf(coach), true));
    expect(names(toolsFor(coach, profileOf(coach), true, opts))).toEqual([
      ...today,
      "demo_list_things",
    ]);
    expect(names(toolsFor(guardian, profileOf(guardian), true, opts))).toEqual(
      names(toolsFor(guardian, profileOf(guardian), true)),
    );
  });

  it("a row with no invoker, a refused row and a row the person's AI permissions turned off are left out", () => {
    const a = caller("coach");
    const profile = profileOf(a);
    const base = { on: true, invokers };
    expect(generatedToolsFor(a, profile, { on: true, table: [ROW] })).toEqual([]);
    expect(
      generatedToolsFor(a, profile, { ...base, table: [row({ risk: "L3" as ActionRisk })] }),
    ).toEqual([]);
    expect(generatedToolsFor(a, profile, { ...base, table: [ROW], allowed: new Set() })).toEqual(
      [],
    );
    expect(
      generatedToolsFor(a, profile, {
        ...base,
        table: [ROW],
        allowed: new Set(["schedule.read"] as const),
      }).map((t) => t.name),
    ).toEqual(["demo_list_things"]);
  });
});

describe("generated tools off: the MCP server's tool list is today's", () => {
  const src = readFileSync(resolve(here, "../../mcp.ts"), "utf8");

  it("MCP_TOOLS is the five billing tools and mcp.ts does not read the generated table", () => {
    expect(mcpToolsFromSource(src).map((t) => t.name)).toEqual([
      "child_balances",
      "explain_charges",
      "booking_quote",
      "book_session",
      "cancel_booking",
    ]);
    expect(src).not.toMatch(/generated-table|generatedMcpTools|ai\.tools\.generated/);
  });

  it("the manifest seam is empty while the flag is off, and for the empty table with it on", () => {
    expect(generatedMcpTools(false, [ROW])).toEqual([]);
    expect(generatedMcpTools(true)).toEqual([]);
    const [tool] = generatedMcpTools(true, [ROW]);
    expect(tool?.name).toBe("demo_list_things");
    expect(tool?.annotations.readOnlyHint).toBe(true);
    expect(tool?.inputSchema.additionalProperties).toBe(false);
    expect(tool?.inputSchema.required).toEqual([]);
    expect(Object.keys(tool!.inputSchema.properties)).toEqual(["status", "limit"]);
  });
});

// ---- 2. the denylist over the real catalogue ---------------------------------------------------------

interface CatalogueRow {
  key: string;
  source: string;
  endpoint: { path: string };
  sensitive: boolean;
  risk: ActionRisk | null;
  actors: string[];
  write: boolean;
  guards: string[];
  tool: { name: string; default: boolean };
}
const catalogue = readJson("docs/api/actions.json").actions as CatalogueRow[];
const flat = (r: CatalogueRow): DenyInput => ({
  key: r.key,
  source: r.source,
  path: r.endpoint.path,
  sensitive: r.sensitive,
  risk: r.risk,
  actors: r.actors,
  write: r.write,
  guards: r.guards,
});

describe("the denylist, over the action catalogue", () => {
  const medical = catalogue.filter((r) => r.source.startsWith("services/care/medical/"));
  const safety = catalogue.filter((r) => r.source.startsWith("services/care/safety/"));
  const messaging = catalogue.filter((r) => r.source.startsWith("services/comms/messaging/"));
  const pickup = catalogue.filter((r) => /pickup/i.test(`${r.key} ${r.endpoint.path}`));
  const sensitive = catalogue.filter((r) => r.sensitive);

  it("each denied class has rows today (the test is not vacuous)", () => {
    for (const [name, rows] of Object.entries({ medical, safety, messaging, pickup, sensitive }))
      expect(rows.length, name).toBeGreaterThan(0);
  });

  it("no row of care/medical, care/safety, comms/messaging, pickup people or any sensitive row declares a tool", () => {
    for (const r of [...medical, ...safety, ...messaging, ...pickup, ...sensitive])
      expect(r.tool.default, r.key).toBe(false);
  });

  it("and the rules would refuse each of them even if one did", () => {
    for (const r of [...medical, ...safety, ...messaging, ...pickup, ...sensitive])
      expect(denyReason(flat(r)), r.key).not.toBeNull();
  });

  it("every row with a guard helper is refused, and a row without one is not refused for that", () => {
    const guarded = catalogue.filter((r) => r.guards.length > 0);
    expect(guarded.length).toBeGreaterThan(0);
    // denyReason gives the first rule that refuses: a guarded row may already be refused for its
    // risk or its data; what matters is that none gets through
    for (const r of guarded) expect(denyReason(flat(r)), r.key).not.toBeNull();
    // the guard rule on its own: a row that passes every other rule is refused for its guard alone
    expect(generatedToolRefusal(ROW)).toBeNull();
    expect(generatedToolRefusal({ ...ROW, guards: ["requireMember"] })).toContain("guard helper");
  });

  it("every row above L2 or with no level is refused", () => {
    const high = catalogue.filter((r) => r.risk === null || ["L3", "L4"].includes(r.risk));
    expect(high.length).toBeGreaterThan(0);
    for (const r of high) expect(denyReason(flat(r)), r.key).not.toBeNull();
  });

  it("a row that declares a tool must pass every rule (none do today)", () => {
    const declared = catalogue.filter((r) => r.tool.default === true);
    expect(declared).toEqual([]);
    for (const r of declared) expect(denyReason(flat(r)), r.key).toBeNull();
  });

  it("the denied service prefixes are the three the owner named", () => {
    expect([...DENIED_SOURCE_PREFIXES]).toEqual([
      "services/care/medical/",
      "services/care/safety/",
      "services/comms/messaging/",
    ]);
  });

  it("the script's rules and this file's rules agree on every row of the catalogue", async () => {
    const url = pathToFileURL(resolve(repo, "tools/scripts/gen-tool-table.mjs")).href;
    const script = (await import(/* @vite-ignore */ url)) as {
      denyReason: (r: unknown) => string | null;
      DENIED_SOURCE_PREFIXES: string[];
    };
    expect(script.DENIED_SOURCE_PREFIXES).toEqual([...DENIED_SOURCE_PREFIXES]);
    for (const r of catalogue) expect(script.denyReason(r), r.key).toBe(denyReason(flat(r)));
  });

  it("no allow-list names a field classed special or secret", async () => {
    const url = pathToFileURL(resolve(repo, "tools/scripts/gen-tool-table.mjs")).href;
    const script = (await import(/* @vite-ignore */ url)) as {
      sensitiveNames: (doc: unknown) => Map<string, Set<string>>;
    };
    const names = new Set(
      script.sensitiveNames(readJson("docs/privacy/field-classes.json")).keys(),
    );
    expect(names.has("allergies")).toBe(true);
    expect(names.has("uidHash")).toBe(true);
    for (const t of GENERATED_TOOL_TABLE)
      expect(sensitiveEntries(t.output, names), t.tool).toEqual([]);
    // The detector itself: a medical field and a secret field are caught, a plain one is not.
    expect(sensitiveEntries(["items.id", "items.allergies", "uidHash"], names)).toEqual([
      "items.allergies",
      "uidHash",
    ]);
    expect(sensitiveEntries(["items.id", "total"], names)).toEqual([]);
  });
});

// ---- 3. a row becomes a tool -------------------------------------------------------------------------

describe("refusing a row", () => {
  it("the fixture row passes", () => {
    expect(generatedToolRefusal(ROW)).toBeNull();
  });

  it.each([
    ["L2 for a read", row({ risk: "L2" }), "above what a read"],
    ["L3", row({ risk: "L3" }), "stop at L2"],
    ["L4", row({ risk: "L4" }), "stop at L2"],
    ["no level", row({ risk: null }), "no risk level"],
    ["sensitive", row({ sensitive: true }), "sensitive"],
    ["medical service", row({ source: "services/care/medical/api.ts" }), "special-category"],
    ["safety service", row({ source: "services/care/safety/family.ts" }), "special-category"],
    ["messaging service", row({ source: "services/comms/messaging/api.ts" }), "messages"],
    ["pickup path", row({ path: "/x/pickup-people" }), "pickup"],
    ["a write", row({ write: true }), "write"],
    [
      "an access rule in a guard helper",
      row({ guards: ["requireMember"] }),
      "guard helper (requireMember) that a generated tool cannot state",
    ],
    ["an operator endpoint", row({ actors: ["operator"] }), "signed-in user"],
    ["a service endpoint", row({ actors: ["service"] }), "signed-in user"],
    ["no allow-list", row({ output: [] }), "allow-list"],
    ["no description", row({ description: "" }), "description"],
    ["an unknown AI permission", row({ aiPermission: "nope.read" }), "not a known"],
    ["a draft permission", row({ aiPermission: "schedule.drafts" }), "not a read"],
    ["an act permission", row({ aiPermission: "billing.book" }), "not a read"],
  ])("%s is refused", (_name, r, word) => {
    expect(generatedToolRefusal(r)).toContain(word);
    expect(() => toolDefinition(r)).toThrow(GeneratedToolRefused);
  });

  it("every read AI permission accepts an L0 or L1 row and no act permission is accepted", () => {
    for (const p of AI_PERMISSIONS) {
      const why = generatedToolRefusal(row({ aiPermission: p.id, risk: "L1" }));
      expect(why === null, p.id).toBe(p.kind === "read");
    }
  });
});

describe("a row's definition", () => {
  const def = toolDefinition(ROW);

  it("carries the name, description, allow-list, hints, permission and risk", () => {
    expect(def.name).toBe("demo_list_things");
    expect(def.description).toContain("things");
    expect(def.output).toEqual(["items.id", "items.title", "total"]);
    expect(def.hints).toEqual({
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    });
    expect(def.permission).toEqual(["demo.view"]);
    expect(def.aiPermission).toBe("schedule.read");
    expect(def.risk).toBe("L1");
  });

  it("hints come from the seam: a given function and a row's own override win over the default", () => {
    const own = toolDefinition(ROW, () => ({
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: true,
    }));
    expect(own.hints.openWorldHint).toBe(true);
    expect(toolDefinition(row({ hints: { idempotentHint: false } })).hints.idempotentHint).toBe(
      false,
    );
  });
});

describe("the input schema", () => {
  it("drops headers and session fields (tenant, scope, user) and keeps the rest", () => {
    const keys = Object.keys(inputJsonSchemaOf(ROW).properties);
    expect(keys).toEqual(["status", "limit"]);
    for (const n of ["tenantId", "tenant_id", "userId", "scopePath", "actorId", "accountId"])
      expect(isSessionField(n), n).toBe(true);
    for (const n of ["status", "limit", "athleteId", "teamId", "sessionId"])
      expect(isSessionField(n), n).toBe(false);
  });

  it("checks the model's input and refuses a key it did not declare, such as a tenant id", () => {
    const s = inputSchemaOf(ROW);
    expect(s.safeParse({}).success).toBe(true);
    expect(s.safeParse({ status: "open", limit: 5 }).success).toBe(true);
    expect(s.safeParse({ status: "later" }).success).toBe(false);
    expect(s.safeParse({ limit: "5" }).success).toBe(false);
    expect(s.safeParse({ tenantId: "tnt_other" }).success).toBe(false);
    expect(s.safeParse({ status: "open", extra: 1 }).success).toBe(false);
  });

  it("required fields, long strings, lists, nullable and nested objects", () => {
    const r = row({
      input: [
        { name: "id", wireName: "id", in: "path", required: true, schema: { type: "string" } },
        {
          name: "tags",
          wireName: "tags",
          in: "query",
          required: false,
          schema: { type: "array", items: { type: "string" } },
        },
        {
          name: "note",
          wireName: "note",
          in: "body",
          required: false,
          schema: { type: "string", nullable: true },
        },
        {
          name: "range",
          wireName: "range",
          in: "body",
          required: false,
          schema: {
            type: "object",
            properties: { from: { type: "string" }, to: { type: "string" } },
            required: ["from"],
          },
        },
        {
          name: "blob",
          wireName: "blob",
          in: "body",
          required: false,
          schema: { ref: "X", truncated: true },
        },
      ],
    });
    const s = inputSchemaOf(r);
    expect(s.safeParse({}).success).toBe(false);
    expect(s.safeParse({ id: "a" }).success).toBe(true);
    expect(s.safeParse({ id: "a".repeat(501) }).success).toBe(false);
    expect(s.safeParse({ id: "a", tags: Array(51).fill("x") }).success).toBe(false);
    expect(s.safeParse({ id: "a", note: null }).success).toBe(true);
    expect(s.safeParse({ id: "a", range: { from: "1" } }).success).toBe(true);
    expect(s.safeParse({ id: "a", range: { to: "1" } }).success).toBe(false);
    expect(s.safeParse({ id: "a", blob: { anything: 1 } }).success).toBe(true);
    expect(inputJsonSchemaOf(r).required).toEqual(["id"]);
  });
});

describe("the output allow-list", () => {
  const answer = {
    total: 2,
    secret: "never",
    items: [
      { id: "a", title: "A", notes: "private", owner: { name: "x" } },
      { id: "b", title: "B", notes: "private" },
    ],
  };

  it("keeps only the listed paths, through lists", () => {
    expect(pickAllowed(answer, ["items.id", "items.title", "total"])).toEqual({
      total: 2,
      items: [
        { id: "a", title: "A" },
        { id: "b", title: "B" },
      ],
    });
  });

  it("an empty allow-list keeps nothing, and an unlisted field never appears", () => {
    expect(pickAllowed(answer, [])).toEqual({});
    expect(JSON.stringify(pickAllowed(answer, ["total"]))).not.toMatch(/never|private/);
    expect(pickAllowed(answer, ["missing.field"])).toEqual({});
    expect(pickAllowed("text", ["total"])).toEqual({});
    expect(pickAllowed(null, ["total"])).toEqual({});
  });

  it("a nested path lists only that field of the child", () => {
    expect(pickAllowed(answer, ["items.owner.name"])).toEqual({
      items: [{ owner: { name: "x" } }, {}],
    });
  });
});

describe("a generated read tool", () => {
  it("runs as the caller and the model sees only the allow-listed fields", async () => {
    const a = caller("coach");
    const seen: unknown[] = [];
    const tool = generatedReadTool(ROW, a, async (who, input) => {
      seen.push(who, input);
      return { total: 1, secret: "never", items: [{ id: "i1", title: "T", notes: "private" }] };
    });
    expect(tool.kind).toBe("read");
    expect(tool.name).toBe("demo_list_things");
    expect(tool.audiences).toEqual(["staff"]);
    const out = await tool.run({ status: "open" }, { handles: undefined as never, locale: "en" });
    expect(out.model).toEqual({ total: 1, items: [{ id: "i1", title: "T" }] });
    expect(out.raw).toEqual(out.model);
    expect(JSON.stringify(out)).not.toMatch(/never|private/);
    // The invoker got the caller and the checked input, with no tenant id from the model.
    expect(seen).toEqual([a, { status: "open" }]);
    await expect(
      tool.run({ tenantId: "tnt_other" }, { handles: undefined as never, locale: "en" }),
    ).rejects.toThrow();
    expect(seen.length).toBe(2);
  });

  it("cannot be built from a refused row", () => {
    expect(() => generatedReadTool(row({ risk: "L3" }), caller("coach"), async () => ({}))).toThrow(
      GeneratedToolRefused,
    );
  });
});
