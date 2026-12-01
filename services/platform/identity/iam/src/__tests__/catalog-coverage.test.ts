import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { ACADEMORIX_PERMISSIONS } from "@academorix/iam";
import { describe, expect, it } from "vitest";

/*
 * IAM permission catalog coverage.
 *
 * Test 1: every used permission key in services/ is in the catalog.
 * Test 1b: every useCan("key") a client reads (apps/academorix/console/src, apps/academorix/mobile, packages/) is in the
 *          catalog (row 15.29; the flag half lives in services/platform/config/src/__tests__/catalog-coverage.test.ts).
 * Test 2: every catalog entry has a label and group (no i18n keys; labels are English strings).
 * Test 3: every catalog key is used in services/, packages/ (excluding the catalog itself and roles.ts),
 *          apps/academorix/console/src or apps/academorix/mobile, or listed in RESERVED.
 * Test 4: the unknownKeys guard works (detects unknown keys, ignores known ones).
 *
 * Reserved keys: unused at 2026-10-13 — review.
 */
const RESERVED: Record<string, string> = {
  "settings.ownership.transfer": "unused at 2026-10-13 — review",
  "documents.upload": "unused at 2026-10-13 — review",
  "offers.respond": "unused at 2026-10-13 — review",
  "messages.reply": "unused at 2026-10-13 — review",
  "pickup.manage": "unused at 2026-10-13 — review",
  "pickup.release": "unused at 2026-10-13 — review",
  "invoices.pay": "unused at 2026-10-13 — review",
  "wearables.suggestions.approve": "unused at 2026-10-13 — review",
};

/*
 * Scan a directory tree for non-test TypeScript files, skipping node_modules and encore.gen.
 * Modeled on services/platform/audit/src/__tests__/catalog-coverage.test.ts.
 */
function sources(dir: string, skipPatterns: RegExp[] = [], out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "encore.gen" || name.startsWith(".")) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      sources(p, skipPatterns, out);
    } else if (name.endsWith(".ts") && !name.endsWith(".test.ts") && !name.endsWith(".d.ts")) {
      if (!skipPatterns.some((pat) => pat.test(p))) out.push(p);
    }
  }
  return out;
}

/*
 * Extract used permission keys from source code.
 *
 * Matches:
 * - requirePermission(ident, "key", ...)
 * - can(ident, "key", ...)
 * - permission: "key" (iam.permissionHolders calls)
 *
 * Where <key> is [a-z_]+(\.[a-z_]+)+
 */
const PERMISSION_KEY = /[a-z_]+(\.[a-z_]+)+/;

function usedKeys(src: string): string[] {
  const keys = new Set<string>();

  // requirePermission(a, "key", ...)
  for (const m of src.matchAll(/requirePermission\s*\(\s*\w+\s*,\s*"([^"]+)"/g)) {
    if (m[1] && PERMISSION_KEY.test(m[1])) keys.add(m[1]);
  }

  // can(a, "key", ...)
  for (const m of src.matchAll(/can\s*\(\s*\w+\s*,\s*"([^"]+)"/g)) {
    if (m[1] && PERMISSION_KEY.test(m[1])) keys.add(m[1]);
  }

  // permission: "key"
  for (const m of src.matchAll(/permission:\s*"([^"]+)"/g)) {
    if (m[1] && PERMISSION_KEY.test(m[1])) keys.add(m[1]);
  }

  return [...keys].sort();
}

/*
 * Returns permission keys in the source that are not in the known set.
 */
function unknownKeys(src: string, known: Set<string>): string[] {
  return usedKeys(src).filter((k) => !known.has(k));
}

/*
 * Check whether a permission key appears as a string literal in the source.
 */
function isKeyUsedInSource(src: string, key: string): boolean {
  // Look for the key as a string literal
  const keyPattern = new RegExp(`"${key.replace(/\./g, "\\.")}"`);
  return keyPattern.test(src);
}

