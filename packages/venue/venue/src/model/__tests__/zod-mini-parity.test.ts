import { describe, expect, it } from "vitest";

import fixture from "../../zod-mini-parity.generated.json";
import { z } from "../zod";

import { venueModelSchema } from "../model";

/*
 * zod/mini parity (console bundle diet). These schemas moved from zod classic to zod/mini, which
 * has the same validation core without the method layer. zod-mini-parity.generated.json was written
 * once from the zod classic schemas at the commit before the move: for every schema, a base input
 * and a few hundred edits of it (each field missing, null, the wrong type, at and past every
 * length and number bound, an unknown key, every enum value), with what classic answered: accepted
 * (and a fingerprint of the parsed output) or refused (each issue's code, path and message). The
 * mini schemas must answer every case the same.
 */

const PathSchema = z.array(z.union([z.string(), z.number()]));
const OutcomeSchema = z.union([
  z.object({ ok: z.literal(true), h: z.number() }),
  z.object({ ok: z.literal(false), i: z.array(z.tuple([z.string(), z.string(), z.string()])) }),
]);
const GoldenSchema = z.object({
  jsonSchemas: z.record(z.string(), z.number()),
  schemas: z.record(
    z.string(),
    z.object({
      base: z.unknown(),
      cases: z.array(z.tuple([PathSchema, z.unknown(), OutcomeSchema])),
    }),
  ),
});
type Path = z.output<typeof PathSchema>;
type Outcome = z.output<typeof OutcomeSchema>;
type Parser = {
  safeParse: (v: unknown) => {
    success: boolean;
    data?: unknown;
    error?: { issues: { code: string; path: PropertyKey[]; message: string }[] };
  };
};

const golden = GoldenSchema.parse(fixture);

/** The fixture's JSON stand-ins for values JSON can't hold (undefined, NaN, sets, repeated arrays). */
function decode(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(decode);
  if (v === null || typeof v !== "object") return v;
  if ("$u" in v) return undefined;
  if ("$rep" in v && Array.isArray(v.$rep)) {
    const [n, el] = v.$rep;
    return Array.from({ length: Number(n) }, () => decode(el));
  }
  if ("$n" in v) return v.$n === "-0" ? -0 : Number(v.$n);
  if ("$set" in v && Array.isArray(v.$set)) return new Set(v.$set.map(decode));
  if ("$date" in v) return new Date(v.$date === "invalid" ? Number.NaN : String(v.$date));
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, decode(x)]));
}

function encode(v: unknown): unknown {
  if (v === undefined) return { $u: 1 };
  if (typeof v === "number") {
    if (Number.isNaN(v)) return { $n: "NaN" };
    if (v === Infinity) return { $n: "Infinity" };
    if (v === -Infinity) return { $n: "-Infinity" };
    if (Object.is(v, -0)) return { $n: "-0" };
    return v;
  }
  if (typeof v === "bigint") return { $big: String(v) };
  if (typeof v === "function") return { $fn: 1 };
  if (v instanceof Set) return { $set: [...v].map(encode) };
  if (v instanceof Map) return { $map: [...v].map(([k, x]) => [encode(k), encode(x)]) };
  if (v instanceof Date) return { $date: Number.isNaN(v.getTime()) ? "invalid" : v.toISOString() };
  if (Array.isArray(v)) return v.map(encode);
  if (v && typeof v === "object")
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, encode(x)]));
  return v;
}

/** The first 48 bits of the SHA-1 of the encoded value, as the generator wrote them. */
async function fingerprint(v: unknown): Promise<number> {
  const bytes = new TextEncoder().encode(JSON.stringify(encode(v)));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-1", bytes));
  return digest.slice(0, 6).reduce((n, b) => n * 256 + b, 0);
}

function withEdit(base: unknown, path: Path, value: unknown): unknown {
  const v = decode(value);
  if (path.length === 0) return v;
  const input = structuredClone(decode(base));
  let node: unknown = input;
  for (const k of path.slice(0, -1)) {
    if (node === null || typeof node !== "object") return input;
    node = Reflect.get(node, k);
  }
  if (node === null || typeof node !== "object") return input;
  const last = path[path.length - 1];
  if (last === undefined) return input;
  if (v === undefined && !Array.isArray(node)) Reflect.deleteProperty(node, last);
  else Reflect.set(node, last, v);
  return input;
}

async function outcome(schema: Parser, input: unknown): Promise<Outcome> {
  const r = schema.safeParse(input);
  if (r.success) return { ok: true, h: await fingerprint(r.data) };
  return {
    ok: false,
    i: (r.error?.issues ?? []).map((x) => [x.code, x.path.map(String).join("."), x.message]),
  };
}

const SCHEMAS: Record<string, Parser> = {
  "venue/model#venueModelSchema": venueModelSchema,
};

describe("zod/mini answers every golden case as zod classic did", () => {
  it("covers every schema the fixture lists", () => {
    expect(Object.keys(SCHEMAS).sort()).toEqual(Object.keys(golden.schemas).sort());
  });
  it.each(Object.entries(golden.schemas))("%s", async (key, { base, cases }) => {
    const schema = SCHEMAS[key];
    expect(schema).toBeDefined();
    if (!schema) return;
    const got = await Promise.all(
      cases.map(([path, value]) => outcome(schema, withEdit(base, path, value))),
    );
    expect(got).toEqual(cases.map(([, , want]) => want));
  });
});
