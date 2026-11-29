import { portContractCases } from "@academorix/peripherals/testing";
import { describe, expect, it } from "vitest";

import {
  CARD_TERMINAL_SDK,
  fakeCardTerminalModule,
} from "../../__tests__/card-terminal-sdk.fixture";
import { StandInPermissions, StandInServer } from "../../__tests__/stand-in-server.fixture";
import { StripeTerminalCardPaymentDriver } from "../stripe-terminal-card-payment.driver";

const CONFIG = { enabled: true, driver: "stripe_terminal" };
const REQUEST = { orderId: "ord_0042", amount: { amountMinor: 50_000, currency: "AED" } };
const refusal = (code: "unavailable" | "permission_denied") => ({
  ok: false,
  error: { code, capability: "card_terminal" },
});

function setup(answers = {}, connected = true) {
  const module = fakeCardTerminalModule(answers);
  if (connected) module.setConnected(CARD_TERMINAL_SDK.reader.iosTapToPay);
  const server = new StandInServer();
  const permissions = new StandInPermissions();
  const payments = new StripeTerminalCardPaymentDriver(CONFIG, module, server, permissions);
  return { module, server, permissions, payments };
}

describe("StripeTerminalCardPaymentDriver (the shared port test, over a stand-in module)", () => {
  const cases = portContractCases({
    cardPayment: {
      make: () => setup().payments,
      makeAbsent: () =>
        new StripeTerminalCardPaymentDriver(
          CONFIG,
          null,
          new StandInServer(),
          new StandInPermissions(),
        ),
    },
  });
  it.each(cases)("$name", async ({ run }) => {
    await expect(run()).resolves.toBeUndefined();
  });
});

describe("StripeTerminalCardPaymentDriver", () => {
  it("starts the order's payment on our server and collects it with the client secret, answering no card field", async () => {
    const { module, server, payments } = setup();
    const taken = await payments.collect(REQUEST);
    expect(taken).toEqual({
      ok: true,
      data: { paymentId: "pi_standin_1", amount: REQUEST.amount, outcome: "succeeded" },
    });
    expect(server.started).toEqual(["ord_0042"]);
    expect(module.collectAndConfirm).toHaveBeenCalledWith("fake-client-secret-1");
    // The client secret goes to the SDK only: never in the answer.
    expect(JSON.stringify(taken)).not.toContain("fake-client-secret");
  });

  it("touches no card when the server's amount differs from the one the desk shows", async () => {
    const { module, server, payments } = setup();
    server.amountDue = { amountMinor: 45_000, currency: "AED" };
    expect(await payments.collect(REQUEST)).toEqual({
      ok: true,
      data: {
        paymentId: "pi_standin_1",
        amount: { amountMinor: 45_000, currency: "AED" },
        outcome: "amount_changed",
      },
    });
    expect(module.collectAndConfirm).not.toHaveBeenCalled();
  });

  it("answers declined and canceled from the SDK, and refuses an answer that says nothing about the card", async () => {
    const declined = setup({
      collectAndConfirm: async () => ({ error: CARD_TERMINAL_SDK.error.iosDeclined }),
    });
    expect(await declined.payments.collect(REQUEST)).toMatchObject({
      ok: true,
      data: { outcome: "declined" },
    });
    const canceled = setup({
      collectAndConfirm: async () => ({ error: CARD_TERMINAL_SDK.error.androidCanceled }),
    });
    expect(await canceled.payments.collect(REQUEST)).toMatchObject({
      ok: true,
      data: { outcome: "canceled" },
    });
    const dropped = setup({
      collectAndConfirm: async () => ({ error: CARD_TERMINAL_SDK.error.iosNotConnected }),
    });
    expect(await dropped.payments.collect(REQUEST)).toEqual(refusal("unavailable"));
    const processing = setup({
      collectAndConfirm: async () => ({ paymentIntent: { id: "pi_x", status: "requiresCapture" } }),
    });
    expect(await processing.payments.collect(REQUEST)).toMatchObject({
      ok: true,
      data: { outcome: "processing", paymentId: "pi_standin_1" },
    });
  });

  it("refuses without a connected reader, when the server refuses, or for a malformed request, and starts nothing", async () => {
    const notConnected = setup({}, false);
    expect(await notConnected.payments.collect(REQUEST)).toEqual(refusal("unavailable"));
    expect(notConnected.server.started).toEqual([]);
    const refused = setup();
    refused.server.isRefusingPayments = true;
    expect(await refused.payments.collect(REQUEST)).toEqual(refusal("unavailable"));
    expect(refused.module.collectAndConfirm).not.toHaveBeenCalled();
    const { payments, server } = setup();
    expect(await payments.collect({ ...REQUEST, orderId: "ord 1; drop" })).toEqual(
      refusal("unavailable"),
    );
    expect(
      await payments.collect({ ...REQUEST, amount: { amountMinor: 1.5, currency: "AED" } }),
    ).toEqual(refusal("unavailable"));
    expect(server.started).toEqual([]);
  });

  it("refuses everything for another driver or without the module", async () => {
    const other = new StripeTerminalCardPaymentDriver(
      { enabled: true, driver: "memory" },
      fakeCardTerminalModule(),
      new StandInServer(),
      new StandInPermissions(),
    );
    expect(await other.supportsTapToPay()).toEqual(refusal("unavailable"));
    expect(await other.connectTapToPay()).toEqual(refusal("unavailable"));
    expect(await other.collect(REQUEST)).toEqual(refusal("unavailable"));
  });

  it("tells Tap to Pay support as the SDK answers, and connects after the location permission", async () => {
    const unsupported = setup({
      supportsTapToPay: async () => ({
        supported: false,
        error: { code: "tapToPayUnsupportedDevice" },
      }),
    });
    expect(await unsupported.payments.supportsTapToPay()).toEqual({ ok: true, data: false });
    const { payments, permissions, module } = setup();
    expect(await payments.supportsTapToPay()).toEqual({ ok: true, data: true });
    permissions.answers.location = "denied";
    expect(await payments.connectTapToPay()).toEqual(refusal("permission_denied"));
    expect(module.connectTapToPay).not.toHaveBeenCalled();
    permissions.answers.location = "granted";
    expect(await payments.connectTapToPay()).toEqual({
      ok: true,
      data: { terminalId: "tap_to_pay", provider: "stripe_terminal", state: "ready" },
    });
  });

  it("cancels a running collect through the SDK and succeeds when none runs", async () => {
    let release: () => void = () => undefined;
    const { module, payments } = setup({
      collectAndConfirm: () =>
        new Promise((resolve) => {
          release = () => resolve({ error: CARD_TERMINAL_SDK.error.androidCanceled });
        }),
    });
    expect(await payments.cancel()).toEqual({ ok: true, data: undefined });
    expect(module.cancelCollect).not.toHaveBeenCalled();
    const collecting = payments.collect(REQUEST);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(await payments.cancel()).toEqual({ ok: true, data: undefined });
    expect(module.cancelCollect).toHaveBeenCalledTimes(1);
    release();
    expect(await collecting).toMatchObject({ ok: true, data: { outcome: "canceled" } });
  });
});
