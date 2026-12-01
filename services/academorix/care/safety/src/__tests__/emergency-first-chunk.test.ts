import { readFileSync } from "node:fs";
import { join } from "node:path";

import { newPublicId } from "@academorix/db";
import { checkValue } from "@academorix/settings";
import { describe, expect, it } from "vitest";

import {
  chunksFor,
  firstChunkSize,
  HANDOFF_CHUNK,
  handedOffAfter,
} from "../modules/emergency/listeners/emergency-handoff.listener";
import defs, {
  FIRST_CHUNK_DEFAULT,
  FIRST_CHUNK_KEY,
  FIRST_CHUNK_MAX,
  FIRST_CHUNK_MIN,
  firstChunkFrom,
} from "../modules/safety_admin/functions/settings-definitions.function";

/*
 * `safety.emergency.firstChunkSize` (lead ruling EM-4, ACA-911): the first chunk of a fresh
 * emergency alert is a platform setting, default 50, kept between 10 and 200; the rest of the
 * hand-off goes in chunks of HANDOFF_CHUNK. The hand-off itself is covered by
 * emergency-fanout.test.ts and emergency-sweeper.test.ts (their counts follow chunksFor /
 * handedOffAfter).
 */

describe("the emergency first chunk setting (EM-4)", () => {
  const d = defs[FIRST_CHUNK_KEY];

  it("is a platform-only setting, default 50, that no academy or member can write", () => {
    expect(d.type).toBe("integer");
    expect(d.default).toBe(FIRST_CHUNK_DEFAULT);
    expect(FIRST_CHUNK_DEFAULT).toBe(50);
    expect(d.scopes).toEqual(["platform"]);
    expect(d.operatorOnly).toBe(true);
    for (const ok of [50, FIRST_CHUNK_MIN, FIRST_CHUNK_MAX]) {
      expect(d.validate?.(ok, { parent: null }), String(ok)).toBeNull();
      expect(checkValue(d, ok), String(ok)).toBeNull();
    }
    for (const bad of [FIRST_CHUNK_MIN - 1, FIRST_CHUNK_MAX + 1, 25.5])
      expect(checkValue(d, bad), String(bad)).not.toBeNull();
    expect(checkValue(d, "50")).not.toBeNull();
  });

  it("reads anything that is not a whole number as the default, and keeps the rest in range", () => {
    expect(firstChunkFrom(undefined)).toBe(FIRST_CHUNK_DEFAULT);
    expect(firstChunkFrom(null)).toBe(FIRST_CHUNK_DEFAULT);
    expect(firstChunkFrom("80")).toBe(FIRST_CHUNK_DEFAULT);
    expect(firstChunkFrom(Number.NaN)).toBe(FIRST_CHUNK_DEFAULT);
    expect(firstChunkFrom(12.5)).toBe(FIRST_CHUNK_DEFAULT);
    expect(firstChunkFrom(0)).toBe(FIRST_CHUNK_DEFAULT);
    expect(firstChunkFrom(-5)).toBe(FIRST_CHUNK_DEFAULT);
    expect(firstChunkFrom(3)).toBe(FIRST_CHUNK_MIN);
    expect(firstChunkFrom(10_000)).toBe(FIRST_CHUNK_MAX);
    expect(firstChunkFrom(80)).toBe(80);
  });

  it("is 50 for an academy when the platform never set it", async () => {
    expect(await firstChunkSize(newPublicId("tenant"))).toBe(FIRST_CHUNK_DEFAULT);
  });

  it("counts chunks and hand-offs with the first chunk, then HANDOFF_CHUNK", () => {
    expect(chunksFor(0)).toBe(0);
    expect(chunksFor(1)).toBe(1);
    expect(chunksFor(50)).toBe(1);
    expect(chunksFor(51)).toBe(2);
    expect(chunksFor(50 + HANDOFF_CHUNK)).toBe(2);
    expect(chunksFor(1_200)).toBe(1 + Math.ceil(1_150 / HANDOFF_CHUNK));
    expect(chunksFor(30, 10)).toBe(1 + Math.ceil(20 / HANDOFF_CHUNK));
    expect(handedOffAfter(0)).toBe(0);
    expect(handedOffAfter(1)).toBe(50);
    expect(handedOffAfter(3)).toBe(50 + 2 * HANDOFF_CHUNK);
    expect(handedOffAfter(2, 10)).toBe(10 + HANDOFF_CHUNK);
  });

  it("has its label and description in en, ar and ru", () => {
    const dir = join(__dirname, "../../../../../../packages/figentra/i18n/assets/lang");
    for (const lang of ["en", "ar", "ru"]) {
      const m = JSON.parse(readFileSync(join(dir, `${lang}.json`), "utf8")) as Record<
        string,
        string
      >;
      expect(m[d.i18n.label], `${lang} label`).toBeTruthy();
      expect(m[d.i18n.description!], `${lang} description`).toBeTruthy();
    }
  });
});
