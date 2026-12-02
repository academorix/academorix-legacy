import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { buildRegistry } from "@academorix/settings";
import { describe, expect, it } from "vitest";

import {
  DEFINITION_FILES,
  PRODUCT_DEFINITIONS,
  SETTINGS_PRODUCTS,
  type SettingsProduct,
} from "../functions/definitions.function";

/*
 * PL-8j / ACA-1024 (lead ruling 19 Nov 2026): how products register their own settings. A
 * product's keys come from a Definitions File in its own unit, listed once in `definitions.ts`
 * under the product the placement table gives that unit.
 *
 * ACA-3034 (CTO ruling 1, 2 Dec 2026): the rule is on KEYS, not prefixes. Every key has exactly
 * one owning service (the unit whose Definitions File declares it). A key prefix may be declared
 * by more than one service only when it is listed in `SHARED_PREFIXES` with the services and a
 * reason; an unlisted shared prefix fails. When the move window moves a unit to another product,
 * this test names the entry to move.
 */

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../../../../../..");

interface Placement {
  products: string[];
  units: Record<string, { product?: string }>;
}

const placement = JSON.parse(
  readFileSync(
    resolve(root, "packages/academorix/cli/src/config/structure/product-units.json"),
    "utf8",
  ),
) as Placement;

/**
 * Units with a Definitions File that the placement table does not place under their own unit key
 * yet. Exact: placing one there means removing it here, and a new unplaced unit fails until it
 * is placed.
 */
const UNPLACED_UNITS: Readonly<Record<string, SettingsProduct>> = {
  // The table nests this entry inside `services/academorix/marketing` instead of listing it under
  // `units` (a merge artifact, reported as a finding on ACA-3034); drop it here once it is fixed.
  "services/comms/showcase": "showcase",
};

/** One explicitly allowed shared key prefix: the services that declare keys under it, and why. */
interface SharedPrefix {
  /** The units (service folders) that declare at least one key under the prefix, sorted. */
  readonly units: readonly string[];
  /** Why two services declare keys under one prefix, in one sentence. */
  readonly reason: string;
}

/**
 * Key prefixes declared by more than one service (CTO ruling 1, ACA-3034). Exact, so the list can
 * only change on purpose: a service never declares a key under another service's prefix without
 * an entry here that names both services and says why. Each KEY still has one owner (see the
 * first test); this list is only about the first segment of a key.
 */
const SHARED_PREFIXES: Readonly<Record<string, SharedPrefix>> = {
  ai: {
    units: ["services/academorix/assistant", "services/platform/ai"],
    reason:
      "the platform AI service owns the academy switch and caps (ai.enabled, ai.provider, ai.monthlyCap); the assistant owns the member preferences and AI permissions (ai.preferences.*).",
  },
  billing: {
    units: ["services/pay/commerce", "services/platform/tenancy"],
    reason:
      "tenancy owns the plan and dunning keys (billing.dunning.*, billing.addOns.*, billing.credits.*); commerce owns the family billing proration switch (billing.prorateFirstPeriod).",
  },
  booking: {
    units: ["services/academorix/scheduling", "services/pay/commerce"],
    reason:
      "commerce owns the money side of a booking (booking.funding, cancel window, hold minutes); scheduling owns the waitlist offer window (booking.waitlist.offerMinutes).",
  },
  calendar: {
    units: ["services/academorix/calendar-sync", "services/academorix/scheduling"],
    reason:
      "scheduling owns the academy calendar (time zone, season, breaks); calendar-sync owns the external overlay switch (calendar.overlay.enabled).",
  },
  documents: {
    units: ["services/academorix/people", "services/pay/commerce"],
    reason:
      "commerce owns the printed-document text (documents.pdf.footerText, documents.policies.refund); people own which athlete document types are hidden (documents.hiddenTypes).",
  },
  minor: {
    units: ["services/academorix/messaging", "services/academorix/people"],
    reason:
      "child-safety rules for under-18s: people own the own-login age (minor.ownLogin.minAge); messaging owns the guardian copy and peer rules (minor.messaging.*).",
  },
  platform: {
    units: ["services/platform/config", "services/platform/tenancy"],
    reason:
      "operator-level platform keys: config owns status and release policy (platform.status*, platform.release.policy); tenancy owns trademarks and residency (platform.trademarks, platform.residency.enforce).",
  },
  privacy: {
    units: ["services/academorix/marketing", "services/academorix/people", "services/id/identity"],
    reason:
      "one privacy page, three owners: identity owns the member's own account privacy (privacy.analytics, privacy.dataExport.*); people own profile and leaderboard visibility; marketing owns the staff photo on the website (privacy.website.staffPhoto).",
  },
  ui: {
    units: ["services/id/identity", "services/platform/config"],
    reason:
      "identity owns what a member dismissed (ui.dismissals, ui.*.dismissed); config owns the academy-wide feedback timing (ui.feedback.toastMs.*).",
  },
};

