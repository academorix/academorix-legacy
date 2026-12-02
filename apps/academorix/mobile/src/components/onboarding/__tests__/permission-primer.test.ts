import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import { describe, expect, it } from "vitest";

const root = join(__dirname, "..", "..", "..", "..");

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (name === "node_modules" || name.startsWith(".")) return [];
    if (statSync(path).isDirectory()) return sources(path);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

// Spec 057 V.34: the camera and calendar OS prompts come from the permission primer's "Turn on".
// src/functions/calendar.function.ts asks again only after the primer (event-detail gates it; already granted is a
// no-op), and src/functions/media.function.ts is the image picker's own prompt (PhotoField gates its camera).
describe("the permission primer is the only place that asks for camera / calendar", () => {
  const allowed = new Set([
    "src/components/onboarding/permission-primer.tsx",
    "src/functions/calendar.function.ts",
    "src/functions/media.function.ts",
  ]);
  const files = ["src"].flatMap((d) => sources(join(root, d)));

  it("has no other OS prompt for them", () => {
    const offenders = files
      .map((f) => relative(root, f))
      .filter((f) => !allowed.has(f))
      .filter((f) =>
        /requestCameraPermissionsAsync\s*\(|requestCalendarPermissions\s*\(|\[\s*\w+\s*,\s*\w+\s*\]\s*=\s*useCameraPermissions/.test(
          readFileSync(join(root, f), "utf8"),
        ),
      );
    expect(offenders).toEqual([]);
  });

  it("asks behind the Turn on action", () => {
    const src = readFileSync(
      join(root, "src", "components", "onboarding", "permission-primer.tsx"),
      "utf8",
    );
    expect(src).toContain("const turnOn = async");
    expect(src.match(/ADAPTER\[kind\]\.request\(/g)).toHaveLength(1);
  });

  it("gates the photo field's camera on the primer", () => {
    const src = readFileSync(join(root, "src", "components", "shared", "photo-field.tsx"), "utf8");
    expect(src).toContain('primerStatus("camera")');
    expect(src).not.toMatch(/onPress=\{\(\) => void pick\("camera"\)\}/);
  });
});
