// Academorix file contract:
// Purpose: the page can't point the printer at a host on the internet (ACA-2792 h2 verify D1), end to end: through the
//          generated `registerPeripheralsBridges` with an admitted main-window sender and every academy switch on,
//          `peripherals.configure` refuses each address the verify probe got accepted and keeps the desk's settings,
//          and `peripherals.receipt.print` still reaches only the private printer; a settings file edited to name such
//          a host is every device off, and nothing is ever connected to or opened.
// Boundary: fakes (switches, settings file, printer, key stream); the real desk hardware, bridges, dispatch and sender
//           check; no Electron, no network.
// Runtime: node --test.
// Governing contract: ACA-2792 (HIGH: renderer content never reaches more than the printer); README "Desk hardware".

import assert from "node:assert/strict";
import { test } from "node:test";

import type { AcademySwitches } from "@academorix/peripherals";

import { BridgeInputError } from "../../../bridges/bridge.kind.ts";
import { BRIDGE_WINDOWS } from "../../../bridges/generated/allow-list.constant.ts";
import { registerPeripheralsBridges } from "../../../bridges/generated/dispatch.function.ts";
import { peripheralsBridges } from "../../../bridges/peripherals.bridge.ts";
import { admitSender, type SenderFacts } from "../../../functions/check-sender.function.ts";
import type { DataFilePort } from "../../../functions/shell-state.function.ts";
import { fakePrinter } from "../../__tests__/fake-printer-io.fixture.ts";
import { createDeskHardware } from "../desk-hardware.function.ts";
import { desktopPeripheralsProvider } from "../desktop-peripherals-provider.function.ts";
import { deviceConfigStore } from "../device-config-store.function.ts";
import { createKeyRelay } from "../key-relay.function.ts";

const ON: AcademySwitches = {
  receiptPrinter: true,
  cashDrawer: true,
  labelPrinter: true,
  barcodeScanner: true,
};
const OURS: SenderFacts = { frameUrl: "app://console/desk", isMainFrame: true, window: "main" };
const PRIVATE = "tcp://10.0.0.21:9100";
const PROBE_ADDRESSES = [
  "tcp://attacker.example.com:9100",
  "tcp://8.8.8.8:9100",
  "tcp://[2001:4860:4860::8888]:9101",
  "\\\\attacker.example.com\\x",
  "\\\\203.0.113.9\\Receipt",
];

const receiptAt = (address: string) => ({
  receiptPrinter: { enabled: true, driver: "escpos", address },
});

/** The real desk hardware behind the generated dispatch, over a settings file that starts as `saved`. */
function rig(saved: unknown) {
  const files = new Map<string, string>([["peripherals.json", JSON.stringify(saved)]]);
  const port: DataFilePort = {
    read: async (name) => files.get(name) ?? null,
    write: async (name, text) => {
      files.set(name, text);
    },
    remove: async (name) => {
      files.delete(name);
    },
  };
  const printer = fakePrinter();
  const relay = createKeyRelay();
  const hw = createDeskHardware({
    switches: { read: async () => ON, forget: () => undefined },
    devices: deviceConfigStore(port, () => undefined),
    provider: desktopPeripheralsProvider({ io: printer.io, keys: relay.source, now: () => 0 }),
    sendScan: () => undefined,
  });
  const handlers = new Map<string, (event: SenderFacts, input: unknown) => Promise<unknown>>();
  registerPeripheralsBridges<SenderFacts>(
    { handle: (channel, listener) => handlers.set(channel, listener) },
    peripheralsBridges(hw),
    (facts, key) => admitSender(facts, key, BRIDGE_WINDOWS),
    () => undefined,
  );
  const call = (key: string, input: unknown) => {
    const handler = handlers.get(`bridge:${key}`);
    if (!handler) throw new Error(`no handler for ${key}`);
    return handler(OURS, input);
  };
  return { files, printer, call };
}

test("configure refuses every address the probe got accepted; printing still reaches only the private printer", async () => {
  const r = rig(receiptAt(PRIVATE));
  const before = r.files.get("peripherals.json");
  for (const address of PROBE_ADDRESSES) {
    await assert.rejects(
      r.call("peripherals.configure", receiptAt(address)),
      BridgeInputError,
      address,
    );
    await assert.rejects(
      r.call("peripherals.configure", {
        labelPrinter: { enabled: true, driver: "zpl", address },
      }),
      BridgeInputError,
      address,
    );
  }
  assert.equal(r.files.get("peripherals.json"), before, "a refused configure saves nothing");
  const printed = await r.call("peripherals.receipt.print", {
    orderId: "pay_1",
    lines: ["Total AED 120.00"],
  });
  assert.deepEqual(printed, { ok: true, data: { printer: PRIVATE, orderId: "pay_1" } });
  assert.deepEqual(r.printer.connects, [{ host: "10.0.0.21", port: 9100 }]);
  assert.deepEqual(r.printer.opened, []);
});

test("a settings file edited to name a host on the internet is every device off, and nothing is reached", async () => {
  for (const address of PROBE_ADDRESSES) {
    const r = rig(receiptAt(address));
    const printed = await r.call("peripherals.receipt.print", { orderId: "pay_1", lines: ["a"] });
    assert.equal(
      typeof printed === "object" && printed !== null ? Reflect.get(printed, "ok") : undefined,
      false,
      address,
    );
    assert.deepEqual(r.printer.connects, [], address);
    assert.deepEqual(r.printer.opened, [], address);
  }
});
