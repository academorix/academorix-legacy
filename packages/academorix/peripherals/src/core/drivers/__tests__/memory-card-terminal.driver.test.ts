import { describe, expect, it } from "vitest";

import { TerminalState } from "../../../contracts/enums/terminal-state.enum";
import { MemoryCardTerminalDriver } from "../memory-card-terminal.driver";

const PAIRING = { terminalId: "T-0042", provider: "memory", address: null };
const refused = { ok: false, error: { code: "unavailable", capability: "card_terminal" } };

describe("MemoryCardTerminalDriver", () => {
  it("pairs, reports and unpairs", async () => {
    const terminal = new MemoryCardTerminalDriver();
    expect(await terminal.status()).toEqual(refused);
    expect(await terminal.pair(PAIRING)).toEqual({
      ok: true,
      data: { terminalId: "T-0042", provider: "memory", state: TerminalState.Ready },
    });
    terminal.state = TerminalState.Busy;
    expect(await terminal.status()).toMatchObject({ ok: true, data: { state: "busy" } });
    expect(await terminal.unpair()).toEqual({ ok: true, data: undefined });
    expect(await terminal.status()).toEqual(refused);
  });

  it("refuses to pair an unreachable terminal", async () => {
    const terminal = new MemoryCardTerminalDriver();
    terminal.isReachable = false;
    expect(await terminal.pair(PAIRING)).toEqual(refused);
    expect(terminal.paired).toBeNull();
  });

  it("keeps the pairing's own fields only", async () => {
    const terminal = new MemoryCardTerminalDriver();
    const smuggled = { ...PAIRING, cardNumber: "4242424242424242" };
    await terminal.pair(smuggled);
    expect(terminal.paired).toEqual(PAIRING);
  });
});
