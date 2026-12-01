/*
 * The app's switches (lib/flags.ts): HIGH parts are off in production unless a build turns them on,
 * and a build that names no environment gets the production defaults.
 */
import { describe, expect, it } from "vitest";

import { FLAG_KEYS, parseFlagList, resolveAppEnv, resolveFlags } from "../flags";

const LOCK = "oversight-mobile.biometricUnlock" as const;

describe("resolveAppEnv", () => {
  it("reads development and staging, in any case and with spaces", () => {
    expect(resolveAppEnv("development")).toBe("development");
    expect(resolveAppEnv(" Staging ")).toBe("staging");
  });

  it("reads anything else, and nothing, as production", () => {
    expect(resolveAppEnv(undefined)).toBe("production");
    expect(resolveAppEnv("")).toBe("production");
    expect(resolveAppEnv("prod")).toBe("production");
    expect(resolveAppEnv("preview")).toBe("production");
  });
});

describe("parseFlagList", () => {
  it("keeps only the keys the app knows", () => {
    expect([...parseFlagList(` ${LOCK} ,unknown.flag,,`)]).toEqual([LOCK]);
    expect(parseFlagList(undefined).size).toBe(0);
  });
});

describe("resolveFlags", () => {
  it("has the biometric lock off in production and on in the preview environments", () => {
    expect(FLAG_KEYS).toContain(LOCK);
    expect(resolveFlags({ appEnv: "production" })[LOCK]).toBe(false);
    expect(resolveFlags({ appEnv: "staging" })[LOCK]).toBe(true);
    expect(resolveFlags({ appEnv: "development" })[LOCK]).toBe(true);
  });

  it("turns a flag on in production only when the build names it", () => {
    expect(resolveFlags({ appEnv: "production", on: LOCK })[LOCK]).toBe(true);
  });

  it("lets the off list win over the on list and over a default", () => {
    expect(resolveFlags({ appEnv: "production", on: LOCK, off: LOCK })[LOCK]).toBe(false);
    expect(resolveFlags({ appEnv: "staging", off: LOCK })[LOCK]).toBe(false);
  });
});
