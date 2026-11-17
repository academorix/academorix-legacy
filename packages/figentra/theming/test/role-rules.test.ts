import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  FIELD_PART_SELECTORS,
  RADIUS_ROLE_SELECTORS,
  SELECTION_CONTROL_SELECTORS,
  materialFallbacks,
  radiusRoleRules,
  renderRoleRules,
  selectionControlRules,
  structureRules,
  type RadiusRole,
} from "../src/core/role-rules";

const at = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const roles = Object.keys(RADIUS_ROLE_SELECTORS) as RadiusRole[];

describe("role rules (F31 copy of the radius roles and glass fallbacks)", () => {
  it("has the four roles of docs/standards/ui.md", () => {
    expect([...roles].sort()).toEqual(["control", "mark", "pill", "surface"]);
  });

  it("puts no selector on two roles, and none twice", () => {
    const all = roles.flatMap((r) => [...RADIUS_ROLE_SELECTORS[r]]);
    expect(new Set(all).size).toBe(all.length);
    for (const s of SELECTION_CONTROL_SELECTORS) expect(all).not.toContain(s);
  });

  it("keeps chips and badges pills and tags controls (they never swap)", () => {
    expect(RADIUS_ROLE_SELECTORS.pill).toContain(".chip");
    expect(RADIUS_ROLE_SELECTORS.control).toContain(".tag");
    expect(RADIUS_ROLE_SELECTORS.control).not.toContain(".chip");
  });

  it("renders every role selector into the component layer, with no !important", () => {
    const css = radiusRoleRules();
    expect(css.startsWith("@layer components {")).toBe(true);
    for (const r of roles) for (const s of RADIUS_ROLE_SELECTORS[r]) expect(css).toContain(s);
    expect(css).not.toContain("!important");
  });

  it("keeps radio and switch round, with two classes", () => {
    const css = selectionControlRules();
    for (const s of SELECTION_CONTROL_SELECTORS) {
      expect(s.split(" ").length).toBe(2);
      expect(css).toContain(s);
    }
    expect(css).toContain("var(--radius-pill)");
  });

  it("gives every field part border-box sizing and the edge width back from block padding", () => {
    const css = structureRules();
    for (const s of FIELD_PART_SELECTORS) expect(css).toContain(s);
    expect(css).toContain("box-sizing: border-box;");
    expect(css).toContain("var(--field-border-width");
  });

  it("turns glass solid under the three conditions", () => {
    const css = materialFallbacks();
    expect(css).toContain("prefers-reduced-transparency: reduce");
    expect(css).toContain("prefers-contrast: more");
    expect(css).toContain("@supports not");
    expect(css).toContain("backdrop-filter: none");
  });

  it("is deterministic and has no absolute path or date", () => {
    expect(renderRoleRules()).toBe(renderRoleRules());
    expect(renderRoleRules()).not.toMatch(/\/(home|work|Users)\//);
    expect(renderRoleRules()).not.toMatch(/\d{4}-\d{2}-\d{2}/);
  });

  it("is imported by nothing yet and adds no Stackra dependency", () => {
    expect(readFileSync(at("../src/index.ts"), "utf8")).not.toContain("role-rules");
    expect(readFileSync(at("../package.json"), "utf8")).not.toMatch(/@stackra/);
  });

  it("ships a NOTICE that names the source and the licence position", () => {
    const notice = readFileSync(at("../NOTICE"), "utf8");
    expect(notice).toContain("@stackra/tokens");
    expect(notice).toContain("MIT");
    expect(notice).toContain("src/core/role-rules.ts");
  });
});
