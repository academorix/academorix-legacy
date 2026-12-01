/**
 * Purpose: `portContractCases`, the shared port test: the checks every driver of the seven ports must pass, whatever the
 *          platform. A present device answers `ok` with plain data that crosses a process boundary unchanged; a missing
 *          or switched-off device resolves the typed refusal of its port's capability and never throws; a printed
 *          result names its job back; a paired card terminal answers exactly its id, provider and state, and a card
 *          collect exactly its payment id, amount and outcome (no card data); a scanner stops delivering once its listener stops; a desk whose cash drawer is off never opens it,
 *          not even through the receipt printer it hands out.
 * Boundary: framework-free: it builds the cases, the caller runs them (`for (const c of cases) it(c.name, c.run)`). It
 *           touches no device beyond the harness's drivers.
 * Runtime: isomorphic
 * Governing contract: ACA-2792 (one shared test runs every port against the memory drivers; card data never in our
 *                     code).
 */
import { LabelFormat } from "../contracts/enums/label-format.enum";
import { PeripheralCapability } from "../contracts/enums/peripheral-capability.enum";
import { TerminalState } from "../contracts/enums/terminal-state.enum";
import type { CapabilityResult } from "../contracts/types/capability-result.type";
import type { PortContractCase } from "./port-contract-case.type";
import type { PortContractHarness } from "./port-contract-harness.type";

/** A one-row raster: an Arabic receipt or label, drawn. */
const RASTER = { width: 8, height: 1, data: Uint8Array.of(0xff) };

/** The JSON of `value` with object keys sorted, so two drivers' answers compare by content. */
function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, inner: unknown) => {
    if (inner === null || typeof inner !== "object" || Array.isArray(inner)) return inner;
    if (inner instanceof Uint8Array) return [...inner];
    return Object.fromEntries(
      Object.entries(inner).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
    );
  });
}

/** Throws `message` unless `condition`. */
function check(condition: boolean, message: string): void {
  if (!condition) throw new Error(message);
}

/** Checks `result` is a success with no data. */
function expectDone(result: CapabilityResult, what: string): void {
  check(result.ok, `${what} should succeed, got ${canonical(result)}`);
  if (result.ok) check(result.data === undefined, `${what} should answer no data`);
  expectPlain(result, what);
}

/** Checks `result` survives a structured clone (the desktop bridge, a native module boundary) unchanged. */
function expectPlain(result: unknown, what: string): void {
  check(
    canonical(structuredClone(result)) === canonical(result),
    `${what} should answer plain data`,
  );
}

/** Checks `result` is the refusal of `capability`, and nothing more. */
function expectRefusal(
  result: CapabilityResult<unknown>,
  capability: PeripheralCapability,
  what: string,
): void {
  check(!result.ok, `${what} should refuse, got ${canonical(result)}`);
  if (result.ok) return;
  check(
    result.error.code === "unavailable" || result.error.code === "permission_denied",
    `${what} should refuse with unavailable or permission_denied, got ${result.error.code}`,
  );
  check(
    result.error.capability === capability,
    `${what} should refuse with capability ${capability}, got ${result.error.capability}`,
  );
  check(
    canonical(Object.keys(result).sort()) === canonical(["error", "ok"]) &&
      canonical(Object.keys(result.error).sort()) === canonical(["capability", "code"]),
    `${what} should refuse with { ok, error: { code, capability } } only`,
  );
}

/** Awaits `call`, failing (instead of passing) when it throws. */
async function settles<T>(call: () => Promise<T>, what: string): Promise<T> {
  try {
    return await call();
  } catch (error) {
    throw new Error(`${what} should resolve a refusal, not throw: ${String(error)}`, {
      cause: error,
    });
  }
}

/**
 * The contract cases of every port the harness builds.
 *
 * @example
 * for (const contract of portContractCases(memoryHarness)) it(contract.name, contract.run);
 */
