import { ATTESTATION_KEYS } from "@academorix/api";
import { PostgreSqlPlatform } from "@mikro-orm/postgresql";
import { describe, expect, it } from "vitest";

import {
  LATEST_ATTESTATIONS_SQL,
  latestAttestationsParams,
} from "../modules/config/functions/attestation-read";
import { pgArrayLiteral } from "@academorix/db";

/*
 * ACA-2587, 22d round 4b (wave w2): the Ops console's attestation list (`listFlagAttestations`,
 * and through it support `operatorFlags`) answered "an internal error occurred" in Lukas's 22d
 * phase A and C logs, every time with dbCode 42601 `syntax error at or near ","` from the ledger
 * query in store.ts. The list reads the ledger on every call, so it failed even with every
 * attestation flag off.
 *
 * This file proves the fix behaviourally, without a database or Encore: it hands the ledger query
 * and its parameters to MikroORM's own PostgreSQL platform, which is what `em.execute` uses to
 * inline the parameters before Postgres sees the text, and reads back what Postgres would get.
 * The old binding (a JavaScript array) comes out as `ANY('a', 'b'::text[])`, the 42601 in the
 * log; the new one is one text[] literal holding every key.
 */

const platform = new PostgreSqlPlatform();

/** What `em.execute(sql, params)` sends to Postgres: the parameters inlined by the platform. */
const inlined = (sql: string, params: readonly unknown[]): string =>
  platform.formatQuery(sql, [...params]);

/** The text between `ANY(` and the `::text[])` that closes it, as Postgres would receive it. */
function anyArgument(sql: string): string {
  const start = sql.indexOf("ANY(");
  const end = sql.indexOf("::text[])");
  expect(start).toBeGreaterThanOrEqual(0);
  expect(end).toBeGreaterThan(start);
  return sql.slice(start + "ANY(".length, end);
}

/**
 * Reads exactly one SQL string literal (plain `'…'` with `''` doubling, or `E'…'` with backslash
 * escapes, as MikroORM writes them) and returns its value; anything after the literal fails.
 */
function oneLiteral(text: string): string {
  const s = text.trimStart();
  const escaped = s.startsWith("E'");
  let i = escaped ? 2 : 1;
  expect(s.charAt(i - 1)).toBe("'");
  let value = "";
  for (;;) {
    expect(i).toBeLessThan(s.length);
    const c = s.charAt(i);
    if (escaped && c === "\\") {
      value += s.charAt(i + 1);
      i += 2;
    } else if (c === "'" && s.charAt(i + 1) === "'") {
      value += "'";
      i += 2;
    } else if (c === "'") {
      i += 1;
      break;
    } else {
      value += c;
      i += 1;
    }
  }
  // Nothing may follow the one literal: a comma here is the 42601 in Lukas's log.
  expect(s.slice(i)).toBe("");
  return value;
}

describe("the attestation ledger query as Postgres receives it (ACA-2587)", () => {
  it("binds every attestation key inside one text[] literal", () => {
    const sql = inlined(LATEST_ATTESTATIONS_SQL, latestAttestationsParams());
    const literal = oneLiteral(anyArgument(sql));
    expect(platform.unmarshallArray(literal)).toEqual([...ATTESTATION_KEYS]);
    expect(sql).not.toContain("?");
  });

  it("a JavaScript array in its place is the list Postgres refused with 42601", () => {
    // The binding before the fix, kept here as the witness of the bug: MikroORM spreads it.
    const sql = inlined(LATEST_ATTESTATIONS_SQL, [[...ATTESTATION_KEYS]]);
    const arg = anyArgument(sql);
    expect(arg).toBe(ATTESTATION_KEYS.map((k) => `'${k}'`).join(", "));
    expect(() => oneLiteral(arg)).toThrow();
  });

  it("a key with a quote, a double quote, a backslash, a brace or a comma stays one element", () => {
    const keys = ["a'b", 'c"d', "e\\f", "{g}", "h,i", ""];
    const sql = inlined(LATEST_ATTESTATIONS_SQL, [pgArrayLiteral(keys)]);
    expect(platform.unmarshallArray(oneLiteral(anyArgument(sql)))).toEqual(keys);
  });

  it("an empty key list is the empty array, never a bare ANY()", () => {
    const sql = inlined(LATEST_ATTESTATIONS_SQL, [pgArrayLiteral([])]);
    expect(oneLiteral(anyArgument(sql))).toBe("{}");
    expect(platform.unmarshallArray("{}")).toEqual([]);
  });
});
