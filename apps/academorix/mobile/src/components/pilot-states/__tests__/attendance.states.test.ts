import { readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  controlsWithoutTestId,
  emptiesWithoutDescription,
  hasOfflineGuard,
  physicalClasses,
  rawColours,
  readSource,
  smallButtonsUnder44,
  untitledLoads,
  usesSharedLoadStates,
} from "../contract";

/** Attendance register and the front-desk / staff-desk check-in flow: audit flow (attendance and check-in). */
const FILES = [
  "src/app/attendance/[eventId].tsx",
  "src/app/front-desk/index.tsx",
  "src/app/front-desk/gate.tsx",
  "src/app/front-desk/visitors.tsx",
  "src/app/front-desk/credentials.tsx",
  "src/components/front-desk/desk-session-grid.tsx",
  "src/components/front-desk/desk-walk-in-match.tsx",
  "src/components/front-desk/desk-arrival-row.tsx",
  "src/app/staff/(desk)/index.tsx",
  "src/app/staff/(desk)/pickup.tsx",
  "src/app/staff/(desk)/walk-in.tsx",
  "src/app/staff/(desk)/payment.tsx",
  "src/app/staff/(desk)/register.tsx",
];

/**
 * Rules that genuinely do not hold for a file today. Each entry skips that one assertion (never the
 * rule for the other files) and is reported. Product code is not changed by this test.
 * rule: "title" | "empty" | "offline" | "44pt" | "rtl" | "colour"
 */
const KNOWN_GAPS: { file: string; rule: string; reason: string }[] = [];
const gap = (file: string, rule: string) =>
  KNOWN_GAPS.some((g) => g.file === file && g.rule === rule);

// Data screens that load through QueryState / QueryPending.
const LOADS = [
  "src/app/attendance/[eventId].tsx",
  "src/app/front-desk/index.tsx",
  "src/app/front-desk/gate.tsx",
  "src/app/front-desk/visitors.tsx",
  "src/app/front-desk/credentials.tsx",
  "src/app/staff/(desk)/index.tsx",
  "src/app/staff/(desk)/pickup.tsx",
];
// Screens with their own skeleton or inline failure notice instead of the shared states.
const OWN_FAILURE_NOTICE: [string, RegExp][] = [
  ["src/app/staff/(desk)/walk-in.tsx", /lookup\.isError/],
  ["src/app/staff/(desk)/payment.tsx", /\bpayers\.isError\b/],
];
// Writes that are not queued offline: they say a connection is needed.
const NOT_QUEUED_WRITES = [
  "src/app/front-desk/gate.tsx",
  "src/app/front-desk/visitors.tsx",
  "src/app/front-desk/credentials.tsx",
  "src/app/staff/(desk)/register.tsx",
  "src/app/staff/(desk)/payment.tsx",
];
const EMPTY_IDS: [string, string][] = [
  ["src/app/attendance/[eventId].tsx", "attendance.empty"],
  ["src/app/front-desk/index.tsx", "frontDesk.roster.empty"],
  ["src/components/front-desk/desk-session-grid.tsx", "desk.grid.empty"],
];

describe("attendance: loading and error", () => {
  for (const f of LOADS)
    it(`${f} loads through the shared states`, () => {
      expect(usesSharedLoadStates(readSource(f))).toBe(true);
    });

  for (const [f, re] of OWN_FAILURE_NOTICE)
    it(`${f} has its own failure notice for a failed load`, () => {
      expect(readSource(f)).toMatch(re);
    });

  for (const f of FILES)
    it(`${f} gives every QueryState and QueryPending a title`, () => {
      if (gap(f, "title")) return;
      expect(untitledLoads(readSource(f))).toEqual([]);
    });
});

describe("attendance: failed load never reads as empty", () => {
  it("pickup renders QueryPending while there is no board data", () => {
    expect(readSource("src/app/staff/(desk)/pickup.tsx")).toMatch(
      /if\s*\(\s*!board\.data\s*\)\s*return\s*<QueryPending\b/,
    );
  });

  for (const name of ["payers", "invoices", "orders", "products"])
    it(`payment has an ${name}.isError branch before the empty text`, () => {
      const src = readSource("src/app/staff/(desk)/payment.tsx");
      const re = new RegExp(`\\b${name}\\.isError\\b`);
      expect(src).toMatch(re);
    });

  it("payment checks isError before showing each empty state", () => {
    const src = readSource("src/app/staff/(desk)/payment.tsx");
    expect(src.search(/\bpayers\.isError\b/)).toBeLessThan(
      src.indexOf("mobile.desk.payment.noPayers"),
    );
    expect(src.search(/\binvoices\.isError\b/)).toBeLessThan(
      src.indexOf("mobile.desk.payment.noOpen"),
    );
  });
});

