import { describe, expectTypeOf, it } from "vitest";

import type { MemoryCardTerminalDriver } from "../../../core/drivers/memory-card-terminal.driver";
import type { OffCardTerminalDriver } from "../../../core/drivers/off-card-terminal.driver";
import type { CapabilityResult } from "../../types/capability-result.type";
import type { PairedTerminal } from "../../types/paired-terminal.type";
import type { TerminalPairing } from "../../types/terminal-pairing.type";
import type { CardTerminal } from "../card-terminal.port";

describe("CardTerminal", () => {
  it("types its calls with no card data, and its drivers implement it", () => {
    expectTypeOf<CardTerminal["pair"]>().parameter(0).toEqualTypeOf<TerminalPairing>();
    expectTypeOf<CardTerminal["pair"]>().returns.toEqualTypeOf<
      Promise<CapabilityResult<PairedTerminal>>
    >();
    expectTypeOf<CardTerminal["status"]>().returns.toEqualTypeOf<
      Promise<CapabilityResult<PairedTerminal>>
    >();
    expectTypeOf<keyof PairedTerminal>().toEqualTypeOf<"terminalId" | "provider" | "state">();
    expectTypeOf<keyof TerminalPairing>().toEqualTypeOf<"terminalId" | "provider" | "address">();
    expectTypeOf<MemoryCardTerminalDriver>().toMatchTypeOf<CardTerminal>();
    expectTypeOf<OffCardTerminalDriver>().toMatchTypeOf<CardTerminal>();
  });
});
