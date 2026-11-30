import { describe, expect, it } from "vitest";

import {
  CARD_TERMINAL_SDK,
  fakeCardTerminalModule,
} from "../../__tests__/card-terminal-sdk.fixture";
import { StandInPermissions, StandInServer } from "../../__tests__/stand-in-server.fixture";
import { StripeTerminalCardTerminalDriver } from "../stripe-terminal-card-terminal.driver";

const CONFIG = { enabled: true, driver: "stripe_terminal" };
const refusal = (code: "unavailable" | "permission_denied") => ({
  ok: false,
  error: { code, capability: "card_terminal" },
});
const wisePad = {
  terminalId: CARD_TERMINAL_SDK.reader.androidWisePad.serialNumber,
  provider: "stripe_terminal",
  address: null,
};

function setup(answers = {}) {
  const module = fakeCardTerminalModule(answers);
  const server = new StandInServer();
  const permissions = new StandInPermissions();
  const terminal = new StripeTerminalCardTerminalDriver(CONFIG, module, server, permissions);
  return { module, server, permissions, terminal };
}

describe("StripeTerminalCardTerminalDriver", () => {
  it("pairs a Bluetooth reader by serial at the server's location, after Bluetooth then location", async () => {
    const { module, permissions, terminal } = setup();
    expect(await terminal.pair(wisePad)).toEqual({
      ok: true,
      data: { terminalId: wisePad.terminalId, provider: "stripe_terminal", state: "ready" },
    });
    expect(permissions.asked).toEqual(["bluetooth", "location"]);
    expect(module.discoverBluetoothReaders).toHaveBeenCalledWith(30_000, wisePad.terminalId);
    expect(module.connectBluetoothReader).toHaveBeenCalledWith(
      wisePad.terminalId,
      "tml_fake_standin",
    );
  });

  it("reports busy while the reader takes a payment and offline once it drops", async () => {
    const { module, terminal } = setup({ paymentStatus: async () => "WAITING_FOR_INPUT" });
    await terminal.pair(wisePad);
    expect(await terminal.status()).toMatchObject({ ok: true, data: { state: "busy" } });
    module.setConnected(null);
    expect(await terminal.status()).toMatchObject({ ok: true, data: { state: "offline" } });
  });

  it("pairs this phone as a Tap to Pay reader, asking for location only", async () => {
    const { module, permissions, terminal } = setup();
    expect(
      await terminal.pair({ terminalId: "tap_to_pay", provider: "stripe_terminal", address: null }),
    ).toEqual({
      ok: true,
      data: { terminalId: "tap_to_pay", provider: "stripe_terminal", state: "ready" },
    });
    expect(permissions.asked).toEqual(["location"]);
    expect(module.connectTapToPay).toHaveBeenCalledWith("tml_fake_standin");
    expect(await terminal.status()).toMatchObject({ ok: true, data: { state: "ready" } });
  });

  it("refuses permission_denied when Bluetooth or location is refused, before discovery", async () => {
    const { module, permissions, terminal } = setup();
    permissions.answers.bluetooth = "blocked";
    expect(await terminal.pair(wisePad)).toEqual(refusal("permission_denied"));
    expect(module.discoverBluetoothReaders).not.toHaveBeenCalled();
    const denied = setup({
      discoverBluetoothReaders: async () => ({ error: CARD_TERMINAL_SDK.error.iosBluetoothDenied }),
    });
    expect(await denied.terminal.pair(wisePad)).toEqual(refusal("permission_denied"));
  });

  it("refuses unavailable: another driver, a bad pairing, another provider, a LAN address, no module, no location, no reader", async () => {
    const other = new StripeTerminalCardTerminalDriver(
      { enabled: true, driver: "memory" },
      fakeCardTerminalModule(),
      new StandInServer(),
      new StandInPermissions(),
    );
    expect(await other.pair(wisePad)).toEqual(refusal("unavailable"));
    const { terminal, server } = setup();
    expect(await terminal.pair({ ...wisePad, terminalId: "bad id!" })).toEqual(
      refusal("unavailable"),
    );
    expect(await terminal.pair({ ...wisePad, provider: "memory" })).toEqual(refusal("unavailable"));
    expect(await terminal.pair({ ...wisePad, address: "10.0.0.7:4242" })).toEqual(
      refusal("unavailable"),
    );
    const noModule = new StripeTerminalCardTerminalDriver(
      CONFIG,
      null,
      server,
      new StandInPermissions(),
    );
    expect(await noModule.pair(wisePad)).toEqual(refusal("unavailable"));
    server.location = null;
    expect(await terminal.pair(wisePad)).toEqual(refusal("unavailable"));
    const missing = setup({ discoverBluetoothReaders: async () => ({ readers: [] }) });
    expect(await missing.terminal.pair(wisePad)).toEqual(refusal("unavailable"));
    const failed = setup({
      connectBluetoothReader: async () => ({ error: CARD_TERMINAL_SDK.error.iosConnectFailed }),
    });
    expect(await failed.terminal.pair(wisePad)).toEqual(refusal("unavailable"));
  });

  it("refuses status before pairing, unpairs by disconnecting, and a second unpair succeeds", async () => {
    const { module, terminal } = setup();
    expect(await terminal.status()).toEqual(refusal("unavailable"));
    await terminal.pair(wisePad);
    expect(await terminal.unpair()).toEqual({ ok: true, data: undefined });
    expect(module.disconnectReader).toHaveBeenCalledTimes(1);
    expect(await terminal.unpair()).toEqual({ ok: true, data: undefined });
    expect(await terminal.status()).toEqual(refusal("unavailable"));
  });

  it("answers a pairing's id, provider and state only", async () => {
    const { terminal } = setup();
    const paired = await terminal.pair(wisePad);
    expect(paired.ok && Object.keys(paired.data).sort()).toEqual([
      "provider",
      "state",
      "terminalId",
    ]);
  });
});
