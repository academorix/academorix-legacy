import { describe, expect, it } from "vitest";

import { isStaleAthleteFact } from "../functions/athlete-facts.function";

describe("athlete facts ordering (X15)", () => {
  const t = (s: string) => new Date(`2026-11-11T${s}Z`);
  it("an older message never overwrites newer facts", () => {
    expect(isStaleAthleteFact(t("10:00:01"), t("10:00:00"))).toBe(true);
  });
  it("a newer or same-time message applies", () => {
    expect(isStaleAthleteFact(t("10:00:00"), t("10:00:01"))).toBe(false);
    expect(isStaleAthleteFact(t("10:00:00"), t("10:00:00"))).toBe(false);
  });
  it("undated writes (registration, interim sync) and first messages apply", () => {
    expect(isStaleAthleteFact(null, t("10:00:00"))).toBe(false);
    expect(isStaleAthleteFact(t("10:00:00"), undefined)).toBe(false);
  });
});
