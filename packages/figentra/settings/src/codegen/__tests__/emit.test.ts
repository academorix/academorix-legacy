import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { defineSettings, type SettingSpec } from "../../core/define";
import { buildRegistry } from "../../core/registry";
import { compactFormMeta, emitSettingsModule, formMetaOf, pagesOf } from "../emit";

/*
 * The generated module writes each key's Form Metadata compactly and derives the pages when it
 * loads (console bundle diet, 28 Nov 2026). What a client reads must be what it read before:
 * every key's full metadata, field for field and in the same field order, and the same pages.
 */

const spec = (over: Partial<SettingSpec> = {}): SettingSpec => ({
  type: "boolean",
  default: false,
  scopes: ["tenant"],
  permission: { tenant: "settings.manage" },
  sensitivity: "public",
  i18n: { label: "x", description: "y" },
  page: "general",
  group: "basics",
  surfaces: ["console"],
  ...over,
});

const registry = buildRegistry([
  defineSettings("config", {
    // Everything usual: label and description keys follow from the key.
    "alpha.plain": spec({
      i18n: { label: "setting.alpha.plain", description: "setting.alpha.plain.description" },
    }),
    // No description, a label of its own, a later order and both surfaces.
    "alpha.labelled": spec({
      i18n: { label: "setting.shared.label" },
      order: 3,
      surfaces: ["console", "mobile"],
      keywords: ["search", "words"],
    }),
    // A custom page (its control is "custom"), a json value and the platform scope.
    "beta.custom": spec({
      type: "json",
      default: { on: true, list: [1, 2] },
      scopes: ["platform"],
      permission: {},
      i18n: { label: "setting.beta.custom", description: "setting.other.description" },
      page: "advanced",
      group: "extras",
      ui: { customPage: "beta-page" },
      operatorOnly: true,
    }),
    // A control other than the type's own, with bounds and a unit.
    "beta.text": spec({
      type: "string",
      default: "",
      i18n: { label: "setting.beta.text", description: "setting.beta.text.description" },
      page: "advanced",
      group: "extras",
      order: 1,
      ui: { control: "textarea" },
    }),
    "beta.days": spec({
      type: "integer",
      default: 7,
      i18n: { label: "setting.beta.days", description: "setting.beta.days.description" },
      page: "advanced",
      group: "Upper",
      ui: { min: 1, max: 90, unit: "setting.unit.days" },
      lockable: true,
      stricterOnly: { kind: "max" },
      planGate: "pro",
    }),
    // An enum with options, ranked, per academy and member.
    "gamma.level": spec({
      type: "enum",
      default: "low",
      scopes: ["tenant", "user"],
      i18n: { label: "setting.gamma.level", description: "setting.gamma.level.description" },
      page: "advanced",
      group: "aBz",
      ui: {
        options: [
          { id: "high", i18n: "setting.option.high" },
          { id: "low", i18n: "setting.option.low" },
        ],
      },
      stricterOnly: { kind: "rank" },
      perTenantUser: true,
    }),
    // A secret: its default is null and it is never on the mobile app.
    "gamma.secret": spec({
      type: "string",
      default: null,
      sensitivity: "secret",
      i18n: { label: "setting.gamma.secret", description: "setting.gamma.secret.description" },
      page: "advanced",
      group: "aby",
    }),
  }),
]);

const dir = mkdtempSync(join(tmpdir(), "settings-emit-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

/** The emitted module, loaded the way a client loads it. */
async function emitted(): Promise<{ SETTINGS_FORM: unknown; SETTINGS_PAGES: unknown }> {
  const file = join(dir, "settings.ts");
  writeFileSync(file, emitSettingsModule(registry));
  return import(file);
}

const full = () => Object.fromEntries(Object.values(registry).map((d) => [d.key, formMetaOf(d)]));

describe("emitSettingsModule (compact Form Metadata)", () => {
  it("loads every key's full Form Metadata, field for field and in the same order", async () => {
    const mod = await emitted();
    expect(mod.SETTINGS_FORM).toStrictEqual(full());
    expect(JSON.stringify(mod.SETTINGS_FORM)).toBe(JSON.stringify(full()));
  });

  it("derives the same pages as pagesOf, in code-unit order", async () => {
    const mod = await emitted();
    expect(mod.SETTINGS_PAGES).toStrictEqual(pagesOf(registry));
    // Upper case sorts before lower case: "Upper" < "aBz" < "aby".
    expect(pagesOf(registry)[0]?.groups.map((g) => g.id)).toEqual([
      "Upper",
      "aBz",
      "aby",
      "extras",
    ]);
  });

  it("writes only what differs from what formMeta fills in", () => {
    const entry = (key: string) => {
      const def = registry[key];
      if (!def) throw new Error(`no ${key}`);
      return compactFormMeta(formMetaOf(def));
    };
    expect(entry("alpha.plain")).toStrictEqual({
      module: "config",
      type: "boolean",
      default: false,
      scopes: ["tenant"],
      page: "general",
      group: "basics",
    });
    expect(entry("alpha.labelled")).toMatchObject({
      label: "setting.shared.label",
      description: null,
      order: 3,
      surfaces: ["console", "mobile"],
    });
    expect(entry("beta.custom")).not.toHaveProperty("control");
    expect(entry("beta.custom")).toMatchObject({ customPage: "beta-page", operatorOnly: true });
    expect(entry("beta.text")).toMatchObject({ control: "textarea" });
    expect(entry("gamma.secret")).toMatchObject({ sensitivity: "secret", default: null });
  });

  it("is smaller than the full metadata it stands for", () => {
    const source = emitSettingsModule(registry);
    const form = source.slice(source.indexOf("export const SETTINGS_FORM"));
    expect(form).not.toContain('"label": "setting.alpha.plain"');
    expect(form).not.toContain('"customPage": null');
    expect(source).toContain("/* @__PURE__ */ pagesOfForm(SETTINGS_FORM)");
    // Pure calls: the module stays free of side effects for the bundler, as the plain object was.
    for (const key of Object.keys(registry))
      expect(source).toContain(`/* @__PURE__ */ formMeta(${JSON.stringify(key)}, {`);
  });
});
