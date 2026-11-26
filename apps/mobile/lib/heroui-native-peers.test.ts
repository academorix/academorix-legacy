import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Guards the launch crash of iOS 1.1.0 (39/40), ACA-2379: heroui-native peers tailwind-variants ^3,
 * and its cn helper sets a custom `twMergeConfig` at import. tailwind-variants 4.x throws on any
 * `tv()` call with a custom merge config, so the app died before the first screen.
 *
 * Resolution is done the way Metro does it: heroui-native from this app, then tailwind-variants
 * from heroui-native's own location (its peer), never from the test's.
 */
const require = createRequire(import.meta.url);
const heroDir = dirname(require.resolve("heroui-native/package.json"));
const heroPkg = JSON.parse(readFileSync(join(heroDir, "package.json"), "utf8")) as {
  peerDependencies?: Record<string, string>;
};
const fromHero = createRequire(join(heroDir, "package.json"));
const tvPkgPath = fromHero.resolve("tailwind-variants/package.json");
const tvVersion = (JSON.parse(readFileSync(tvPkgPath, "utf8")) as { version: string }).version;

const major = (range: string): number => Number(/(\d+)/.exec(range)?.[1] ?? Number.NaN);

describe("heroui-native peer: tailwind-variants", () => {
  it("resolves a tailwind-variants major that heroui-native declares", () => {
    const wanted = heroPkg.peerDependencies?.["tailwind-variants"];
    expect(
      wanted,
      "heroui-native no longer peers tailwind-variants; update this test",
    ).toBeTruthy();
    expect(major(tvVersion)).toBe(major(wanted ?? ""));
  });

  it("runs tv() after heroui-native's merge config is set, as at app start", async () => {
    const tvModule = (await import(pathToFileURL(fromHero.resolve("tailwind-variants")).href)) as {
      tv: (config: object) => (props?: object) => string;
      defaultConfig: { twMergeConfig?: object };
    };
    // Same shape heroui-native's helpers/external/utils/cn.js assigns at import.
    tvModule.defaultConfig.twMergeConfig = {
      ...tvModule.defaultConfig.twMergeConfig,
      classGroups: {
        opacity: [{ opacity: ["disabled"] }],
        "border-w": [{ border: ["field-width"] }],
      },
    };
    const button = tvModule.tv({ base: "p-2 opacity-disabled", variants: { size: { sm: "p-1" } } });
    expect(() => button({ size: "sm" })).not.toThrow();
  });
});
