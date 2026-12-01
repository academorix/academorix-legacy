import { describe, expect, it } from "vitest";

import {
  AGE_GROUP_TOKEN,
  MAX_NAME_PREFIXES,
  MAX_NAME_PREFIX_LENGTH,
  NAMING_KINDS,
  NAMING_RULE_KEYS,
  NO_NAMING_RULES,
  applyNamePrefix,
  expandNamePrefix,
  isNamingKind,
  namePrefixOptions,
  namePrefixesError,
  namingExamples,
  namingRulesChanges,
  namingRulesOf,
  namingRulesView,
  noNamingRules,
  normaliseNamePrefixes,
  startsWithPrefix,
  storedNamePrefixes,
  suggestedName,
  type NamingRules,
} from "../naming-rules";
import { REGISTRY_SPORTS, terminology } from "../../sports/sports";

/* Naming rules for teams, chat groups and channels (L5, ACA-1841): a suggestion, never forced. */

const rules: NamingRules = {
  team: [`${AGE_GROUP_TOKEN}-`, "GK-"],
  group: ["Parents-", "Coaches · "],
  channel: ["Team-"],
};

describe("the three kinds and their settings keys", () => {
  it("names one tenancy key per kind", () => {
    expect(NAMING_KINDS).toEqual(["team", "group", "channel"]);
    for (const k of NAMING_KINDS) expect(NAMING_RULE_KEYS[k]).toMatch(/^tenancy\.naming\./);
    expect(new Set(Object.values(NAMING_RULE_KEYS)).size).toBe(3);
  });

  it("knows its kinds only", () => {
    expect(isNamingKind("team")).toBe(true);
    expect(isNamingKind("channel")).toBe(true);
    expect(isNamingKind("broadcast")).toBe(false);
    expect(isNamingKind(1)).toBe(false);
  });

  it("starts empty: no prefix is set by default", () => {
    expect(noNamingRules(NO_NAMING_RULES)).toBe(true);
    expect(noNamingRules(rules)).toBe(false);
  });
});

describe("what the academy may store", () => {
  it("accepts short prefixes in any script, with a trailing space", () => {
    expect(namePrefixesError("group", ["Parents-", "أولياء-", "Родители ", "GK_2", "U12 · "])).toBe(
      null,
    );
    expect(namePrefixesError("team", [])).toBeNull();
    expect(namePrefixesError("team", [`${AGE_GROUP_TOKEN}-`, `${AGE_GROUP_TOKEN}`])).toBeNull();
  });

  it("refuses what isn't a short list of distinct prefixes", () => {
    const tooMany = Array.from({ length: MAX_NAME_PREFIXES + 1 }, (_, i) => `P${i}-`);
    for (const bad of [
      "U12-",
      null,
      [1],
      tooMany,
      [""],
      ["   "],
      [" U12"],
      ["U  12"],
      ["U12-", "u12-"],
      ["U12<"],
      ["{U12}"],
      ["---"],
      ["x".repeat(MAX_NAME_PREFIX_LENGTH + 1)],
    ])
      expect(namePrefixesError("team", bad), JSON.stringify(bad)).not.toBeNull();
    expect(namePrefixesError("team", ["x".repeat(MAX_NAME_PREFIX_LENGTH)])).toBeNull();
  });

  it("takes {ageGroup} once, in team prefixes only", () => {
    expect(namePrefixesError("group", [`${AGE_GROUP_TOKEN}-`])).toMatch(/team prefixes only/);
    expect(namePrefixesError("channel", [`${AGE_GROUP_TOKEN}-`])).toMatch(/team prefixes only/);
    expect(namePrefixesError("team", [`${AGE_GROUP_TOKEN}-${AGE_GROUP_TOKEN}`])).toMatch(/once/);
    // The placeholder doesn't count towards the length.
    expect(namePrefixesError("team", [`${AGE_GROUP_TOKEN}${"x".repeat(16)}`])).toBeNull();
  });

  it("tidies a request's white space before the check", () => {
    expect(normaliseNamePrefixes(["  U12\t-", "Parents  - "])).toEqual(["U12 -", "Parents - "]);
    expect(normaliseNamePrefixes("x")).toBe("x");
    expect(normaliseNamePrefixes([1, " a"])).toEqual([1, "a"]);
  });

  it("reads a broken stored value as no prefixes", () => {
    expect(storedNamePrefixes("team", ["U12-"])).toEqual(["U12-"]);
    expect(storedNamePrefixes("team", "U12-")).toEqual([]);
    expect(storedNamePrefixes("group", [`${AGE_GROUP_TOKEN}-`])).toEqual([]);
    expect(namingRulesOf({ team: ["A-"], group: 3 })).toEqual({
      team: ["A-"],
      group: [],
      channel: [],
    });
  });
});