describe("IAM permission catalog coverage", () => {
  const known = new Set(ACADEMORIX_PERMISSIONS.keys);

  // Test 1: every used key is in the catalog
  it("knows every permission key used in services", () => {
    const missing: Array<{ file: string; key: string }> = [];
    const SERVICES = join(__dirname, "../../../../..");

    for (const file of sources(SERVICES)) {
      const src = readFileSync(file, "utf8");
      for (const key of unknownKeys(src, known)) {
        missing.push({ file: file.replace(SERVICES + "/", ""), key });
      }
    }

    expect(
      missing.map((m) => `${m.file}: ${m.key}`),
      "every used permission key must be in ACADEMORIX_PERMISSIONS",
    ).toEqual([]);
  });

  // Test 1b (row 15.29): the keys the CLIENTS read are guarded too. A `useCan("key")` with a key
  // the catalogue does not hold answers "no" for everybody and hides a screen with no error.
  it("knows every permission key a client reads (useCan)", () => {
    const ROOT = join(__dirname, "../../../../..");
    const clientFiles = (dir: string, out: string[] = []): string[] => {
      let names: string[];
      try {
        names = readdirSync(dir);
      } catch {
        return out; // the folder may not exist in this worktree
      }
      for (const name of names) {
        if (name === "node_modules" || name === "encore.gen" || name.startsWith(".")) continue;
        const p = join(dir, name);
        if (statSync(p).isDirectory()) clientFiles(p, out);
        else if (
          /\.tsx?$/.test(name) &&
          !/\.(test|spec)\.tsx?$/.test(name) &&
          !name.endsWith(".d.ts")
        )
          out.push(p);
      }
      return out;
    };
    const catalogue: ReadonlySet<string> = known;
    const missing: string[] = [];
    let reads = 0;
    for (const dir of ["apps/academorix/console/src", "apps/academorix/mobile", "packages"]) {
      for (const file of clientFiles(join(ROOT, dir))) {
        const src = readFileSync(file, "utf8");
        for (const m of src.matchAll(/\buseCan\(\s*"([a-z_]+(?:\.[a-z_]+)+)"/g)) {
          reads++;
          if (!catalogue.has(m[1]!)) missing.push(`${file.replace(ROOT + "/", "")}: ${m[1]}`);
        }
      }
    }
    // Not vacuous: the console reads permissions this way today.
    expect(reads, 'the scan finds the clients\' useCan("key") reads').toBeGreaterThan(0);
    expect(
      missing,
      "every permission key a client reads must be in ACADEMORIX_PERMISSIONS",
    ).toEqual([]);
  });

  // Test 2: every catalog entry has label and group
  it("every catalog entry has a label and group", () => {
    const withoutLabel: string[] = [];
    const withoutGroup: string[] = [];

    for (const key of ACADEMORIX_PERMISSIONS.keys) {
      const info = ACADEMORIX_PERMISSIONS.info(key);
      if (!info.label || info.label.trim() === "") {
        withoutLabel.push(key);
      }
      if (!info.group || info.group.trim() === "") {
        withoutGroup.push(key);
      }
    }

    // Note: there are no i18n keys for permission labels today. Labels are plain English strings.
    // Do NOT invent any i18n keys; this test enforces that labels exist as English strings.
    expect(
      withoutLabel,
      "every permission must have a non-empty label (English string, no i18n keys)",
    ).toEqual([]);
    expect(withoutGroup, "every permission must have a non-empty group").toEqual([]);
  });

  // Test 3: every catalog key is used or reserved
  it("every catalog key is used in services, packages, or apps, or is reserved", () => {
    const unused: string[] = [];
    const reservedSet = new Set(Object.keys(RESERVED));

    // Scan services/
    const SERVICES = join(__dirname, "../../../../..");
    const servicesFiles = sources(SERVICES);

    // Scan packages/ (excluding academorix/iam/src/permissions.ts and roles.ts)
    const PACKAGES = join(__dirname, "../../../../../../packages");
    const skipIamCatalog = [
      /packages\/academorix\/iam\/src\/core\/permissions\/permissions\.ts$/,
      /packages\/academorix\/iam\/src\/core\/permissions\/roles\.ts$/,
    ];
    const packagesFiles = sources(PACKAGES, skipIamCatalog);

    // Scan apps/academorix/console/src
    const CONSOLE = join(__dirname, "../../../../../../apps/academorix/console/src");
    let consoleFiles: string[] = [];
    try {
      consoleFiles = sources(CONSOLE);
    } catch {
      // apps/academorix/console may not exist in this worktree
    }

    // Scan apps/academorix/mobile
    const MOBILE = join(__dirname, "../../../../../../apps/academorix/mobile");
    let mobileFiles: string[] = [];
    try {
      mobileFiles = sources(MOBILE);
    } catch {
      // apps/academorix/mobile may not exist in this worktree
    }

    // Read all sources into a single string for searching
    const allSources = [...servicesFiles, ...packagesFiles, ...consoleFiles, ...mobileFiles]
      .map((f) => {
        try {
          return readFileSync(f, "utf8");
        } catch {
          return "";
        }
      })
      .join("\n");

    for (const key of ACADEMORIX_PERMISSIONS.keys) {
      // If in RESERVED, skip
      if (reservedSet.has(key)) continue;

      // Otherwise, check if used anywhere
      if (!isKeyUsedInSource(allSources, key)) {
        unused.push(key);
      }
    }

    // Report all unused keys
    if (unused.length > 0) {
      console.log("Unused permission keys (add to RESERVED with reason):");
      unused.forEach((k) => console.log(`  "${k}": "unused at 2026-10-13 — review",`));
    }

    expect(unused, "every catalog key must be used or listed in RESERVED").toEqual([]);
  });

  // Test 4: the guard works
  it("unknownKeys detects unknown keys and ignores known ones", () => {
    const testKnown = new Set(["test.known.permission"] as string[]);

    // Unknown key should be detected
    const unknown = unknownKeys('requirePermission(a, "nope.nothing", null)', testKnown);
    expect(unknown).toEqual(["nope.nothing"]);

    // Known key should return empty
    const none = unknownKeys('requirePermission(a, "test.known.permission", null)', testKnown);
    expect(none).toEqual([]);

    // Other patterns
    const canUnknown = unknownKeys('can(a, "another.unknown", null)', testKnown);
    expect(canUnknown).toEqual(["another.unknown"]);

    const permUnknown = unknownKeys('permission: "yet.another.unknown"', testKnown);
    expect(permUnknown).toEqual(["yet.another.unknown"]);
  });
});
