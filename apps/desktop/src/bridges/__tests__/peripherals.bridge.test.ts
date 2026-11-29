// Academorix file contract:
// Purpose: desk hardware's bridge contract: its keys and event are in the allow-list and the preload for the main window
//          only; the dispatch admits a call only from our window's main frame on app://console and refuses an unknown
//          key, a wrong sender (another origin, a sub-frame, a page that is gone) and a wrong window (not ours, or not
//          granted the key); Stackra's input limits hold; a refused input never reaches a device; a missing, extra or
//          out-of-step bridge stops the app at start-up.
// Boundary: fakes (desk hardware, IPC); the real admitSender and generated dispatch; Electron is never loaded.
// Runtime: node --test.
// Governing contract: ACA-2792 (bridge allow-list/contract tests; input-limit tests); ADR 0251.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import type { DeviceConfigs, Label, Peripherals, Receipt } from "@academorix/peripherals";

import type { WindowLabel } from "../../constants/windows.constant.ts";
import { admitSender, type SenderFacts } from "../../functions/check-sender.function.ts";
import { deskDevicesOff, type DeskHardware } from "../../peripherals/index.ts";
import {
  BridgeInputError,
  defineBridge,
  type BridgeContext,
  type RegisteredBridge,
} from "../bridge.kind.ts";
import { BRIDGE_KEYS, BRIDGE_WINDOWS, DESKTOP_EVENTS } from "../generated/allow-list.constant.ts";
import { PERIPHERALS_KEYS, registerPeripheralsBridges } from "../generated/dispatch.function.ts";
import { peripheralsBridges, SCAN_EVENT } from "../peripherals.bridge.ts";

const KEYS = [
  "peripherals.configure",
  "peripherals.devices",
  "peripherals.drawer.open",
  "peripherals.label.print",
  "peripherals.receipt.print",
];

/** A desk whose calls are recorded; every device answers ok. */
function fakeDesk() {
  const calls: {
    receipts: Receipt[];
    labels: Label[];
    drawer: number;
    configured: DeviceConfigs[];
  } = {
    receipts: [],
    labels: [],
    drawer: 0,
    configured: [],
  };
  const off = deskDevicesOff();
  const status: Peripherals["status"] = {
    receiptPrinter: "on",
    labelPrinter: "on",
    cashDrawer: "on",
    barcodeScanner: "on",
    cardTerminal: "no_driver",
    customerDisplay: "no_driver",
  };
  const hw: DeskHardware = {
    peripherals: async () => ({
      receiptPrinter: {
        probe: async () => ({ ok: true, data: undefined }),
        print: async (receipt) => {
          calls.receipts.push(receipt);
          return { ok: true, data: { printer: "fake", orderId: receipt.orderId } };
        },
        kickDrawer: async () => ({
          ok: false,
          error: { code: "unavailable", capability: "print" },
        }),
      },
      labelPrinter: {
        probe: async () => ({ ok: true, data: undefined }),
        print: async (label) => {
          calls.labels.push(label);
          return { ok: true, data: { printer: "fake", jobId: label.jobId } };
        },
      },
      cashDrawer: {
        probe: async () => ({ ok: true, data: undefined }),
        open: async () => {
          calls.drawer++;
          return { ok: true, data: undefined };
        },
      },
      barcodeScanner: {
        probe: async () => ({ ok: true, data: undefined }),
        onScan: () => () => undefined,
      },
      cardTerminal: {
        pair: async () => ({
          ok: false,
          error: { code: "unavailable", capability: "card_terminal" },
        }),
        status: async () => ({
          ok: false,
          error: { code: "unavailable", capability: "card_terminal" },
        }),
        unpair: async () => ({ ok: true, data: undefined }),
      },
      // No card terminal on the desktop: the card payment port refuses like the terminal (wave h5).
      cardPayment: {
        supportsTapToPay: async () => ({
          ok: false,
          error: { code: "unavailable", capability: "card_terminal" },
        }),
        connectTapToPay: async () => ({
          ok: false,
          error: { code: "unavailable", capability: "card_terminal" },
        }),
        collect: async () => ({
          ok: false,
          error: { code: "unavailable", capability: "card_terminal" },
        }),
        cancel: async () => ({ ok: true, data: undefined }),
      },
      customerDisplay: {
        probe: async () => ({ ok: false, error: { code: "unavailable", capability: "window" } }),
        show: async () => ({ ok: false, error: { code: "unavailable", capability: "window" } }),
        clear: async () => ({ ok: false, error: { code: "unavailable", capability: "window" } }),
      },
      status,
    }),
    state: async () => ({ devices: off, status }),
    configure: async (devices) => {
      calls.configured.push(devices);
      return { devices, status };
    },
    refreshScanner: async () => undefined,
    stopScanner: () => undefined,
  };
  return { hw, calls };
}