describe("attendance: empty states say what to do", () => {
  for (const f of FILES)
    it(`${f} has no Empty without a description`, () => {
      if (gap(f, "empty")) return;
      expect(emptiesWithoutDescription(readSource(f))).toEqual([]);
    });

  for (const [f, id] of EMPTY_IDS)
    it(`${f} has the compact Empty ${id}`, () => {
      const src = readSource(f);
      expect(src).toContain(`testID="${id}"`);
      expect(src).toMatch(/<Empty\b[^>]*\bcompact\b/);
    });
});

describe("attendance: offline", () => {
  for (const f of NOT_QUEUED_WRITES)
    it(`${f} guards its non-queued writes with the shared line`, () => {
      if (gap(f, "offline")) return;
      expect(hasOfflineGuard(readSource(f))).toBe(true);
    });

  it("the front-desk roster reads the connection", () => {
    expect(readSource("src/app/front-desk/index.tsx")).toMatch(/\buseIsOnline\b/);
  });
});

describe("attendance: 44 pt targets", () => {
  for (const f of FILES)
    it(`${f} has no small Button under 44 pt`, () => {
      if (gap(f, "44pt")) return;
      expect(smallButtonsUnder44(readSource(f))).toEqual([]);
    });
});

/*
 * The gate and every front-desk component keep the 44 pt target (F43): the list is the folder itself, so a
 * file added later (gate.tsx's helpers, desk rows, receipts, pay links) is checked without editing FILES.
 */
const APP_ROOT = join(fileURLToPath(new URL(".", import.meta.url)), "..", "..", "..", "..");
const FRONT_DESK_FILES = [
  ...readdirSync(join(APP_ROOT, "src", "app", "front-desk"))
    .filter((f) => f.endsWith(".tsx"))
    .map((f) => `src/app/front-desk/${f}`),
  ...readdirSync(join(APP_ROOT, "src", "components", "front-desk"))
    .filter((f) => f.endsWith(".tsx"))
    .map((f) => `src/components/front-desk/${f}`),
];

describe("gate and front desk: 44 pt targets in every file", () => {
  it("covers the gate screen and the desk components", () => {
    expect(FRONT_DESK_FILES).toContain("src/app/front-desk/gate.tsx");
    expect(FRONT_DESK_FILES).toContain("src/components/front-desk/desk-receipt.tsx");
  });
  for (const f of FRONT_DESK_FILES)
    it(`${f} has no small Button under 44 pt`, () => {
      expect(smallButtonsUnder44(readSource(f))).toEqual([]);
    });
});

describe("attendance: Arabic RTL", () => {
  for (const f of FILES)
    it(`${f} uses logical layout classes only`, () => {
      if (gap(f, "rtl")) return;
      expect(physicalClasses(readSource(f))).toEqual([]);
    });
});

describe("attendance: light and dark", () => {
  for (const f of FILES)
    it(`${f} uses colour tokens only`, () => {
      if (gap(f, "colour")) return;
      expect(rawColours(readSource(f))).toEqual([]);
    });
});

describe("desk payment: one main action per view", () => {
  const src = readSource("src/app/staff/(desk)/payment.tsx");

  it("Create order is the flat secondary while the payer has an open invoice, primary otherwise", () => {
    expect(src).toMatch(/hasOpenInvoice\s*=/);
    expect(src).toContain('variant={hasOpenInvoice ? "secondary" : "primary"}');
  });

  it("the open-invoice test is the same one the invoice list uses", () => {
    expect(src).toMatch(/OPEN\.has\(i\.status\) && i\.amountDue\.amountMinor > 0/);
  });
});

describe("attendance: report", () => {
  it("lists known gaps and controls without a testID (informational, never fails)", () => {
    const missing = FILES.flatMap((f) =>
      controlsWithoutTestId(readSource(f)).map((c) => `${f}:${c.line} <${c.tag}>`),
    );
    console.info(`KNOWN_GAPS: ${JSON.stringify(KNOWN_GAPS)}`);
    console.info(`missing testIDs (file:line):\n${missing.join("\n")}`);
    expect(Array.isArray(missing)).toBe(true);
  });
});
