// Academorix file contract:
// Purpose: proves a video job's input URL lifetime: the hour by default, a shorter one when asked (the EU GPU job's 15 minutes), never longer than the hour and never under a minute.
// Boundary: pure; plain vitest, no Encore.
// Runtime: vitest
// Governing contract: apps/academorix/help/src/internal/adr/0073-video-analysis-cpu-doha.md (Addendum: EU GPU processing)

import { describe, expect, it } from "vitest";

import {
  INPUT_URL_TTL_S,
  inputUrlTtl,
  MIN_INPUT_URL_TTL_S,
} from "../functions/video-job-ttl.function";

describe("a video job's input URL lifetime", () => {
  it("is the hour unless a job asks for less", () => {
    expect(inputUrlTtl(undefined)).toBe(3600);
    expect(INPUT_URL_TTL_S).toBe(3600);
  });

  it("gives the EU GPU job its 15 minutes", () => {
    expect(inputUrlTtl(15 * 60)).toBe(900);
  });

  it("never lives longer than the hour, never under a minute, and is whole seconds", () => {
    expect(inputUrlTtl(7 * 24 * 3600)).toBe(INPUT_URL_TTL_S);
    expect(inputUrlTtl(0)).toBe(MIN_INPUT_URL_TTL_S);
    expect(inputUrlTtl(-5)).toBe(MIN_INPUT_URL_TTL_S);
    expect(inputUrlTtl(900.9)).toBe(900);
    expect(inputUrlTtl(Number.NaN)).toBe(INPUT_URL_TTL_S);
    expect(inputUrlTtl(Number.POSITIVE_INFINITY)).toBe(INPUT_URL_TTL_S);
  });
});