/** Which unit declares each key, and every unit that declares a key under each prefix. */
interface Ownership {
  /** Key to the units that declare it (one unit each, or the rule is broken). */
  readonly byKey: ReadonlyMap<string, readonly string[]>;
  /** First key segment to the sorted units that declare a key under it. */
  readonly byPrefix: ReadonlyMap<string, readonly string[]>;
}

function ownershipOf(
  entries: readonly { unit: string; file: Readonly<Record<string, { key: string }>> }[],
): Ownership {
  const byKey = new Map<string, string[]>();
  const prefixUnits = new Map<string, Set<string>>();
  for (const { unit, file } of entries)
    for (const def of Object.values(file)) {
      byKey.set(def.key, [...(byKey.get(def.key) ?? []), unit]);
      const prefix = def.key.split(".")[0]!;
      const set = prefixUnits.get(prefix) ?? new Set<string>();
      set.add(unit);
      prefixUnits.set(prefix, set);
    }
  return {
    byKey,
    byPrefix: new Map([...prefixUnits].map(([prefix, units]) => [prefix, [...units].sort()])),
  };
}

/** Keys declared by more than one unit: each as `key: unitA, unitB`. Empty when the rule holds. */
function keysWithManyOwners(own: Ownership): string[] {
  return [...own.byKey]
    .filter(([, units]) => units.length !== 1)
    .map(([key, units]) => `${key}: ${units.join(", ")}`);
}

/**
 * Problems with the prefix sharing against a list: an unlisted shared prefix, a listed prefix
 * whose services differ from the entry, and a listed prefix that is not shared (any more).
 */
function prefixProblems(own: Ownership, listed: Readonly<Record<string, SharedPrefix>>): string[] {
  const problems: string[] = [];
  for (const [prefix, units] of own.byPrefix) {
    if (units.length < 2) continue;
    const entry = listed[prefix];
    if (!entry)
      problems.push(
        `"${prefix}." is declared by ${units.join(", ")}: list it in SHARED_PREFIXES with a reason`,
      );
    else if (entry.units.join(",") !== units.join(","))
      problems.push(
        `"${prefix}." is listed for ${entry.units.join(", ")} but declared by ${units.join(", ")}`,
      );
  }
  for (const prefix of Object.keys(listed))
    if ((own.byPrefix.get(prefix)?.length ?? 0) < 2)
      problems.push(`"${prefix}." is listed but no longer shared: drop it from SHARED_PREFIXES`);
  return problems;
}

