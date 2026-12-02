import { readFileSync } from "node:fs";
import { join } from "node:path";

import { ATTESTATION_KEYS, FLAG_CATALOGUE, layerFlags, type AppEnv } from "@academorix/api";
import { describe, expect, it } from "vitest";

import {
  LATEST_ATTESTATIONS_SQL,
  latestAttestationsParams,
  withoutAttestationFlags,
} from "../modules/config/functions/attestation-read";
import { pgArrayLiteral } from "@academorix/db";

/*
 * The attestation ledger read (ACA-2630, 22d round 4b), as plain code. Lukas's 22d phase A log
 * (services/platform/config/src/modules/flags/services/store.service.ts:174, 42601 `syntax error at or near ","`) showed the ledger
 * query binding a JavaScript array, which MikroORM writes as a comma list: every flag read then
 * served the catalogue only. These tests fail when the binding goes back to an array, when the
 * literal stops round-tripping, or when a ledger failure stops leaving the other flags standing.
 */

const ENVS: readonly AppEnv[] = ["development", "staging", "production"];

/** Reads a Postgres text[] literal back into its elements (the subset pgArrayLiteral writes). */
function parseLiteral(literal: string): string[] {
  expect(literal.startsWith("{") && literal.endsWith("}")).toBe(true);
  const body = literal.slice(1, -1);
  const out: string[] = [];
  let i = 0;
  while (i < body.length) {
    expect(body.charAt(i)).toBe('"');
    i += 1;
    let value = "";
    while (i < body.length && body.charAt(i) !== '"') {
      if (body.charAt(i) === "\\") i += 1;
      value += body.charAt(i);
      i += 1;
    }
    expect(body.charAt(i)).toBe('"');
    out.push(value);
    i += 1;
    if (body.charAt(i) === ",") i += 1;
  }
  return out;
}

describe("the ledger query binds one array literal", () => {
  it("has one placeholder, and its one parameter is a string, never an array", () => {
    expect(LATEST_ATTESTATIONS_SQL.split("?").length - 1).toBe(1);
    expect(LATEST_ATTESTATIONS_SQL).toContain("ANY(?::text[])");
    const params = latestAttestationsParams();
    expect(params).toHaveLength(1);
    for (const p of params) {
      expect(Array.isArray(p)).toBe(false);
      expect(typeof p).toBe("string");
    }
  });

  it("the literal holds every attestation key, in order", () => {
    expect(parseLiteral(latestAttestationsParams()[0])).toEqual([...ATTESTATION_KEYS]);
    expect(latestAttestationsParams()[0]).toBe(
      '{"video.privacy.assessmentSigned","ai.anthropic.globalAssessed"}',
    );
  });

  it("round-trips any value: empty, commas, braces, quotes and backslashes", () => {
    const values = ["", "a,b", "{x}", 'say "hi"', "back\\slash", "plain"];
    expect(parseLiteral(pgArrayLiteral(values))).toEqual(values);
    expect(pgArrayLiteral([])).toBe("{}");
  });

  it("store.ts sends this query and these parameters, not an array of keys", () => {
    const store = readFileSync(
      join(__dirname, "../modules/flags/services/store.service.ts"),
      "utf8",
    );
    expect(store).toContain("LATEST_ATTESTATIONS_SQL,");
    expect(store).toContain("latestAttestationsParams(),");
    expect(store).not.toMatch(/\[\[\.\.\.ATTESTATION_KEYS\]\]/);
  });
});

describe("a ledger that can't be read leaves every other flag standing", () => {
  const stored = {
    "video.privacy.assessmentSigned": true,
    "ai.anthropic.globalAssessed": true,
    "ai.engine": false,
  };

  it("drops every attestation flag and keeps every other override, without changing its input", () => {
    const before = { ...stored };
    expect(withoutAttestationFlags(stored)).toEqual({ "ai.engine": false });
    expect(stored).toEqual(before);
  });

  it("layered: an academy's module OFF still reads off, and each attestation flag reads off", () => {
    for (const env of ENVS) {
      const values = layerFlags(FLAG_CATALOGUE, env, {
        global: withoutAttestationFlags(stored),
        tenant: { messages: false },
        user: {},
      });
      expect({ env, messages: values.messages }).toEqual({ env, messages: false });
      for (const key of ATTESTATION_KEYS)
        expect({ env, key, on: values[key] }).toEqual({ env, key, on: false });
    }
  });

  it("store.ts falls back to it when the ledger read throws, instead of failing the whole read", () => {
    const store = readFileSync(
      join(__dirname, "../modules/flags/services/store.service.ts"),
      "utf8",
    );
    const fn = store.slice(store.indexOf("async function attestedGlobal("));
    const body = fn.slice(0, fn.indexOf("\n}\n"));
    expect(body).toMatch(
      /try \{\s*return attestedOverrides\(stored, await latestAttestations\(\)\);\s*\} catch/,
    );
    expect(body).toContain("return withoutAttestationFlags(stored);");
    expect(store).toContain(
      "needsAttestationRecords(stored) ? await attestedGlobal(stored) : stored",
    );
  });
});
