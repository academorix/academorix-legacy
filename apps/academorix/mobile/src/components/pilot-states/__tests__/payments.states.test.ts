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

/** Family invoice and payment screens: audit flow B. Display states only, never money logic. */
const PAYMENTS = "src/app/family/(payments)/payments.tsx";
const INVOICE = "src/app/invoices/[id].tsx";
const PAY_SPLIT = "src/app/pay-split.tsx";
const METHODS = "src/app/payment-methods/index.tsx";
const METHOD_NEW = "src/app/payment-methods/new.tsx";
const METHOD_ROW = "src/components/family/payment-method-row.tsx";
const PAY_LINK = "src/components/commerce/pay-link-button.tsx";
const WALLET_PAY = "src/components/commerce/wallet-pay-button.tsx";
const PDF = "src/components/commerce/invoice-pdf-button.tsx";

const FILES = [
  PAYMENTS,
  INVOICE,
  PAY_SPLIT,
  METHODS,
  METHOD_NEW,
  METHOD_ROW,
  PAY_LINK,
  WALLET_PAY,
  PDF,
];
const LOADS = [PAYMENTS, INVOICE, METHODS, PAY_SPLIT];
// Screens whose Pay / add-card write needs a connection (payments never queue).
const GUARDED_SCREENS = [INVOICE, PAY_SPLIT, METHODS, METHOD_NEW];
// Buttons that start a payment, a wallet credit or a PDF fetch: disabled while offline.
const GUARDED_BUTTONS = [PAY_LINK, WALLET_PAY, PDF];

/**
 * Files where a rule does not hold today: file -> rule -> one-line reason. The assertion for that
 * rule is skipped for that file and the gap is reported. Empty means every rule holds.
 */
const KNOWN_GAPS: Record<string, Record<string, string>> = {};
const gap = (file: string, rule: string) => KNOWN_GAPS[file]?.[rule] !== undefined;

describe("payments: loading and error", () => {
  for (const f of LOADS)
    it(`${f} loads through the shared states, each with a title`, () => {
      if (gap(f, "loads")) return;
      const src = readSource(f);
      expect(usesSharedLoadStates(src)).toBe(true);
      expect(untitledLoads(src)).toEqual([]);
    });

  it(`${PAYMENTS} history shows a skeleton while pending and a failure by error kind`, () => {
    const src = readSource(PAYMENTS);
    expect(src).toMatch(/payments\.history\.loading/);
    expect(src).toMatch(/payments\.history\.error/);
    expect(src).toMatch(/\bERROR_COPY\[/);
    expect(src).toMatch(/\berrorKind\(/);
  });
});

describe("payments: empty states say what to do", () => {
  for (const f of FILES)
    it(`${f} has no Empty without a description`, () => {
      if (gap(f, "empty")) return;
      expect(emptiesWithoutDescription(readSource(f))).toEqual([]);
    });

  it(`${PAYMENTS} has the history empty state`, () => {
    expect(readSource(PAYMENTS)).toMatch(/payments\.history\.empty/);
  });

  it(`${PAY_SPLIT} has a not-found Empty with a way back`, () => {
    const src = readSource(PAY_SPLIT);
    expect(src).toMatch(/<Empty\b/);
    expect(src).toMatch(/state\.notFound/);
    expect(src).toMatch(/state\.back/);
  });
});

describe("payments: offline (payments never queue)", () => {
  for (const f of GUARDED_SCREENS)
    it(`${f} guards its payment write with the shared offline line`, () => {
      if (gap(f, "offline")) return;
      expect(hasOfflineGuard(readSource(f))).toBe(true);
    });

  for (const f of GUARDED_BUTTONS)
    it(`${f} reads the connection and disables itself offline`, () => {
      if (gap(f, "offline")) return;
      const src = readSource(f);
      expect(src).toMatch(/\buseIsOnline\b/);
      expect(src).toMatch(/!online\b/);
    });

  for (const f of [PAYMENTS, INVOICE])
    it(`${f} shows the stale-amounts line and not the offline banner`, () => {
      if (gap(f, "offline")) return;
      const src = readSource(f);
      expect(src).toMatch(/mobile\.offline\.(staleAmounts|payNeedsConnection)/);
      expect(src).toMatch(/mobile\.offline\.staleAmounts/);
      expect(src).not.toMatch(/OfflineBanner/);
    });

  it(`${INVOICE} shows invoice.offline only to a payer with a payable invoice`, () => {
    const src = readSource(INVOICE);
    expect(src).toMatch(/!online && payable && isPayer/);
    expect(src).toMatch(/invoice\.offline/);
    expect(src).toMatch(/mobile\.offline\.payNeedsConnection/);
  });
});

describe("payments: 44 pt targets", () => {
  for (const f of FILES)
    it(`${f} has no small Button under 44 pt`, () => {
      if (gap(f, "targets")) return;
      expect(smallButtonsUnder44(readSource(f))).toEqual([]);
    });
});

describe("payments: Arabic RTL and light/dark", () => {
  for (const f of FILES) {
    it(`${f} uses logical layout classes only`, () => {
      if (gap(f, "rtl")) return;
      expect(physicalClasses(readSource(f))).toEqual([]);
    });
    it(`${f} uses colour tokens only`, () => {
      if (gap(f, "colours")) return;
      expect(rawColours(readSource(f))).toEqual([]);
    });
  }
});

describe("payments: money safety nets (integer minor units, shared formatters)", () => {
  for (const f of FILES)
    it(`${f} never parses or rounds an amount by hand`, () => {
      if (gap(f, "money")) return;
      const src = readSource(f);
      expect(src).not.toMatch(/\bparseFloat\(/);
      expect(src).not.toMatch(/(?<![\w.])Number\(/);
      expect(src).not.toMatch(/\.toFixed\(/);
    });

  it(`${METHOD_ROW} marks the expired card tile`, () => {
    const src = readSource(METHOD_ROW);
    expect(src).toMatch(/<MethodTile\b[^>]*\bexpired=\{expired\}/);
    expect(src).toMatch(/expired \? "border-danger bg-danger-soft"/);
  });

  it(`${METHODS} marks the expired card tile`, () => {
    expect(readSource(METHODS)).toMatch(/<MethodTile\b[^>]*\bexpired=\{expired\}/);
  });
});

describe("payments: report", () => {
  it("lists the known gaps and the controls without a testID", () => {
    const missing = FILES.flatMap((f) =>
      controlsWithoutTestId(readSource(f)).map((c) => `${f}:${c.line} <${c.tag}>`),
    );
    const gaps = Object.entries(KNOWN_GAPS).flatMap(([f, rules]) =>
      Object.entries(rules).map(([r, why]) => `${f} [${r}]: ${why}`),
    );
    console.info(`KNOWN_GAPS (${gaps.length})\n${gaps.join("\n")}`);
    console.info(`missing testIDs (file:line) (${missing.length})\n${missing.join("\n")}`);
    expect(Array.isArray(missing)).toBe(true);
  });
});
