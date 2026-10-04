import { existsSync, readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { baselineFromCss, renderBaselineModule } from "../src/build/baseline-source";
import { presetsFromCss, renderPresetJson } from "../src/build/presets-source";
import { UPSTREAM_TO_PRODUCT } from "../src/presets/map";
import { VENDORED_PRESETS } from "../src";

const at = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const read = (p: string) => readFileSync(at(p), "utf8");

describe("Property 10: vendored presets are faithful and clean (9.1, 9.3, 9.4)", () => {
  const regenerated = presetsFromCss(read("../vendor/heroui/theme-presets.css"));

  it("regenerating from the vendored upstream is byte-identical (drift test)", () => {
    expect(regenerated.map((p) => p.id).sort()).toEqual(VENDORED_PRESETS.map((p) => p.id).sort());
    for (const p of regenerated)
      expect(read(`../src/presets/generated/${p.id}.json`), p.id).toBe(renderPresetJson(p));
  });

  it("no radius or field-radius key in any preset file", () => {
    for (const p of VENDORED_PRESETS)
      for (const m of ["light", "dark"] as const) {
        expect(Object.keys(p[m])).not.toContain("radius");
        expect(Object.keys(p[m])).not.toContain("field-radius");
        for (const v of Object.values(p[m])) expect(v).toMatch(/^oklch\(/);
      }
  });

  it("no upstream product name in a generated file name, swatch name or app string", () => {
    const upstream = Object.keys(UPSTREAM_TO_PRODUCT).filter((k) => UPSTREAM_TO_PRODUCT[k] !== k);
    const names = [
      ...readdirSync(at("../src/presets/generated")),
      ...readdirSync(at("../assets/swatches")),
    ];
    for (const u of upstream) for (const n of names) expect(n.toLowerCase()).not.toContain(u);
    // Shipped app sources and the shared catalogue never name an upstream preset.
    const scan = (dir: string, out: string[] = []) => {
      if (!existsSync(dir)) return out;
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        if (e.name === "node_modules" || e.name.startsWith(".")) continue;
        const p = `${dir}/${e.name}`;
        if (e.isDirectory()) scan(p, out);
        else if (/\.(tsx?|json)$/.test(e.name)) out.push(p);
      }
      return out;
    };
    const files = [
      ...scan(at("../../../apps/console/src/components/appearance")),
      ...scan(at("../../../apps/console/src/components/dashboard/settings")),
      ...scan(at("../../../apps/mobile/components/appearance")),
      at("../../i18n/locales/en.json"),
      at("../../i18n/locales/ar.json"),
      at("../../i18n/locales/ru.json"),
      at("../../analytics/src/core/events.ts"),
    ].filter(existsSync);
    for (const f of files) {
      const text = readFileSync(f, "utf8").toLowerCase();
      for (const u of upstream) expect(text.includes(`"${u}"`), `${f} names ${u}`).toBe(false);
    }
  });
});

describe("licence-files (9.2)", () => {
  it("ships the Apache-2.0 text and a NOTICE with attribution and a modification statement", () => {
    const licence = read("../LICENSES/heroui-presets-APACHE-2.0.txt");
    expect(licence).toContain("Apache License");
    expect(licence).toContain("NextUI Inc.");
    const notice = read("../LICENSES/NOTICE");
    expect(notice).toContain("HeroUI");
    expect(notice).toContain("NextUI Inc.");
    expect(notice).toMatch(/modified/i);
    expect(notice).toContain("--radius");
  });
});

describe("baseline drift", () => {
  it("baseline.generated.ts matches @academorix/brand", () => {
    const src = baselineFromCss(read("../../brand/tokens.css"), read("../../brand/native.css"));
    expect(read("../src/core/baseline.generated.ts")).toBe(renderBaselineModule(src));
  });
});

describe("literals (module-boundary factories rule)", () => {
  it("the package source names no product, academy or typeface", () => {
    const files: string[] = [];
    const walk = (d: string) => {
      for (const e of readdirSync(d, { withFileTypes: true })) {
        const p = `${d}/${e.name}`;
        if (e.isDirectory()) walk(p);
        else if (
          e.name.endsWith(".ts") &&
          !e.name.endsWith(".generated.ts") &&
          !p.includes("/presets/map.ts")
        )
          files.push(p);
      }
    };
    walk(at("../src"));
    const banned = [
      /academorix\.com/i,
      /"figentra"/i,
      /"academorix"/,
      /"barlow/i,
      /"tajawal/i,
      /"en" \| "ar"/,
    ];
    for (const f of files) {
      const text = readFileSync(f, "utf8");
      for (const b of banned) expect(b.test(text), `${f} ${b}`).toBe(false);
    }
  });
});