/** The dispatch with the real sender check, over facts each test event names. */
function wired() {
  const desk = fakeDesk();
  const handlers = new Map<string, (event: SenderFacts, input: unknown) => Promise<unknown>>();
  const refused: string[] = [];
  registerPeripheralsBridges<SenderFacts>(
    { handle: (channel, listener) => handlers.set(channel, listener) },
    peripheralsBridges(desk.hw),
    (facts, key) => admitSender(facts, key, BRIDGE_WINDOWS),
    (key) => refused.push(key),
  );
  const call = (key: string, input: unknown, facts: SenderFacts = OURS) => {
    const handler = handlers.get(`bridge:${key}`);
    if (!handler) throw new Error(`no handler for ${key}`);
    return handler(facts, input);
  };
  return { ...desk, handlers, refused, call };
}

/** The `ok` of a bridge's answer. */
const okOf = (answer: unknown): unknown =>
  typeof answer === "object" && answer !== null ? Reflect.get(answer, "ok") : undefined;

const OURS: SenderFacts = { frameUrl: "app://console/desk", isMainFrame: true, window: "main" };
const RECEIPT = { orderId: "pay_1", lines: ["Total AED 120.00"] };

test("desk hardware's keys and scan event are allow-listed, main window only, and in the preload", () => {
  assert.deepEqual([...PERIPHERALS_KEYS], KEYS);
  const windows = new Map<string, readonly string[]>(Object.entries(BRIDGE_WINDOWS));
  for (const key of KEYS) {
    assert.ok(
      BRIDGE_KEYS.some((k) => k === key),
      key,
    );
    assert.deepEqual([...(windows.get(key) ?? [])], ["main"]);
  }
  assert.deepEqual(SCAN_EVENT, { name: "peripherals.scan", windows: ["main"] });
  assert.deepEqual([...DESKTOP_EVENTS["peripherals.scan"]], ["main"]);
  const preload = readFileSync(new URL("../generated/preload.cts", import.meta.url), "utf8");
  for (const name of [...KEYS, "peripherals.scan"])
    assert.ok(preload.includes(JSON.stringify(name)), name);
  assert.deepEqual(
    peripheralsBridges(fakeDesk().hw)
      .map((b) => b.key)
      .sort(),
    KEYS,
  );
});

test("an unknown key has no channel and the preload refuses it before IPC", async () => {
  const w = wired();
  assert.deepEqual(
    [...w.handlers.keys()].sort(),
    KEYS.map((k) => `bridge:${k}`),
  );
  for (const unknown of [
    "peripherals.kitchen.print",
    "peripherals.terminal.pay",
    "peripherals.raw",
  ])
    assert.equal(w.handlers.has(`bridge:${unknown}`), false, unknown);
  const preload = readFileSync(new URL("../generated/preload.cts", import.meta.url), "utf8");
  assert.match(preload, /KEYS\.has\(key\)\s*\?\s*electron\.ipcRenderer\.invoke/);
  assert.ok(!preload.includes('"peripherals.kitchen.print"'));
});

