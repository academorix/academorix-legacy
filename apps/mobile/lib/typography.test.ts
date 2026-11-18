import { readFileSync, readdirSync, statSync } from "fs";
import { join } from "path";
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

  it.each(["latin", "arabic", "cyrillic"] as const)("%s: no unit strings, no oklch", (script) => {
    applyScriptTypography(script);
    expect(calls).toHaveLength(2);
    for (const vars of calls)
      for (const [name, value] of Object.entries(vars)) {
        expect(name.startsWith("--tracking-") ? typeof value : "number", name).toBe("number");
        expect(String(value), name).not.toMatch(/em$|px$|oklch/);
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
