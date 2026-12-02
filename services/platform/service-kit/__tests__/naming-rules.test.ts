import { AGE_GROUP_TOKEN, NAMING_RULE_KEYS, NO_NAMING_RULES } from "@academorix/domain";
import { describe, expect, it, vi } from "vitest";

import {
  NAMING_RULES_FLAG,
  academyRootOf,
  checkedNamingRules,
  nameOnCreate,
  namingRulesOn,
  namingRulesRows,
  namingRulesWire,
  requireNamingRulesOn,
  storedNamingRules,
  type NamingRulesStoreRead,
} from "../naming-rules";

/* Naming rules (L5, ACA-1841): the shared server rule, without the Encore runtime. */

const store = (on: boolean) => async () => ({ on, source: "store" as const });

const saved = (values: Partial<Record<"team" | "group" | "channel", unknown>>) => {
  const entries = [
    { key: "tenancy.other", value: ["ignored"] },
    ...Object.entries(values).map(([kind, value]) => ({
      key:
        kind === "team"
          ? NAMING_RULE_KEYS.team
          : kind === "group"
            ? NAMING_RULE_KEYS.group
            : NAMING_RULE_KEYS.channel,
      value,
    })),
  ];
  return vi.fn<NamingRulesStoreRead>(async () => ({ entries }));
};

describe("the flag", () => {
  it("is tenancy.namingRules and opens only on a store answer", async () => {
    expect(NAMING_RULES_FLAG).toBe("tenancy.namingRules");
    expect(await namingRulesOn(store(true))).toBe(true);
    expect(await namingRulesOn(store(false))).toBe(false);
    // The catalogue default served while the store is unreadable is not an answer.
    expect(await namingRulesOn(async () => ({ on: true, source: "defaults" as const }))).toBe(
      false,
    );
    expect(
      await namingRulesOn(async () => {
        throw new Error("config unreachable");
      }),
    ).toBe(false);
  });

  it("refuses with tenancy_naming_rules_off while it is off", async () => {
    await expect(requireNamingRulesOn(store(false))).rejects.toMatchObject({
      code: "failed_precondition",
    });
    await expect(requireNamingRulesOn(store(true))).resolves.toBeUndefined();
  });
});

describe("the stored rules", () => {
  it("reads the three tenancy keys; a missing or broken value is none", async () => {
    expect(
      await storedNamingRules(saved({ team: [`${AGE_GROUP_TOKEN}-`], group: "Parents-" })),
    ).toEqual({ team: [`${AGE_GROUP_TOKEN}-`], group: [], channel: [] });
    expect(await storedNamingRules(saved({}))).toEqual(NO_NAMING_RULES);
  });
});

describe("the checked change", () => {
  it("tidies white space and keeps valid prefixes in order", () => {
    expect(
      checkedNamingRules({ team: ["  U12\t-", "GK-"], group: ["Parents- "], channel: [] }),
    ).toEqual({ team: ["U12 -", "GK-"], group: ["Parents- "], channel: [] });
  });

  it("refuses an invalid kind as invalid_argument, naming the kind", () => {
    for (const bad of [
      { team: [""], group: [], channel: [] },
      { team: [], group: [`${AGE_GROUP_TOKEN}-`], channel: [] },
      { team: [], group: [], channel: ["A-", "a-"] },
      { team: Array.from({ length: 11 }, (_, i) => `P${i}`), group: [], channel: [] },
    ]) {
      let thrown: unknown = null;
      try {
        checkedNamingRules(bad);
      } catch (e) {
        thrown = e;
      }
      expect(thrown, JSON.stringify(bad)).toMatchObject({ code: "invalid_argument" });
    }
  });

  it("writes one tenant row per kind", () => {
    expect(namingRulesRows("t1", { team: ["U12-"], group: [], channel: ["Team-"] })).toEqual([
      { layer: "tenant", tenantId: "t1", key: NAMING_RULE_KEYS.team, value: ["U12-"] },
      { layer: "tenant", tenantId: "t1", key: NAMING_RULE_KEYS.group, value: [] },
      { layer: "tenant", tenantId: "t1", key: NAMING_RULE_KEYS.channel, value: ["Team-"] },
    ]);
  });
});

describe("the wire view", () => {
  it("carries the rules, the limits and canManage", () => {
    expect(namingRulesWire({ team: ["U12-"], group: [], channel: [] }, false)).toEqual({
      rules: { team: ["U12-"], group: [], channel: [] },
      maxPrefixes: 10,
      maxLength: 16,
      ageGroupToken: AGE_GROUP_TOKEN,
      isDefault: false,
      canManage: false,
    });
    expect(namingRulesWire(NO_NAMING_RULES, true).isDefault).toBe(true);
  });

  it("changes the academy only at its root", () => {
    expect(academyRootOf({ grantedPaths: ["acme.downtown.u10"] })).toBe("acme");
    expect(academyRootOf({ grantedPaths: [] })).toBe("academy");
  });
});

describe("the name a create endpoint keeps", () => {
  const rules = saved({ team: [`${AGE_GROUP_TOKEN}-`, "GK-"], group: ["Parents-"], channel: [] });

  it("applies an offered prefix on create", async () => {
    expect(
      await nameOnCreate({
        kind: "team",
        name: "Lions",
        namePrefix: "U12-",
        creating: true,
        context: { ageGroup: "U12" },
        flag: store(true),
        store: rules,
      }),
    ).toBe("U12-Lions");
    expect(
      await nameOnCreate({
        kind: "group",
        name: "Kit day",
        namePrefix: "Parents-",
        creating: true,
        flag: store(true),
        store: rules,
      }),
    ).toBe("Parents-Kit day");
  });

  it("never puts the prefix in twice", async () => {
    expect(
      await nameOnCreate({
        kind: "team",
        name: "gk-Saturday",
        namePrefix: "GK-",
        creating: true,
        flag: store(true),
        store: rules,
      }),
    ).toBe("gk-Saturday");
  });

  it("keeps the staff override: no prefix sent is the name as typed, flag on or off", async () => {
    for (const namePrefix of [undefined, null, ""])
      for (const on of [true, false]) {
        const read = saved({ team: ["GK-"] });
        expect(
          await nameOnCreate({
            kind: "team",
            name: "Lions Elite",
            namePrefix,
            creating: true,
            flag: store(on),
            store: read,
          }),
        ).toBe("Lions Elite");
        expect(read).not.toHaveBeenCalled();
      }
  });

  it("refuses a prefix while the flag is off", async () => {
    await expect(
      nameOnCreate({
        kind: "team",
        name: "Lions",
        namePrefix: "GK-",
        creating: true,
        flag: store(false),
        store: rules,
      }),
    ).rejects.toMatchObject({ code: "failed_precondition" });
  });

  it("refuses a prefix the academy doesn't offer for the kind", async () => {
    for (const [kind, namePrefix, ageGroup] of [
      ["team", "U14-", "U12"],
      ["team", `${AGE_GROUP_TOKEN}-`, "U12"],
      ["group", "GK-", null],
      ["channel", "Parents-", null],
    ] as const)
      await expect(
        nameOnCreate({
          kind,
          name: "Lions",
          namePrefix,
          creating: true,
          context: { ageGroup },
          flag: store(true),
          store: rules,
        }),
      ).rejects.toMatchObject({ code: "invalid_argument" });
  });

  it("refuses a prefix on an edit", async () => {
    await expect(
      nameOnCreate({
        kind: "team",
        name: "Lions",
        namePrefix: "GK-",
        creating: false,
        flag: store(true),
        store: rules,
      }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });
});
