import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { REGISTRY_SPORTS, SPORTS, sport, terminology } from "@academorix/domain";

import { GENERIC_SPORT, isSportKey, NAMED_SPORT_KEYS, SPORT_KEYS } from "../index";

/*
 * Oversight has one list of sports and it is the domain registry's (AGENTS.md rule 2). The type is
 * the domain's own; this test holds the run-time list to the registry's, so a sport added or
 * renamed there is seen here, and checks that every sport has its words in the catalogue.
 */

describe("the sport keys", () => {
  it("are the keys of the domain sport registry, in the registry's order", () => {
    expect([...SPORT_KEYS]).toEqual(Object.keys(SPORTS));
  });

  it("keep the registry's fallback sport last and name it `generic`", () => {
    expect(SPORT_KEYS.at(-1)).toBe(GENERIC_SPORT);
    expect(GENERIC_SPORT).toBe("generic");
    expect(sport("a sport nobody coded").key).toBe(GENERIC_SPORT);
  });

  it("offer the registry's enabled sports to a filter or a form", () => {
    expect([...NAMED_SPORT_KEYS]).toEqual([...REGISTRY_SPORTS]);
    expect(NAMED_SPORT_KEYS).not.toContain(GENERIC_SPORT);
  });

  it("are recognised, and nothing else is", () => {
    for (const k of SPORT_KEYS) expect(isSportKey(k)).toBe(true);
    for (const k of ["other", "Football", "", "sailing"]) expect(isSportKey(k)).toBe(false);
  });

  it("have the sport's own words in the registry (never copied into Oversight)", () => {
    for (const k of SPORT_KEYS) {
      expect(sport(k).name.length).toBeGreaterThan(0);
      expect(terminology(k).event.length).toBeGreaterThan(0);
    }
  });
});

describe("the sports in the catalogue", () => {
  const catalogue = (code: string) =>
    JSON.parse(
      readFileSync(
        new URL(`../../../../figentra/i18n/assets/lang/${code}/oversight.json`, import.meta.url),
        "utf8",
      ),
    ) as Record<string, string>;

  it("have a name in English and Arabic, and no sport the registry does not have", () => {
    for (const code of ["en", "ar"]) {
      const c = catalogue(code);
      const named = Object.keys(c)
        .filter((k) => /^oversight\.sport\.[a-z_]+$/.test(k))
        .map((k) => k.slice("oversight.sport.".length));
      expect(named.sort(), code).toEqual([...SPORT_KEYS].sort());
    }
  });
});
