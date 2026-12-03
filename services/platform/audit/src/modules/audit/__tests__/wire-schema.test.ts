/**
 * @file wire-schema.test.ts
 * @description ACA-4009 (wave h2): no audit wire carries a hash or a hash prefix. A schema walk over
 * every audit response type as the API inventory resolves it (`pnpm academorix api inventory`,
 * kept fresh by its `--check` in CI): the log and its safeguarding / reporter views, record
 * history, search (the log's `q`), the reveal, the AI activity pages and their export, the
 * readmissions page, the summary and the chain status. No field anywhere in them may be named like
 * a hash, a digest or a prefix of one (`hash`, `prevHash`, `contentDigest`, `headHash`, …): each
 * chain value is plain SHA-256 over what a masked view withholds, so even 16 bits of it is a guess
 * oracle. The chain status says only ok / broken and the event count. Wave h3: no allow-list, so
 * the device hashes `ipHash` / `uaHash` fail the walk like any hash field (the server keeps them
 * for abuse checks only), and a truncated schema (a cycle or the inventory's depth cap) fails the
 * walk closed: a hash field below it would go unseen.
 *
 * Purpose: pin the wire, not one code path, so a new field or endpoint cannot bring a hash back.
 * Boundary: test-only; reads the committed inventory JSON, no database, no Encore runtime.
 * Runtime: vitest (plain; also runs under `encore test`).
 * Governing contract: Linear ACA-4009 (waves h2, h3).
 */
import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, expectTypeOf, it } from "vitest";

import type {
  AuditChainStatusWire,
  AuditEventViewWire,
  AuditLogPageWire,
  RecordHistoryWire,
} from "../functions/wire.function";

/** One resolved schema node of the inventory (the walker refuses any keyword it does not know). */
interface SchemaNode {
  [keyword: string]: unknown;
}

interface InventoryEndpoint {
  service: string;
  endpoint: string;
  path: string;
  response: SchemaNode | null;
}

const INVENTORY = path.resolve(
  import.meta.dirname,
  "../../../../../../../apps/e2e/src/__tests__/api/inventory.json",
);

/**
 * A field name that is (or holds a prefix of) a hash, digest, checksum or chain anchor. No
 * allow-list (ACA-4009 h3): the keyed device hashes `ipHash` / `uaHash` are offenders too.
 */
const HASH_LIKE = /hash|digest|prefix|fingerprint|checksum|sha\d+|anchor|^head(?!Seq$)/i;

/** Schema keywords the inventory writes; anything else fails the walk instead of being skipped. */
const KNOWN_KEYWORDS = new Set([
  "type",
  "nullable",
  "name",
  "required",
  "enum",
  "properties",
  "items",
  "additionalProperties",
  "anyOf",
  "oneOf",
  "allOf",
  "ref",
  "truncated",
  "in",
  "wireName",
]);

interface Walk {
  /** `path.to.field` of every hash-like field met. */
  offenders: string[];
  /** Every field path visited (so the walk is never vacuous). */
  fields: string[];
  /** Named types walked, and named types only referenced (a cycle must point at a walked one). */
  named: Set<string>;
  refs: Set<string>;
}

function walkSchema(node: unknown, at: string, out: Walk): void {
  if (node === null || typeof node !== "object" || Array.isArray(node)) return;
  const n = node as SchemaNode;
  for (const k of Object.keys(n))
    if (!KNOWN_KEYWORDS.has(k))
      throw new Error(`unknown schema keyword "${k}" at ${at || "(root)"}`);
  // Fail closed (ACA-4009 h3): the inventory cut this type off (a cycle or its depth cap), so the
  // walk cannot see what is below it. Flatten the type or raise the cap; never skip it.
  if (n.truncated !== undefined && n.truncated !== false)
    throw new Error(
      `truncated schema at ${at || "(root)"} (${String(n.ref ?? "anon")}): the walk cannot see below it`,
    );
  if (typeof n.name === "string") out.named.add(n.name);
  if (typeof n.ref === "string") out.refs.add(n.ref);
  const props = (n.properties ?? {}) as Record<string, unknown>;
  for (const [field, child] of Object.entries(props)) {
    const where = at ? `${at}.${field}` : field;
    out.fields.push(where);
    if (HASH_LIKE.test(field)) out.offenders.push(where);
    walkSchema(child, where, out);
  }
  walkSchema(n.items, `${at}[]`, out);
  walkSchema(n.additionalProperties, `${at}{}`, out);
  for (const k of ["anyOf", "oneOf", "allOf"] as const)
    for (const branch of (n[k] as unknown[] | undefined) ?? []) walkSchema(branch, at, out);
}

function walk(schema: unknown): Walk {
  const out: Walk = { offenders: [], fields: [], named: new Set(), refs: new Set() };
  walkSchema(schema, "", out);
  return out;
}

const endpoints = (
  JSON.parse(readFileSync(INVENTORY, "utf8")) as { endpoints: InventoryEndpoint[] }
).endpoints;

/** Every audit response: the audit service's endpoints and any other service's `/audit` route. */
const auditEndpoints = endpoints.filter((e) => e.service === "audit" || /\baudit\b/.test(e.path));

