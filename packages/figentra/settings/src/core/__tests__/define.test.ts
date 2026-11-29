import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { emitSettingsModule, i18nKeysOf, pagesOf } from "../../codegen";
import { checkValue, defineSettings, DefinitionError, type SettingSpec } from "../define";
import { buildRegistry } from "../registry";
import { describeBound, lessStrict } from "../stricter";
import { maskForAudit } from "../sensitivity";

const spec = (over: Partial<SettingSpec> = {}): SettingSpec => ({
  type: "integer",
  default: 1,
  scopes: ["tenant"],
  permission: { tenant: "x.edit" },
  sensitivity: "public",
  i18n: { label: "x.label" },
  page: "p",
  group: "g",
  surfaces: ["console"],
  ...over,
});

describe("defineSettings + validateDefinition", () => {
  it("stamps key and module", () => {
    const d = defineSettings("svc", { "a.b": spec() });
    expect(d["a.b"]).toMatchObject({ key: "a.b", module: "svc" });
  });

  it("rejects a secret at user scope (1.4)", () => {
    const d = defineSettings("svc", {
      "a.secret": spec({ type: "string", default: null, sensitivity: "secret", scopes: ["user"] }),
    });
    expect(() => buildRegistry([d])).toThrow(/user-scope/);
  });

  it("rejects a duplicate key naming it (1.2)", () => {
    const a = defineSettings("one", { "a.b": spec() });
    const b = defineSettings("two", { "a.b": spec() });
    expect(() => buildRegistry([a, b])).toThrow(DefinitionError);
    expect(() => buildRegistry([a, b])).toThrow(/a\.b.*one.*two/);
  });

  it("rejects a writable plan scope, a bad default and a mismatched comparator", () => {
    expect(() =>
      buildRegistry([defineSettings("s", { "a.b": spec({ scopes: ["plan" as never] }) })]),
    ).toThrow(/plan scope/);
    expect(() => buildRegistry([defineSettings("s", { "a.b": spec({ default: "x" }) })])).toThrow(
      /default is invalid/,
    );
    expect(() =>
      buildRegistry([defineSettings("s", { "a.b": spec({ stricterOnly: { kind: "true" } }) })]),
    ).toThrow(/needs boolean/);
    expect(() => buildRegistry([defineSettings("s", { "a.b": spec({ permission: {} }) })])).toThrow(
      /no permission/,
    );
  });

  it("allows distinctAcrossNodes only on a node-writable string", () => {
    const node = { scopes: ["tenant", "node"] as const, permission: { tenant: "x", node: "x" } };
    expect(() =>
      buildRegistry([defineSettings("s", { "a.b": spec({ ...node, distinctAcrossNodes: true }) })]),
    ).toThrow(/distinctAcrossNodes/);
    expect(() =>
      buildRegistry([
        defineSettings("s", {
          "a.b": spec({ type: "string", default: "A", distinctAcrossNodes: true }),
        }),
      ]),
    ).toThrow(/distinctAcrossNodes/);
    expect(() =>
      buildRegistry([
        defineSettings("s", {
          "a.b": spec({ ...node, type: "string", default: "A", distinctAcrossNodes: true }),
        }),
      ]),
    ).not.toThrow();
  });

  it("type-checks values", () => {
    const [d] = Object.values(defineSettings("s", { "a.b": spec({ ui: { min: 2, max: 5 } }) }));
    expect(checkValue(d!, 3)).toBeNull();
    expect(checkValue(d!, 1)).toMatch(/at least 2/);
    expect(checkValue(d!, 1.5)).toMatch(/whole/);
    const [t] = Object.values(
      defineSettings("s", { "a.t": spec({ type: "time", default: "09:00" }) }),
    );
    expect(checkValue(t!, "24:00")).toMatch(/HH:MM/);
  });
});

describe("stricter comparators", () => {
  it("min / max / superset / true", () => {
    expect(lessStrict("min", 7, 8)).toBe(true);
    expect(lessStrict("min", 9, 8)).toBe(false);
    expect(lessStrict("max", 800, 720)).toBe(true);
    expect(lessStrict("superset", ["owner"], ["owner", "admin"])).toBe(true);
    expect(lessStrict("superset", ["owner", "admin", "x"], ["owner", "admin"])).toBe(false);
    expect(lessStrict("true", false, true)).toBe(true);
    expect(lessStrict("true", false, false)).toBe(false);
    expect(describeBound("min", 8)).toBe("at least 8");
  });

  it("rank: an option later in the list (looser) than the parent is refused", () => {
    const rank = ["private", "team", "academy"];
    expect(lessStrict("rank", "academy", "team", rank)).toBe(true);
    expect(lessStrict("rank", "private", "team", rank)).toBe(false);
    expect(lessStrict("rank", "team", "team", rank)).toBe(false);
    expect(lessStrict("rank", "academy", null, rank)).toBe(false);
    expect(describeBound("rank", "team")).toBe("team or stricter");
  });
});

describe("sensitivity", () => {
  it("masks secrets as set / cleared and pii to the last 2", () => {
    expect(maskForAudit({ sensitivity: "secret" }, "sk_live_x")).toBe("set");
    expect(maskForAudit({ sensitivity: "secret" }, null)).toBe("cleared");
    expect(maskForAudit({ sensitivity: "pii" }, "AE070331234567890123456")).toBe("••••56");
    expect(maskForAudit({ sensitivity: "public" }, 3)).toBe(3);
  });
});

describe("codegen", () => {
  const reg = buildRegistry([
    defineSettings("s", {
      "b.one": spec({ i18n: { label: "b.one.label", description: "b.one.desc" }, order: 2 }),
      "b.two": spec({
        type: "enum",
        default: "a",
        ui: {
          options: [
            { id: "a", i18n: "o.a" },
            { id: "b", i18n: "o.b" },
          ],
        },
        i18n: { label: "b.two.label" },
        order: 1,
      }),
      "b.secret": spec({
        type: "string",
        default: null,
        sensitivity: "secret",
        i18n: { label: "s" },
      }),
    }),
  ]);

  it("is deterministic and carries no UI beyond static metadata", () => {
    const a = emitSettingsModule(reg);
    expect(emitSettingsModule(reg)).toBe(a);
    expect(a).toContain('"b.two": "a" | "b";');
    expect(a).toContain('"b.secret": string | null;');
    // order, then key: b.secret (0), b.two (1), b.one (2)
    expect(pagesOf(reg)[0]!.groups[0]!.keys).toEqual(["b.secret", "b.two", "b.one"]);
    expect(i18nKeysOf(reg)).toEqual([
      "b.one.desc",
      "b.one.label",
      "b.two.label",
      "o.a",
      "o.b",
      "s",
    ]);
  });
});

/*
 * Property 11: the package holds no product literal — no plan id, locale list, brand or
 * academy name. A scan of the sources (tests excluded).
 */
describe("literal-free package", () => {
  const FORBIDDEN = [
    // The product's name, built from parts so this test is itself literal-free.
    new RegExp(["acade", "morix"].join(""), "i"),
    /figentra/i,
    /\b(starter|business|enterprise)\b/,
    /["'](en|ar|ru)["']/,
    /#[0-9a-f]{6}\b/i,
  ];
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const f of readdirSync(dir)) {
      const p = join(dir, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (p.endsWith(".ts") && !p.endsWith(".test.ts")) files.push(p);
    }
  };
  walk(join(__dirname, "..", ".."));

  it.each(files)("%s has no product literal", (f) => {
    const src = readFileSync(f, "utf8");
    for (const re of FORBIDDEN) expect(src).not.toMatch(re);
  });
});
