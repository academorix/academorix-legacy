import { describe, expectTypeOf, it } from "vitest";

import type { MemoryCashDrawerDriver } from "../../../core/drivers/memory-cash-drawer.driver";
import type { OffCashDrawerDriver } from "../../../core/drivers/off-cash-drawer.driver";
import type { PrinterKickCashDrawerDriver } from "../../../core/drivers/printer-kick-cash-drawer.driver";
import type { CapabilityResult } from "../../types/capability-result.type";
import type { CashDrawer } from "../cash-drawer.port";

describe("CashDrawer", () => {
  it("types its calls, and its drivers implement it", () => {
    expectTypeOf<CashDrawer["probe"]>().returns.toEqualTypeOf<Promise<CapabilityResult>>();
    expectTypeOf<CashDrawer["open"]>().returns.toEqualTypeOf<Promise<CapabilityResult>>();
    expectTypeOf<MemoryCashDrawerDriver>().toMatchTypeOf<CashDrawer>();
    expectTypeOf<OffCashDrawerDriver>().toMatchTypeOf<CashDrawer>();
    expectTypeOf<PrinterKickCashDrawerDriver>().toMatchTypeOf<CashDrawer>();
  });
});