export function portContractCases(harness: PortContractHarness): readonly PortContractCase[] {
  const cases: PortContractCase[] = [];
  const add = (name: string, run: () => Promise<void>): void => {
    cases.push({ name, run });
  };

  const receipt = harness.receiptPrinter;
  if (receipt !== undefined) {
    add("ReceiptPrinter: a present printer answers its probe", async () => {
      expectDone(await receipt.make().probe(), "probe");
    });
    add("ReceiptPrinter: prints a text receipt and names the order back", async () => {
      const printed = await receipt
        .make()
        .print({ orderId: "ord_contract", lines: ["Total 12.00"] });
      check(printed.ok, `print should succeed, got ${canonical(printed)}`);
      if (!printed.ok) return;
      check(printed.data.orderId === "ord_contract", "print should name the order back");
      check(printed.data.printer !== "", "print should name the printer");
      check(
        canonical(Object.keys(printed.data).sort()) === canonical(["orderId", "printer"]),
        "print should answer the printer and the order only",
      );
      expectPlain(printed, "print");
    });
    add("ReceiptPrinter: prints a raster receipt (Arabic)", async () => {
      const printed = await receipt
        .make()
        .print({ orderId: "ord_raster", lines: ["المجموع ١٢٫٠٠"], raster: RASTER });
      check(printed.ok && printed.data.orderId === "ord_raster", "a raster receipt should print");
    });
    add("ReceiptPrinter: kicks the drawer on pin 2 and pin 5", async () => {
      const printer = receipt.make();
      expectDone(await printer.kickDrawer(2), "kickDrawer(2)");
      expectDone(await printer.kickDrawer(5), "kickDrawer(5)");
    });
    add("ReceiptPrinter: an absent printer refuses every call with print", async () => {
      const printer = receipt.makeAbsent();
      const job = { orderId: "ord_absent", lines: ["Total 1.00"] };
      expectRefusal(
        await settles(() => printer.probe(), "probe"),
        PeripheralCapability.Print,
        "probe",
      );
      expectRefusal(
        await settles(() => printer.print(job), "print"),
        PeripheralCapability.Print,
        "print",
      );
      expectRefusal(
        await settles(() => printer.kickDrawer(2), "kickDrawer"),
        PeripheralCapability.Print,
        "kickDrawer",
      );
    });
  }

  const labels = harness.labelPrinter;
  if (labels !== undefined) {
    add("LabelPrinter: a present printer answers its probe", async () => {
      expectDone(await labels.make().probe(), "probe");
    });
    add("LabelPrinter: prints a ZPL and a raster label and names each job back", async () => {
      const printer = labels.make();
      const zpl = await printer.print({
        jobId: "job_zpl",
        copies: 2,
        format: LabelFormat.Zpl,
        zpl: "^XA^FO20,20^FDKit 12^FS^XZ",
      });
      check(zpl.ok && zpl.data.jobId === "job_zpl", "a ZPL label should print");
      const raster = await printer.print({
        jobId: "job_raster",
        copies: 1,
        format: LabelFormat.Raster,
        raster: RASTER,
      });
      check(raster.ok && raster.data.jobId === "job_raster", "a raster label should print");
      check(
        raster.ok && canonical(Object.keys(raster.data).sort()) === canonical(["jobId", "printer"]),
        "print should answer the printer and the job only",
      );
      expectPlain(raster, "print");
    });
    add("LabelPrinter: an absent printer refuses every call with print", async () => {
      const printer = labels.makeAbsent();
      expectRefusal(
        await settles(() => printer.probe(), "probe"),
        PeripheralCapability.Print,
        "probe",
      );
      expectRefusal(
        await settles(
          () =>
            printer.print({
              jobId: "job_absent",
              copies: 1,
              format: LabelFormat.Zpl,
              zpl: "^XA^XZ",
            }),
          "print",
        ),
        PeripheralCapability.Print,
        "print",
      );
    });
  }

  const drawers = harness.cashDrawer;
  if (drawers !== undefined) {
    add("CashDrawer: a present drawer answers its probe and opens", async () => {
      const drawer = drawers.make();
      expectDone(await drawer.probe(), "probe");
      expectDone(await drawer.open(), "open");
    });
    add("CashDrawer: an absent drawer refuses with print and stays shut", async () => {
      const drawer = drawers.makeAbsent();
      expectRefusal(
        await settles(() => drawer.probe(), "probe"),
        PeripheralCapability.Print,
        "probe",
      );
      expectRefusal(await settles(() => drawer.open(), "open"), PeripheralCapability.Print, "open");
    });
  }

  const scanners = harness.barcodeScanner;
  if (scanners !== undefined) {
    add("BarcodeScanner: a present scanner answers its probe", async () => {
      expectDone(await scanners.make().scanner.probe(), "probe");
    });
    add("BarcodeScanner: delivers each scan to every listener until it stops", async () => {
      const { scanner, emit } = scanners.make();
      const first: string[] = [];
      const second: string[] = [];
      const stopFirst = scanner.onScan((code) => first.push(code));
      const stopSecond = scanner.onScan((code) => second.push(code));
      emit("PK-7F3Q-91");
      stopFirst();
      emit("4006381333931");
      stopSecond();
      emit("after-stop");
      check(
        canonical(first) === canonical(["PK-7F3Q-91"]),
        `the first listener heard ${canonical(first)}`,
      );
      check(
        canonical(second) === canonical(["PK-7F3Q-91", "4006381333931"]),
        `the second listener heard ${canonical(second)}`,
      );
    });
    add("BarcodeScanner: an absent scanner refuses its probe with scanner", async () => {
      const { scanner } = scanners.makeAbsent();
      expectRefusal(
        await settles(() => scanner.probe(), "probe"),
        PeripheralCapability.Scanner,
        "probe",
      );
      const stop = scanner.onScan(() => undefined);
      stop();
      stop();
    });
  }

  const terminals = harness.cardTerminal;
  if (terminals !== undefined) {
    add("CardTerminal: refuses status before pairing, pairs, reports and unpairs", async () => {
      const terminal = terminals.make();
      expectRefusal(
        await terminal.status(),
        PeripheralCapability.CardTerminal,
        "status before pair",
      );
      const paired = await terminal.pair({
        terminalId: "T-0042",
        provider: "memory",
        address: null,
      });
      check(paired.ok, `pair should succeed, got ${canonical(paired)}`);
      if (!paired.ok) return;
      check(paired.data.terminalId === "T-0042", "pair should name the terminal back");
      check(paired.data.provider === "memory", "pair should name the provider back");
      check(
        Object.values(TerminalState).some((state) => state === paired.data.state),
        `pair should report a known state, got ${paired.data.state}`,
      );
      expectPlain(paired, "pair");
      const status = await terminal.status();
      check(
        status.ok && status.data.terminalId === "T-0042",
        "status should report the paired terminal",
      );
      expectDone(await terminal.unpair(), "unpair");
      expectDone(await terminal.unpair(), "a second unpair");
      expectRefusal(
        await terminal.status(),
        PeripheralCapability.CardTerminal,
        "status after unpair",
      );
    });
    add(
      "CardTerminal: a pairing answers its id, provider and state only (no card data)",
      async () => {
        const terminal = terminals.make();
        for (const result of [
          await terminal.pair({
            terminalId: "T-0043",
            provider: "memory",
            address: "10.0.0.7:4242",
          }),
          await terminal.status(),
        ]) {
          check(result.ok, `pairing should succeed, got ${canonical(result)}`);
          if (result.ok)
            check(
              canonical(Object.keys(result.data).sort()) ===
                canonical(["provider", "state", "terminalId"]),
              `a pairing should answer terminalId, provider and state only, got ${canonical(Object.keys(result.data))}`,
            );
        }
      },
    );
    add("CardTerminal: an absent terminal refuses to pair with card_terminal", async () => {
      const terminal = terminals.makeAbsent();
      expectRefusal(
        await settles(
          () => terminal.pair({ terminalId: "T-0044", provider: "memory", address: null }),
          "pair",
        ),
        PeripheralCapability.CardTerminal,
        "pair",
      );
      expectRefusal(
        await settles(() => terminal.status(), "status"),
        PeripheralCapability.CardTerminal,
        "status",
      );
    });
  }

  const payments = harness.cardPayment;
  if (payments !== undefined) {
    const request = { orderId: "ord_0042", amount: { amountMinor: 50_000, currency: "AED" } };
    add(
      "CardPayment: a present terminal tells Tap to Pay, connects, collects and cancels",
      async () => {
        const payment = payments.make();
        const supported = await payment.supportsTapToPay();
        check(supported.ok, `supportsTapToPay should succeed, got ${canonical(supported)}`);
        if (supported.ok)
          check(typeof supported.data === "boolean", "supportsTapToPay should answer a boolean");
        expectPlain(supported, "supportsTapToPay");
        const collected = await payment.collect(request);
        check(collected.ok, `collect should succeed, got ${canonical(collected)}`);
        if (!collected.ok) return;
        check(
          collected.data.outcome === "succeeded",
          `collect should succeed, got ${collected.data.outcome}`,
        );
        check(collected.data.paymentId !== "", "collect should name the payment");
        check(
          canonical(collected.data.amount) === canonical(request.amount),
          "collect should answer the amount asked for",
        );
        expectPlain(collected, "collect");
        expectDone(await payment.cancel(), "cancel");
        expectDone(await payment.cancel(), "a second cancel");
      },
    );
    add(
      "CardPayment: a collect answers its payment id, amount and outcome only (no card data)",
      async () => {
        const payment = payments.make();
        const collected = await payment.collect(request);
        check(collected.ok, `collect should succeed, got ${canonical(collected)}`);
        if (collected.ok) {
          check(
            canonical(Object.keys(collected.data).sort()) ===
              canonical(["amount", "outcome", "paymentId"]),
            `a collect should answer paymentId, amount and outcome only, got ${canonical(Object.keys(collected.data))}`,
          );
          check(
            canonical(Object.keys(collected.data.amount).sort()) ===
              canonical(["amountMinor", "currency"]),
            "a collect's amount should be minor units and a currency only",
          );
        }
        const connected = await payment.connectTapToPay();
        if (connected.ok)
          check(
            canonical(Object.keys(connected.data).sort()) ===
              canonical(["provider", "state", "terminalId"]),
            "Tap to Pay should answer terminalId, provider and state only",
          );
      },
    );
    add(
      "CardPayment: an absent terminal refuses with card_terminal and starts no payment",
      async () => {
        const payment = payments.makeAbsent();
        expectRefusal(
          await settles(() => payment.supportsTapToPay(), "supportsTapToPay"),
          PeripheralCapability.CardTerminal,
          "supportsTapToPay",
        );
        expectRefusal(
          await settles(() => payment.connectTapToPay(), "connectTapToPay"),
          PeripheralCapability.CardTerminal,
          "connectTapToPay",
        );
        expectRefusal(
          await settles(() => payment.collect(request), "collect"),
          PeripheralCapability.CardTerminal,
          "collect",
        );
        expectDone(await settles(() => payment.cancel(), "cancel"), "cancel");
      },
    );
  }

  const displays = harness.customerDisplay;
  if (displays !== undefined) {
    add("CustomerDisplay: a present display shows money in minor units and clears", async () => {
      const display = displays.make();
      expectDone(await display.probe(), "probe");
      expectDone(
        await display.show({
          lines: [{ label: "Term fee", amount: { amountMinor: 45_000, currency: "AED" } }],
          total: { amountMinor: 45_000, currency: "AED" },
          message: "مرحبا",
        }),
        "show",
      );
      expectDone(await display.clear(), "clear");
    });
    add("CustomerDisplay: an absent display refuses every call with window", async () => {
      const display = displays.makeAbsent();
      const view = { lines: [], total: null, message: null };
      expectRefusal(
        await settles(() => display.probe(), "probe"),
        PeripheralCapability.Window,
        "probe",
      );
      expectRefusal(
        await settles(() => display.show(view), "show"),
        PeripheralCapability.Window,
        "show",
      );
      expectRefusal(
        await settles(() => display.clear(), "clear"),
        PeripheralCapability.Window,
        "clear",
      );
    });
  }

  const desk = harness.desk;
  if (desk !== undefined) {
    add(
      "Peripherals: a drawer that is off never opens, not even through the receipt printer",
      async () => {
        const { receiptPrinter, cashDrawer } = desk.makeDrawerOff();
        expectDone(await receiptPrinter.probe(), "the receipt printer's probe");
        expectRefusal(
          await settles(() => cashDrawer.open(), "open"),
          PeripheralCapability.Print,
          "open",
        );
        expectRefusal(
          await settles(() => receiptPrinter.kickDrawer(2), "kickDrawer(2)"),
          PeripheralCapability.Print,
          "kickDrawer(2)",
        );
        expectRefusal(
          await settles(() => receiptPrinter.kickDrawer(5), "kickDrawer(5)"),
          PeripheralCapability.Print,
          "kickDrawer(5)",
        );
      },
    );
  }

  return cases;
}