describe("no audit wire carries a hash (ACA-4009 h2, h3)", () => {
  it("covers every audit read: log, history, reveal, chain status, AI activity, export", () => {
    const names = new Set(auditEndpoints.map((e) => e.endpoint));
    for (const read of [
      "auditLog",
      "recordHistory",
      "revealAuditEvent",
      "verifyAuditChain",
      "auditSummary",
      "aiActivity",
      "myAiActivity",
      "exportAiActivity",
      "readmissionAudit",
    ])
      expect(names, read).toContain(read);
  });

  it.each(auditEndpoints.map((e) => [`${e.service}.${e.endpoint} ${e.path}`, e] as const))(
    "%s: no hash, digest or hash-prefix field at any depth, nothing truncated",
    (_label, e) => {
      // `walk` throws on a truncated node, so a cut-off audit type fails here (fail closed).
      const w = walk(e.response);
      expect(w.offenders).toEqual([]);
      // A reference only closes a cycle onto a type walked in the same response.
      for (const ref of w.refs) expect(w.named, `${e.path} ref ${ref}`).toContain(ref);
    },
  );

  it("the event views on the log, history and reveal are walked (not vacuous)", () => {
    const fieldsOf = (endpoint: string) =>
      walk(auditEndpoints.find((e) => e.endpoint === endpoint)?.response).fields;
    expect(fieldsOf("auditLog")).toEqual(
      expect.arrayContaining(["items[].seq", "items[].changes[].after", "chain.ok", "chain.count"]),
    );
    expect(fieldsOf("recordHistory")).toEqual(
      expect.arrayContaining(["items[].seq", "chain.ok", "chain.count"]),
    );
    expect(fieldsOf("revealAuditEvent")).toEqual(
      expect.arrayContaining(["seq", "changes[].after"]),
    );
    // Wave h3: the event views end at the request trail, with no device hash.
    for (const endpoint of ["auditLog", "recordHistory", "revealAuditEvent"]) {
      const fields = fieldsOf(endpoint);
      const prefix = endpoint === "revealAuditEvent" ? "" : "items[].";
      expect(fields).toEqual(
        expect.arrayContaining([`${prefix}requestId`, `${prefix}idempotencyKey`]),
      );
      expect(fields.filter((f) => /(^|\.)(ipHash|uaHash)$/.test(f))).toEqual([]);
    }
    // The chain status is ok / broken and a count: no head hash, not even a prefix.
    expect(fieldsOf("verifyAuditChain").filter((f) => !f.includes("."))).toEqual([
      "ok",
      "count",
      "headSeq",
      "checkedAt",
      "broken",
    ]);
  });

  it("the walker finds a hash at any depth and refuses an unknown keyword", () => {
    const leaky = {
      type: "object",
      properties: {
        chain: {
          type: "object",
          properties: { ok: { type: "boolean" }, headHash: { type: "string" } },
        },
        items: {
          type: "array",
          items: {
            type: "object",
            properties: {
              prevHash: { type: "string" },
              contentDigest: { type: "string" },
              ipHash: { type: "string", nullable: true },
              target: {
                anyOf: [{ type: "object", properties: { hashPrefix: { type: "string" } } }],
              },
            },
          },
        },
      },
    };
    expect(walk(leaky).offenders).toEqual([
      "chain.headHash",
      "items[].prevHash",
      "items[].contentDigest",
      "items[].ipHash",
      "items[].target.hashPrefix",
    ]);
    expect(() => walk({ type: "object", $ref: "#/x" })).toThrow(/unknown schema keyword/);
  });

  it("a device hash fails the walk like any hash field (no allow-list, h3)", () => {
    const device = {
      type: "object",
      properties: {
        items: {
          type: "array",
          items: {
            type: "object",
            properties: {
              requestId: { type: "string" },
              ipHash: { type: "string", nullable: true },
              uaHash: { type: "string", nullable: true },
            },
          },
        },
      },
    };
    expect(walk(device).offenders).toEqual(["items[].ipHash", "items[].uaHash"]);
  });

  it("a truncated audit type fails the walk closed, at any depth (h3)", () => {
    // What the inventory writes for a cycle or past its depth cap: the fields below are not listed.
    const cut = { type: "object", ref: "AuditEventViewWire", truncated: true };
    const page = {
      type: "object",
      properties: {
        items: { type: "array", items: cut },
        chain: { type: "object", properties: { ok: { type: "boolean" } } },
      },
    };
    expect(() => walk(page)).toThrow(/truncated schema at items\[\] \(AuditEventViewWire\)/);
    expect(() => walk(cut)).toThrow(/truncated schema at \(root\)/);
    expect(() =>
      walk({ type: "object", properties: { target: { anyOf: [{ ...cut, ref: "anon" }] } } }),
    ).toThrow(/truncated schema at target \(anon\)/);
    // The same type written out in full walks (and its offenders are seen).
    expect(
      walk({
        type: "object",
        properties: { items: { type: "array", items: { type: "object", properties: {} } } },
      }).fields,
    ).toEqual(["items"]);
  });

  it("the wire types have no chain field and no device hash (compile time)", () => {
    type ChainField = "hash" | "prevHash" | "contentDigest" | "headHash" | "ipHash" | "uaHash";
    expectTypeOf<Extract<keyof AuditEventViewWire, ChainField>>().toEqualTypeOf<never>();
    expectTypeOf<Extract<keyof AuditChainStatusWire, ChainField>>().toEqualTypeOf<never>();
    expectTypeOf<
      Extract<keyof AuditLogPageWire["items"][number], ChainField>
    >().toEqualTypeOf<never>();
    expectTypeOf<Extract<keyof RecordHistoryWire["chain"], ChainField>>().toEqualTypeOf<never>();
  });
});
