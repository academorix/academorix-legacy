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

// TASKLIST 5.5 / spec 053 Requirement 9.1: the system permission prompt is only ever shown by
// the Push Primer's "Turn on" action. `src/functions/push.ts` defines the adapter method; nothing else may
// call it or the expo-notifications prompt (camera and other permissions are not covered).
describe("the push primer is the only place that asks for notification permission", () => {
  const allowed = new Set([
    "src/components/notifications/push-primer.tsx",
    "src/functions/push.ts",
  ]);
  const files = ["app", "src", "walkthroughs"].flatMap((d) => sources(join(root, d)));

  it("calls requestPermission only from the primer", () => {
    const offenders = files
      .map((f) => relative(root, f))
      .filter((f) => !allowed.has(f))
      .filter((f) =>
        /\bpush\.requestPermission\s*\(|Notifications\.requestPermissionsAsync\s*\(/.test(
          readFileSync(join(root, f), "utf8"),
        ),
      );
    expect(offenders).toEqual([]);
  });

  it("calls it behind the Turn on action", () => {
    const src = readFileSync(
      join(root, "src", "components", "notifications", "push-primer.tsx"),
      "utf8",
    );
    expect(src.match(/push\.requestPermission\(/g)).toHaveLength(1);
    expect(src).toContain("const turnOn = async");
  });
});