describe("the prefixes the create form offers", () => {
  it("fills {ageGroup} with the team's age group", () => {
    expect(expandNamePrefix(`${AGE_GROUP_TOKEN}-`, { ageGroup: " U12 " })).toBe("U12-");
    expect(expandNamePrefix(`${AGE_GROUP_TOKEN}-`, { ageGroup: "Under  14" })).toBe("Under 14-");
    expect(expandNamePrefix("GK-", {})).toBe("GK-");
  });

  it("leaves out an age-group prefix without a usable age group", () => {
    expect(expandNamePrefix(`${AGE_GROUP_TOKEN}-`, {})).toBeNull();
    expect(expandNamePrefix(`${AGE_GROUP_TOKEN}-`, { ageGroup: "  " })).toBeNull();
    expect(expandNamePrefix(`${AGE_GROUP_TOKEN}-`, { ageGroup: "x".repeat(13) })).toBeNull();
    expect(expandNamePrefix(`${AGE_GROUP_TOKEN}-`, { ageGroup: "U12<" })).toBeNull();
    expect(namePrefixOptions("team", rules, {})).toEqual(["GK-"]);
  });

  it("offers each kind's prefixes in the academy's order, each once", () => {
    expect(namePrefixOptions("team", rules, { ageGroup: "U12" })).toEqual(["U12-", "GK-"]);
    expect(namePrefixOptions("group", rules)).toEqual(["Parents-", "Coaches · "]);
    expect(namePrefixOptions("channel", rules)).toEqual(["Team-"]);
    expect(
      namePrefixOptions(
        "team",
        { ...NO_NAMING_RULES, team: [`${AGE_GROUP_TOKEN}-`, "gk-"] },
        {
          ageGroup: "GK",
        },
      ),
    ).toEqual(["GK-"]);
  });
});

describe("applying a prefix", () => {
  it("puts the prefix in front of the typed name", () => {
    expect(applyNamePrefix("U12-", " Lions ")).toBe("U12-Lions");
    expect(applyNamePrefix("Parents · ", "Kit")).toBe("Parents · Kit");
  });

  it("never twice, whatever the letter case", () => {
    expect(applyNamePrefix("U12-", "u12-Lions")).toBe("u12-Lions");
    expect(startsWithPrefix("  U12-Lions", "u12-")).toBe(true);
    expect(startsWithPrefix("Lions", "U12-")).toBe(false);
  });

  it("keeps an empty name empty, so the endpoint still asks for one", () => {
    expect(applyNamePrefix("U12-", "  ")).toBe("");
  });
});

describe("the suggested name", () => {
  it("is the first offered prefix in front of the typed name", () => {
    expect(suggestedName("team", rules, "Lions", { ageGroup: "U12" })).toBe("U12-Lions");
    expect(suggestedName("group", rules, "Kit day")).toBe("Parents-Kit day");
  });

  it("keeps a name that already carries one of the academy's prefixes", () => {
    expect(suggestedName("team", rules, "GK-Saturday", { ageGroup: "U12" })).toBe("GK-Saturday");
  });

  it("is the name as typed when the academy has no prefix for the kind", () => {
    expect(suggestedName("channel", NO_NAMING_RULES, " Weekend ")).toBe("Weekend");
    expect(suggestedName("team", { ...NO_NAMING_RULES, team: [`${AGE_GROUP_TOKEN}-`] }, "A")).toBe(
      "A",
    );
  });
});

describe("the view and the audit", () => {
  it("answers the rules, the limits and the server's canManage", () => {
    expect(namingRulesView(rules, true)).toEqual({
      rules: {
        team: [`${AGE_GROUP_TOKEN}-`, "GK-"],
        group: ["Parents-", "Coaches · "],
        channel: ["Team-"],
      },
      maxPrefixes: MAX_NAME_PREFIXES,
      maxLength: MAX_NAME_PREFIX_LENGTH,
      ageGroupToken: AGE_GROUP_TOKEN,
      isDefault: false,
      canManage: true,
    });
    expect(namingRulesView(NO_NAMING_RULES, false)).toMatchObject({
      isDefault: true,
      canManage: false,
    });
  });

  it("audits only the kinds that changed, prefixes only", () => {
    expect(namingRulesChanges(rules, rules)).toEqual([]);
    expect(
      namingRulesChanges(NO_NAMING_RULES, { ...NO_NAMING_RULES, group: ["Parents-"] }),
    ).toEqual([{ field: "groupPrefixes", before: [], after: ["Parents-"], class: "public" }]);
    expect(namingRulesChanges(rules, NO_NAMING_RULES).map((c) => c.field)).toEqual([
      "teamPrefixes",
      "groupPrefixes",
      "channelPrefixes",
    ]);
  });
});

describe("examples for the hint", () => {
  it("come from each sport's own words and would all be accepted", () => {
    for (const key of REGISTRY_SPORTS) {
      const ex = namingExamples(terminology(key));
      expect(ex.team[0], key).toBe(`${AGE_GROUP_TOKEN}-`);
      for (const k of NAMING_KINDS) expect(namePrefixesError(k, [...ex[k]]), key).toBeNull();
    }
  });

  it("follow the sport's words, not a hard-coded sport", () => {
    const football = namingExamples(terminology("football"));
    const swimming = namingExamples(terminology("swimming"));
    expect(football.channel).toEqual([`${terminology("football").events}-`]);
    expect(swimming.channel).toEqual([`${terminology("swimming").events}-`]);
    expect(football.channel).not.toEqual(swimming.channel);
  });
});
