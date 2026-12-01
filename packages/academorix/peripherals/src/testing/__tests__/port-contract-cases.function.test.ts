import { describe, expect, it } from "vitest";

import { TerminalState } from "../../contracts/enums/terminal-state.enum";
import type { BarcodeScanner } from "../../contracts/ports/barcode-scanner.port";
import type { CardTerminal } from "../../contracts/ports/card-terminal.port";
import type { ReceiptPrinter } from "../../contracts/ports/receipt-printer.port";
import { MemoryBarcodeScannerDriver } from "../../core/drivers/memory-barcode-scanner.driver";
import { MemoryCardTerminalDriver } from "../../core/drivers/memory-card-terminal.driver";
import { MemoryReceiptPrinterDriver } from "../../core/drivers/memory-receipt-printer.driver";
import { OffCashDrawerDriver } from "../../core/drivers/off-cash-drawer.driver";
import { OffReceiptPrinterDriver } from "../../core/drivers/off-receipt-printer.driver";
import { portContractCases } from "../port-contract-cases.function";
import type { PortContractCase } from "../port-contract-case.type";

/** Runs every case, and answers the names of the ones that failed. */
async function failures(cases: readonly PortContractCase[]): Promise<string[]> {
  const failed: string[] = [];
  for (const contract of cases)
    await contract.run().catch(() => {
      failed.push(contract.name);
    });
  return failed;
}

const goodPrinter = {
  make: () => new MemoryReceiptPrinterDriver(),
  makeAbsent: () => new OffReceiptPrinterDriver(),
};

describe("portContractCases", () => {
  it("builds cases only for the ports the harness gives", () => {
    const names = portContractCases({ receiptPrinter: goodPrinter }).map((c) => c.name);
    expect(names.length).toBeGreaterThan(0);
    expect(names.every((name) => name.startsWith("ReceiptPrinter: "))).toBe(true);
    expect(portContractCases({})).toEqual([]);
  });

  it("passes a driver that keeps the contract", async () => {
    expect(await failures(portContractCases({ receiptPrinter: goodPrinter }))).toEqual([]);
  });

  it("fails a printer that names the wrong order back or leaks the receipt in its answer", async () => {
    const wrong: ReceiptPrinter = {
      probe: async () => ({ ok: true, data: undefined }),
      print: async (receipt) => ({
        ok: true,
        data: { printer: "x", orderId: `${receipt.orderId}!` },
      }),
      kickDrawer: async () => ({ ok: true, data: undefined }),
    };
    const failed = await failures(
      portContractCases({
        receiptPrinter: { make: () => wrong, makeAbsent: () => new OffReceiptPrinterDriver() },
      }),
    );
    expect(failed).toContain("ReceiptPrinter: prints a text receipt and names the order back");
  });

  it("fails an absent printer that throws instead of refusing, or refuses with the wrong capability", async () => {
    const throwing: ReceiptPrinter = {
      probe: async () => {
        throw new Error("ECONNREFUSED 10.0.0.20:9100");
      },
      print: async () => ({ ok: false, error: { code: "unavailable", capability: "print" } }),
      kickDrawer: async () => ({ ok: false, error: { code: "unavailable", capability: "print" } }),
    };
    const wrongCapability: ReceiptPrinter = {
      probe: async () => ({ ok: false, error: { code: "unavailable", capability: "window" } }),
      print: async () => ({ ok: false, error: { code: "unavailable", capability: "window" } }),
      kickDrawer: async () => ({ ok: false, error: { code: "unavailable", capability: "window" } }),
    };
    const absent = "ReceiptPrinter: an absent printer refuses every call with print";
    for (const driver of [throwing, wrongCapability])
      expect(
        await failures(
          portContractCases({
            receiptPrinter: {
              make: () => new MemoryReceiptPrinterDriver(),
              makeAbsent: () => driver,
            },
          }),
        ),
      ).toEqual([absent]);
  });

  it("fails a desk whose receipt printer pulses a drawer that is off", async () => {
    const desk =
      "Peripherals: a drawer that is off never opens, not even through the receipt printer";
    const leaky = () => ({
      receiptPrinter: new MemoryReceiptPrinterDriver(),
      cashDrawer: new OffCashDrawerDriver(),
    });
    expect(await failures(portContractCases({ desk: { makeDrawerOff: leaky } }))).toEqual([desk]);
  });

  it("fails a card terminal whose pairing carries anything beyond id, provider and state", async () => {
    const leaky: CardTerminal = {
      pair: async (pairing) => {
        const data = {
          terminalId: pairing.terminalId,
          provider: pairing.provider,
          state: TerminalState.Ready,
          lastCard: "4242424242424242",
        };
        return { ok: true, data };
      },
      status: async () => ({
        ok: false,
        error: { code: "unavailable", capability: "card_terminal" },
      }),
      unpair: async () => ({ ok: true, data: undefined }),
    };
    const failed = await failures(
      portContractCases({
        cardTerminal: { make: () => leaky, makeAbsent: () => new MemoryCardTerminalDriver() },
      }),
    );
    expect(failed).toContain(
      "CardTerminal: a pairing answers its id, provider and state only (no card data)",
    );
  });

  it("fails a scanner that keeps delivering after its listener stops", async () => {
    const make = () => {
      const listeners: ((code: string) => void)[] = [];
      const scanner: BarcodeScanner = {
        probe: async () => ({ ok: true, data: undefined }),
        onScan: (listener) => {
          listeners.push(listener);
          return () => undefined;
        },
      };
      const emit = (code: string): void => {
        for (const listener of listeners) listener(code);
      };
      return { scanner, emit };
    };
    const failed = await failures(
      portContractCases({
        barcodeScanner: {
          make,
          makeAbsent: () => {
            const driver = new MemoryBarcodeScannerDriver();
            driver.isPresent = false;
            return { scanner: driver, emit: (code: string) => driver.emit(code) };
          },
        },
      }),
    );
    expect(failed).toEqual(["BarcodeScanner: delivers each scan to every listener until it stops"]);
  });
});