test("a wrong sender is refused: another origin, a sub-frame, a page that is gone", async () => {
  const w = wired();
  const senders: SenderFacts[] = [
    { ...OURS, frameUrl: "https://evil.example/" },
    { ...OURS, frameUrl: "app://other/" },
    { ...OURS, frameUrl: "file:///etc/passwd" },
    { ...OURS, isMainFrame: false },
    { ...OURS, frameUrl: null },
  ];
  for (const facts of senders) {
    await assert.rejects(w.call("peripherals.receipt.print", RECEIPT, facts), /refused/);
    await assert.rejects(w.call("peripherals.drawer.open", null, facts), /refused/);
  }
  assert.deepEqual(w.calls.receipts, []);
  assert.equal(w.calls.drawer, 0);
  assert.equal(w.refused.length, senders.length * 2);
  assert.ok(
    w.refused.every((k) => KEYS.includes(k)),
    "a refusal is logged by key name only",
  );
});

test("a wrong window is refused: a page that is not one of ours, or a window not granted the key", async () => {
  const w = wired();
  await assert.rejects(
    w.call("peripherals.drawer.open", null, { ...OURS, window: null }),
    /refused/,
  );
  // The same facts against an allow-list that grants the key to no window.
  const none: Readonly<Record<string, readonly WindowLabel[]>> = { "peripherals.drawer.open": [] };
  assert.equal(admitSender(OURS, "peripherals.drawer.open", none), null);
  assert.equal(admitSender(OURS, "peripherals.drawer.open", {}), null);
  assert.equal(w.calls.drawer, 0);
  // Our main window on the console is admitted.
  assert.deepEqual(await w.call("peripherals.drawer.open", null), { ok: true, data: undefined });
  assert.equal(w.calls.drawer, 1);
});

test("receipt limits: an order id of 1 to 64 characters, up to 1000 lines of up to 256 characters", async () => {
  const w = wired();
  const ok = [
    { orderId: "a".repeat(64), lines: [] },
    { orderId: "pay_1", lines: Array.from({ length: 1000 }, () => "x".repeat(256)) },
  ];
  for (const input of ok)
    assert.equal(okOf(await w.call("peripherals.receipt.print", input)), true);
  const refused: unknown[] = [
    { orderId: "a".repeat(65), lines: [] },
    { orderId: "", lines: [] },
    { orderId: "pay 1", lines: [] },
    { orderId: "pay_1", lines: Array.from({ length: 1001 }, () => "x") },
    { orderId: "pay_1", lines: ["x".repeat(257)] },
    { orderId: "pay_1", lines: ["drawer\u001bp\u0000"] },
    { orderId: "pay_1", lines: ["Card 4242 4242 4242 4242"] },
    { orderId: "pay_1", lines: [42] },
    { orderId: "pay_1", lines: "Total" },
    { orderId: "pay_1", lines: [], extra: true },
    { orderId: "pay_1", lines: [], raster: { width: 600, height: 1, data: new Uint8Array(75) } },
    { orderId: "pay_1", lines: [], raster: { width: 8, height: 2, data: new Uint8Array(1) } },
    null,
    "pay_1",
  ];
  for (const input of refused)
    await assert.rejects(w.call("peripherals.receipt.print", input), BridgeInputError);
  assert.equal(w.calls.receipts.length, ok.length);
});

