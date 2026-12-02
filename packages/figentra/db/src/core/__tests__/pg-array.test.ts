/**
 * ACA-3001: the shared Postgres array literal builders and the dev/test guard against a JS array
 * bound as a raw SQL parameter.
 */
import { describe, expect, it } from "vitest";

import { createOrmConfig } from "../orm";
import {
  ArrayParamError,
  arrayParamGuard,
  arrayParamGuardDefault,
  assertNoArrayParams,
  listPlaceholders,
  pgArrayLiteral,
  pgIntArrayLiteral,
} from "../pg-array";

describe("pgArrayLiteral", () => {
  it("quotes every element and escapes backslashes and double quotes", () => {
    expect(pgArrayLiteral(["a", "b"])).toBe('{"a","b"}');
    expect(pgArrayLiteral(['a"b', "c\\d"])).toBe('{"a\\"b","c\\\\d"}');
    expect(pgArrayLiteral(["", " ", ",", "}", "NULL"])).toBe('{""," ",",","}","NULL"}');
  });

  it("writes the empty list as {}", () => {
    expect(pgArrayLiteral([])).toBe("{}");
  });
});

describe("pgIntArrayLiteral", () => {
  it("writes integers, truncating, with NULL for a missing value", () => {
    expect(pgIntArrayLiteral([1, null, 3.9, -2])).toBe("{1,NULL,3,-2}");
    expect(pgIntArrayLiteral([])).toBe("{}");
  });

  it("refuses a value that is not a finite number", () => {
    expect(() => pgIntArrayLiteral([Number.NaN])).toThrow(RangeError);
    expect(() => pgIntArrayLiteral([Number.POSITIVE_INFINITY])).toThrow(RangeError);
  });
});

describe("the array-parameter guard", () => {
  it("numbers placeholders the way MikroORM fills them", () => {
    expect(listPlaceholders("SELECT ?? FROM t WHERE a = ? AND b IN (?) AND c \\? 'k'")).toEqual([
      false,
      false,
      true,
    ]);
    expect(listPlaceholders("INSERT INTO t (a, b) VALUES ( ? )")).toEqual([true]);
  });

  it("throws on an array bound to ANY(?::text[]) or a plain placeholder", () => {
    expect(() => assertNoArrayParams("SELECT 1 WHERE k = ANY(?::text[])", [["a"]])).toThrow(
      ArrayParamError,
    );
    expect(() => assertNoArrayParams("SELECT 1 WHERE a = ? AND b = ?", ["x", ["y", "z"]])).toThrow(
      /parameter 2/,
    );
  });

  it("lets an array through inside IN (?) or VALUES (?), and passes every literal", () => {
    expect(() => assertNoArrayParams("SELECT 1 WHERE k IN (?)", [["a", "b"]])).not.toThrow();
    expect(() => assertNoArrayParams("INSERT INTO t VALUES (?)", [[1, 2]])).not.toThrow();
    expect(() =>
      assertNoArrayParams("SELECT 1 WHERE k = ANY(?::text[])", [pgArrayLiteral(["a"])]),
    ).not.toThrow();
  });

  it("is the onQuery hook and leaves the SQL unchanged", () => {
    expect(arrayParamGuard("SELECT ?", [1])).toBe("SELECT ?");
  });

  it("is on by default under Vitest or NODE_ENV test / development, off elsewhere", () => {
    expect(arrayParamGuardDefault({ VITEST: "true" })).toBe(true);
    expect(arrayParamGuardDefault({ NODE_ENV: "test" })).toBe(true);
    expect(arrayParamGuardDefault({ NODE_ENV: "development" })).toBe(true);
    expect(arrayParamGuardDefault({ NODE_ENV: "production" })).toBe(false);
    expect(arrayParamGuardDefault({})).toBe(false);
  });

  it("is installed by createOrmConfig unless switched off", () => {
    const opts = { connectionString: () => "postgres://x", entities: [] };
    expect(createOrmConfig({ ...opts, guardArrayParams: true }).onQuery).toBe(arrayParamGuard);
    expect(createOrmConfig({ ...opts, guardArrayParams: false }).onQuery).toBeUndefined();
  });
});