describe("products register their own settings (PL-8j)", () => {
  it("uses the placement table's product list", () => {
    expect([...SETTINGS_PRODUCTS]).toEqual(placement.products);
  });

  it("lists each unit once and keeps the registration order", () => {
    const units = PRODUCT_DEFINITIONS.map((e) => e.unit);
    expect(new Set(units).size).toBe(units.length);
    expect(DEFINITION_FILES).toEqual(PRODUCT_DEFINITIONS.map((e) => e.file));
  });

  it("files each Definitions File under the product its unit is placed in", () => {
    const wrong: string[] = [];
    for (const { unit, product } of PRODUCT_DEFINITIONS) {
      const placed = placement.units[unit]?.product ?? UNPLACED_UNITS[unit];
      if (placed !== product) wrong.push(`${unit}: listed under ${product}, placed in ${placed}`);
    }
    expect(wrong).toEqual([]);
  });

  it("keeps the unplaced list exact", () => {
    for (const unit of Object.keys(UNPLACED_UNITS)) {
      expect(placement.units[unit], `${unit} is placed now: drop it from UNPLACED_UNITS`).toBe(
        undefined,
      );
      expect(PRODUCT_DEFINITIONS.some((e) => e.unit === unit)).toBe(true);
    }
  });

  it("imports each file from its own unit", () => {
    const src = readFileSync(resolve(here, "../functions/definitions.function.ts"), "utf8");
    const imports = new Map<string, string>();
    for (const m of src.matchAll(/^import (\w+) from "(\.[^"]+)";$/gm))
      imports.set(m[1]!, resolve(here, m[2]!));
    const entries = [...src.matchAll(/unit: "([^"]+)", file: (\w+) \}/g)];
    expect(entries.length).toBe(PRODUCT_DEFINITIONS.length);
    for (const [, unit, binding] of entries) {
      const from = imports.get(binding!);
      expect(from, `${binding} is not imported`).toBeDefined();
      expect(from!.startsWith(`${resolve(root, unit!)}/`), `${binding} comes from ${unit}`).toBe(
        true,
      );
    }
  });
});

describe("every settings key has one owning service (ACA-3034)", () => {
  const own = ownershipOf(PRODUCT_DEFINITIONS);

  it("gives each settings key exactly one owning service", () => {
    buildRegistry(DEFINITION_FILES); // a duplicate key inside the Registry still fails here first
    expect(own.byKey.size).toBeGreaterThan(0);
    expect(keysWithManyOwners(own)).toEqual([]);
  });

  it("shares a key prefix between services only when it is listed", () => {
    expect(prefixProblems(own, SHARED_PREFIXES)).toEqual([]);
  });

  it("lists each shared prefix with real services and a reason", () => {
    const units = new Set(PRODUCT_DEFINITIONS.map((e) => e.unit));
    for (const [prefix, entry] of Object.entries(SHARED_PREFIXES)) {
      expect(entry.units.length, `${prefix}: names the services that share it`).toBeGreaterThan(1);
      expect([...entry.units], `${prefix}: services sorted`).toEqual([...entry.units].sort());
      for (const unit of entry.units)
        expect(units.has(unit), `${prefix}: ${unit} is not a registered unit`).toBe(true);
      expect(entry.reason.trim().length, `${prefix}: gives a reason`).toBeGreaterThanOrEqual(40);
    }
  });

  it("fails an unlisted shared prefix, a stale entry and a key owned twice", () => {
    const a = { unit: "services/a/a", file: { x: { key: "shared.one" }, y: { key: "solo.one" } } };
    const b = { unit: "services/b/b", file: { x: { key: "shared.two" } } };
    const c = { unit: "services/c/c", file: { x: { key: "shared.one" } } };

    // unlisted: two services under one prefix with no entry
    expect(prefixProblems(ownershipOf([a, b]), {})).toEqual([
      '"shared." is declared by services/a/a, services/b/b: list it in SHARED_PREFIXES with a reason',
    ]);
    // listed for the wrong services
    expect(
      prefixProblems(ownershipOf([a, b]), { shared: { units: ["services/a/a"], reason: "x" } }),
    ).toEqual(['"shared." is listed for services/a/a but declared by services/a/a, services/b/b']);
    // listed but no longer shared
    expect(
      prefixProblems(ownershipOf([a]), {
        shared: { units: ["services/a/a", "services/b/b"], reason: "x" },
      }),
    ).toEqual(['"shared." is listed but no longer shared: drop it from SHARED_PREFIXES']);
    // listed correctly: clean
    expect(
      prefixProblems(ownershipOf([a, b]), {
        shared: { units: ["services/a/a", "services/b/b"], reason: "x" },
      }),
    ).toEqual([]);
    // a key declared by two services is never allowed, listed prefix or not
    expect(keysWithManyOwners(ownershipOf([a, c]))).toEqual([
      "shared.one: services/a/a, services/c/c",
    ]);
    expect(keysWithManyOwners(ownershipOf([a, b]))).toEqual([]);
  });
});
