import { describe, expect, it } from "vitest";

import { OffCardTerminalDriver } from "../off-card-terminal.driver";

describe("OffCardTerminalDriver", () => {
  it("refuses to pair or report, and unpairs as there is nothing paired", async () => {
    const terminal = new OffCardTerminalDriver();
    const refused = { ok: false, error: { code: "unavailable", capability: "card_terminal" } };
    expect(await terminal.pair()).toEqual(refused);
    expect(await terminal.status()).toEqual(refused);
    expect(await terminal.unpair()).toEqual({ ok: true, data: undefined });
  });
});
