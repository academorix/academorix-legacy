import { readFileSync, readdirSync, statSync } from "fs";
import { dirname, join } from "path";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Android's Fabric rejects a string `letterSpacing` (blank screen after sign-in, 2026-10-25) and
// react-native-svg can't parse oklch: runtime variables and native colours must be RN-ready.
const { calls, platform } = vi.hoisted(() => ({
  calls: [] as Record<string, string | number>[],
  platform: { OS: "android" },
}));
vi.mock("react-native", () => ({ Platform: platform }));
vi.mock("uniwind", () => ({
  Uniwind: { updateCSSVariables: (_: string, v: Record<string, string | number>) => calls.push(v) },
}));
for (const m of [
  "@expo-google-fonts/barlow",
  "@expo-google-fonts/barlow-condensed",
  "@expo-google-fonts/changa",
  "@expo-google-fonts/roboto",
  "@expo-google-fonts/roboto-condensed",
  "@expo-google-fonts/tajawal",
])
  // Every font export is a stub asset id (the real ones require .ttf files).
  vi.doMock(
    m,
    () =>
      new Proxy({}, { has: (_, k) => k !== "then", get: (_, k) => (k === "then" ? undefined : 1) }),
  );

const { applyScriptTypography } = await import("./typography");

describe("applyScriptTypography on native", () => {
  beforeEach(() => {
    calls.length = 0;
    platform.OS = "android";
  });

  it.each(["latin", "arabic", "cyrillic", "complex"] as const)(
    "%s: no unit strings, no oklch",
    (script) => {
      applyScriptTypography(script);
      expect(calls).toHaveLength(2);
      for (const vars of calls)
        for (const [name, value] of Object.entries(vars)) {
          if (name.startsWith("--tracking-")) expect(typeof value, name).toBe("number");
          expect(String(value), name).not.toMatch(/em$|px$|oklch/);
        }
    },
  );

  it("the four HeroUI weight variables follow the script (c-list 29)", () => {
    const font = (script: "latin" | "arabic" | "cyrillic" | "complex") => {
      calls.length = 0;
      applyScriptTypography(script);
      return calls[0] as Record<string, string>;
    };
    expect(font("latin")["--font-semibold"]).toBe("Barlow_600SemiBold");
    // Tajawal has no 600: semibold takes 700, like the body roles.
    expect(font("arabic")["--font-semibold"]).toBe("Tajawal_700Bold");
    expect(font("arabic")["--font-medium"]).toBe("Tajawal_500Medium");
    expect(font("cyrillic")["--font-normal"]).toBe("Roboto_400Regular");
    // Each equals its body role in every script.
    for (const s of ["latin", "arabic", "cyrillic", "complex"] as const) {
      const v = font(s);
      expect(v["--font-normal"]).toBe(v["--font-body"]);
      expect(v["--font-medium"]).toBe(v["--font-body-medium"]);
      expect(v["--font-semibold"]).toBe(v["--font-body-semibold"]);
      expect(v["--font-bold"]).toBe(v["--font-body-bold"]);
    }
  });

  it("Arabic zeroes every tracking step", () => {
    applyScriptTypography("arabic");
    expect(calls[0]?.["--tracking-wide"]).toBe(0);
    expect(calls[0]?.["--tracking-tighter"]).toBe(0);
  });
});

describe("native sources", () => {
  const root = join(__dirname, "..");
  const files: string[] = [];
  const walk = (d: string) => {
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.tsx?$/.test(n) && !n.endsWith(".test.ts")) files.push(p);
    }
  };
  for (const d of ["app", "components", "lib"]) walk(join(root, d));

  it("never hand an oklch token to a native prop", () => {
    const bad = files.filter((f) => {
      const s = readFileSync(f, "utf8");
      return /["'`]oklch\(/.test(s) || (s.includes("SEMANTIC_TOKENS") && !s.includes("toHex("));
    });
    expect(bad).toEqual([]);
  });

  // A third-party view ignores `className` unless wrapped (withUniwind): the onboarding
  // SafeAreaView lost `flex-1` and its steps collapsed to zero height (2026-10-25).
  it("take SafeAreaView from @/components/ui/styled", () => {
    const bad = files.filter((f) =>
      /import \{[^}]*\bSafeAreaView\b[^}]*\} from "react-native-safe-area-context"/.test(
        readFileSync(f, "utf8"),
      ),
    );
    expect(bad.filter((f) => !f.endsWith("styled.tsx"))).toEqual([]);
  });
});

// vc38 (Android): no brand font loaded at all. Uniwind sends `react-native` imports to its own
// re-export, which has no `AssetRegistry`; expo-asset reads it there, `Asset.fromModule` threw and
// `useFonts(APP_FONTS)` failed. metro.config.js routes expo-asset straight to React Native.
describe("fonts reach the native build (metro passthrough)", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { bypassesUniwind } = require("../metro-react-native-passthrough.js") as {
    bypassesUniwind: (moduleName: string, origin: string) => boolean;
  };
  const pnpmAsset =
    "/repo/node_modules/.pnpm/expo-asset@58.0.21_expo@58/node_modules/expo-asset/build/Asset.js";

  it("expo-asset's react-native import skips Uniwind", () => {
    expect(bypassesUniwind("react-native", pnpmAsset)).toBe(true);
    expect(
      bypassesUniwind("react-native", "C:\\repo\\node_modules\\expo-asset\\build\\Asset.js"),
    ).toBe(true);
  });

  it("app code and other packages keep Uniwind's components", () => {
    expect(bypassesUniwind("react-native", "/repo/apps/mobile/components/brand/wordmark.tsx")).toBe(
      false,
    );
    expect(bypassesUniwind("react-native", "/repo/node_modules/heroui-native/lib/index.js")).toBe(
      false,
    );
    expect(bypassesUniwind("expo-modules-core", pnpmAsset)).toBe(false);
  });

  it("metro.config.js applies it", () => {
    const metro = readFileSync(join(__dirname, "..", "metro.config.js"), "utf8");
    expect(metro).toMatch(/bypassesUniwind\(moduleName, context\.originModulePath\)/);
  });

  it("the gap it covers: expo-asset takes AssetRegistry from react-native", () => {
    const asset = readFileSync(join(dirname(require.resolve("expo-asset")), "Asset.js"), "utf8");
    expect(asset).toMatch(/import \{ AssetRegistry \} from 'react-native'/);
  });
});