test("label limits: a job id up to 64, 1 to 999 copies, one ZPL label of label commands up to 64 KiB", async () => {
  const w = wired();
  const zpl = "^XA^FO20,20^FDKit 12^FS^XZ";
  assert.equal(
    okOf(
      await w.call("peripherals.label.print", {
        jobId: "j".repeat(64),
        copies: 999,
        format: "zpl",
        zpl,
      }),
    ),
    true,
  );
  assert.equal(
    okOf(
      await w.call("peripherals.label.print", {
        jobId: "kit_12",
        copies: 1,
        format: "raster",
        raster: { width: 8, height: 1, data: Uint8Array.of(0xff) },
      }),
    ),
    true,
  );
  const refused: unknown[] = [
    { jobId: "j".repeat(65), copies: 1, format: "zpl", zpl },
    { jobId: "kit_12", copies: 0, format: "zpl", zpl },
    { jobId: "kit_12", copies: 1000, format: "zpl", zpl },
    { jobId: "kit_12", copies: 1.5, format: "zpl", zpl },
    { jobId: "kit_12", copies: 1, format: "zpl", zpl: `^XA^FD${"x".repeat(65_536)}^FS^XZ` },
    { jobId: "kit_12", copies: 1, format: "zpl", zpl: "~JR" },
    { jobId: "kit_12", copies: 1, format: "zpl", zpl: "^XA^JUF^XZ" },
    { jobId: "kit_12", copies: 1, format: "zpl", zpl: "^XA^XZ^XA^XZ" },
    { jobId: "kit_12", copies: 1, format: "pdf", zpl },
    {
      jobId: "kit_12",
      copies: 1,
      format: "raster",
      raster: { width: 8, height: 2, data: Uint8Array.of(1) },
    },
    {
      jobId: "kit_12",
      copies: 1,
      format: "raster",
      raster: { width: 8, height: 1_048_577, data: new Uint8Array(1_048_577) },
    },
  ];
  for (const input of refused)
    await assert.rejects(w.call("peripherals.label.print", input), BridgeInputError);
  assert.equal(w.calls.labels.length, 2);
});

test("the drawer and the settings read take no input; configure takes only settings the desktop can use", async () => {
  const w = wired();
  await assert.rejects(w.call("peripherals.drawer.open", { pin: 2 }), BridgeInputError);
  await assert.rejects(w.call("peripherals.devices", { all: true }), BridgeInputError);
  assert.equal(w.calls.drawer, 0);
  const state = await w.call("peripherals.devices", undefined);
  assert.ok(typeof state === "object" && state !== null && Reflect.has(state, "status"));
  for (const bad of [
    { receiptPrinter: { enabled: true, driver: "escpos", address: "tcp://10.0.0.21:22" } },
    {
      receiptPrinter: {
        enabled: true,
        driver: "escpos",
        address: "tcp://attacker.example.com:9100",
      },
    },
    { receiptPrinter: { enabled: true, driver: "escpos", address: "tcp://8.8.8.8:9100" } },
    {
      labelPrinter: { enabled: true, driver: "zpl", address: "tcp://[2001:4860:4860::8888]:9101" },
    },
    { receiptPrinter: { enabled: true, driver: "escpos", address: "\\\\attacker.example.com\\x" } },
    { labelPrinter: { enabled: true, driver: "zpl", address: "\\\\203.0.113.9\\Receipt" } },
    { cashDrawer: { enabled: true, driver: "printer_kick", pin: 9 } },
    { anything: 1 },
  ])
    await assert.rejects(w.call("peripherals.configure", bad), BridgeInputError);
  assert.deepEqual(w.calls.configured, []);
  await w.call("peripherals.configure", {
    receiptPrinter: { enabled: true, driver: "escpos", address: "tcp://10.0.0.21:9100" },
  });
  assert.equal(w.calls.configured.length, 1);
});

test("a missing, extra or out-of-step desk hardware bridge stops the app at start-up", () => {
  const bridges = peripheralsBridges(fakeDesk().hw);
  const ipc = { handle: () => undefined };
  const admit = (): BridgeContext => ({ window: "main" });
  const refuse = () => undefined;
  assert.throws(
    () => registerPeripheralsBridges(ipc, bridges.slice(1), admit, refuse),
    /has no handler/,
  );
  const shellKey = defineBridge({
    key: "auth.get_token",
    windows: ["main"],
    parse: () => null,
    handle: () => null,
  });
  assert.throws(
    () => registerPeripheralsBridges(ipc, [...bridges, shellKey], admit, refuse),
    /not in the allow-list/,
  );
  const first = bridges[0];
  assert.ok(first);
  const drift: RegisteredBridge = { key: first.key, windows: [], run: first.run };
  assert.throws(
    () => registerPeripheralsBridges(ipc, [drift, ...bridges.slice(1)], admit, refuse),
    /out of step/,
  );
});
