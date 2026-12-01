import { describe, expect, it } from "vitest";

import {
  CARD_TERMINAL_SDK,
  fakeCardTerminalModule,
} from "../../__tests__/card-terminal-sdk.fixture";
import { StandInServer } from "../../__tests__/stand-in-server.fixture";
import { prepareCardTerminal } from "../prepare-card-terminal.function";

/** Lets the token relay's promise settle. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("prepareCardTerminal", () => {
  it("answers null without a module", async () => {
    expect(await prepareCardTerminal(null, new StandInServer())).toBeNull();
  });

  it("sets the token relay once and answers each SDK request with a fresh token from our server", async () => {
    const module = fakeCardTerminalModule();
    const server = new StandInServer();
    expect(await prepareCardTerminal(module, server)).toBe(module);
    expect(await prepareCardTerminal(module, server)).toBe(module);
    expect(module.addListener).toHaveBeenCalledTimes(1);
    module.requestToken({ requestId: "r1" });
    module.requestToken({ requestId: "r2" });
    await settle();
    expect(module.resolveConnectionToken.mock.calls).toEqual([
      ["r1", "fake-pst-1"],
      ["r2", "fake-pst-2"],
    ]);
  });

  it("tells the SDK the fetch failed when the server refuses, never with the server's message or a stored token", async () => {
    const module = fakeCardTerminalModule();
    const server = new StandInServer();
    await prepareCardTerminal(module, server);
    server.isRefusingTokens = true;
    module.requestToken({ requestId: "r3" });
    await settle();
    expect(module.rejectConnectionToken).toHaveBeenCalledWith("r3", "connection_token_failed");
    expect(module.resolveConnectionToken).not.toHaveBeenCalled();
  });

  it("answers null when the SDK will not start (a build without Stripe Terminal) or initialise throws", async () => {
    const off = fakeCardTerminalModule({
      initialize: async () => ({ error: CARD_TERMINAL_SDK.error.offModule }),
    });
    expect(await prepareCardTerminal(off, new StandInServer())).toBeNull();
    const broken = fakeCardTerminalModule({
      initialize: async () => {
        throw new Error("SDK failed");
      },
    });
    expect(await prepareCardTerminal(broken, new StandInServer())).toBeNull();
  });
});
