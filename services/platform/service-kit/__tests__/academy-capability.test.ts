/**
 * @file academy-capability.test.ts
 * @description The per-academy flag answer (`academyCapabilityOn`, flag-answer.ts) over the real
 * flag catalogue and its layering (`layerFlags`), for `staffPhoto.hideUnacknowledgedPublished`
 * (ACA-683 promotion #8d d4b, CTO 1 Dec): OFF must mean inert at BOTH levels.
 *
 *   platform off → inert for every academy, an academy ON included · platform on + academy off →
 *   inert for that academy · academy on → active for that academy only (a second academy with it
 *   off, or with no override, stays inert) · default off everywhere · the store unread → off.
 *
 * Purpose: config's `academyCapabilityFlag` answers exactly this for each academy, and every gated
 * path in files and Showcase reads it for its own academy.
 * Boundary: test-only; no Encore runtime or store; made-up layers.
 * Runtime: vitest (plain).
 * Governing contract: Linear ACA-683 (ACA-2964, ACA-2965); CTO d4b addendum, 1 Dec.
 */
import { FLAG_CATALOGUE, layerFlags, overrideRefusal, type AppEnv } from "@academorix/api";
import { describe, expect, it } from "vitest";

import { academyCapabilityOn } from "../flag-answer";

const KEY = "staffPhoto.hideUnacknowledgedPublished";
const ENVS: AppEnv[] = ["development", "staging", "production"];
type Layer = Record<string, boolean>;

/** The answer for one academy, as config computes it from what the store holds. */
function answer(env: AppEnv, global: Layer | null, tenant: Layer = {}): boolean {
  const values = layerFlags(FLAG_CATALOGUE, env, { global: global ?? {}, tenant });
  return academyCapabilityOn(global, values[KEY as keyof typeof values], KEY);
}

describe("staffPhoto.hideUnacknowledgedPublished per academy (ACA-683 #8d d4b)", () => {
  it("is per academy, never per member, and off by default in every environment", () => {
    expect(overrideRefusal(FLAG_CATALOGUE, KEY, "tenant", true)).toBeNull();
    expect(overrideRefusal(FLAG_CATALOGUE, KEY, "user", true)).toBe("not_overridable");
    for (const env of ENVS) expect([env, answer(env, {})]).toEqual([env, false]);
  });

  it("platform off: inert for every academy, an academy turned on included", () => {
    const platformOff = { [KEY]: false };
    for (const env of ENVS) {
      expect(answer(env, platformOff)).toBe(false);
      expect(answer(env, platformOff, { [KEY]: true })).toBe(false);
      expect(answer(env, platformOff, { [KEY]: false })).toBe(false);
    }
  });

  it("platform on + academy off: inert for that academy, active for the others", () => {
    const platformOn = { [KEY]: true };
    for (const env of ENVS) {
      expect(answer(env, platformOn, { [KEY]: false })).toBe(false);
      expect(answer(env, platformOn)).toBe(true);
    }
  });

  it("academy on: active for that academy only; a second academy stays inert", () => {
    for (const env of ENVS) {
      const pilot = answer(env, {}, { [KEY]: true });
      const second = answer(env, {});
      const secondOff = answer(env, {}, { [KEY]: false });
      expect([env, pilot, second, secondOff]).toEqual([env, true, false, false]);
    }
  });

  it("the store not read: off, whatever the academy layer says", () => {
    expect(academyCapabilityOn(null, true, KEY)).toBe(false);
    expect(academyCapabilityOn({}, "yes", KEY)).toBe(false);
  });
});
