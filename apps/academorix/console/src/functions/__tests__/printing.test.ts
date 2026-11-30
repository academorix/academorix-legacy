import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { printDocument, sanitizePrinterChoice } from "../printing.function";

describe("sanitizePrinterChoice", () => {
  it("keeps known kinds with a printer name", () => {
    assert.deepEqual(sanitizePrinterChoice({ receipt: "Epson_TM_T20", badge: "Badges" }), {
      receipt: "Epson_TM_T20",
      badge: "Badges",
    });
  });

  it("drops unknown kinds, blanks, non-strings and overlong names", () => {
    assert.deepEqual(
      sanitizePrinterChoice({
        poster: "Plotter",
        slip: "  ",
        invoice: 3,
        receipt: "x".repeat(300),
      }),
      {},
    );
    assert.deepEqual(sanitizePrinterChoice(null), {});
    assert.deepEqual(sanitizePrinterChoice("Front_Desk"), {});
  });
});

describe("printDocument", () => {
  it("sends the PDF to the shell with the paper and the chosen printer", async () => {
    const calls: unknown[][] = [];
    const g = globalThis as Record<string, unknown>;
    g.__TAURI__ = { core: { invoke: async (...a: unknown[]) => void calls.push(a) } };
    const store = new Map([
      ["academorix.console.printers", JSON.stringify({ badge: "Badge Printer" })],
    ]);
    g.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: () => {} };
    try {
      const pdf = new Blob(["%PDF-1.7"], { type: "application/pdf" });
      assert.equal(await printDocument("badge", pdf), "silent");
      assert.equal(await printDocument("receipt", pdf), "silent");
      const [cmd, body, opts] = calls[0]!;
      assert.equal(cmd, "desktop_print_silent");
      assert.ok(body instanceof Uint8Array);
      assert.deepEqual(opts, { headers: { "x-paper": "badge", "x-printer": "Badge%20Printer" } });
      // No choice for receipts: empty = the system default.
      assert.deepEqual(calls[1]![2], { headers: { "x-paper": "receipt", "x-printer": "" } });
    } finally {
      delete g.__TAURI__;
      delete g.localStorage;
    }
  });
});
