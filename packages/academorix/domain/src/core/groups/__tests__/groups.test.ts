import { describe, expect, it } from "vitest";

import * as root from "../../../index";
import * as academy from "../academy";
import * as care from "../care";
import * as coaching from "../coaching";
import * as comms from "../comms";
import * as core from "../core";
import * as insights from "../insights";
import * as money from "../money";

const GROUPS = { core, academy, coaching, care, money, comms, insights };

describe("domain group barrels (ACA-385)", () => {
  it("the root exports exactly the union of the seven groups", () => {
    const union = new Set(Object.values(GROUPS).flatMap((g) => Object.keys(g)));
    expect([...union].sort()).toEqual(Object.keys(root).sort());
  });

  it("no runtime export sits in two groups", () => {
    const seen = new Map<string, string>();
    const twice: string[] = [];
    for (const [name, g] of Object.entries(GROUPS))
      for (const key of Object.keys(g)) {
        if (seen.has(key)) twice.push(`${key}: ${seen.get(key)} + ${name}`);
        seen.set(key, name);
      }
    expect(twice).toEqual([]);
  });
});
