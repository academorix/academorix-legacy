import { describe, expectTypeOf, it } from "vitest";

import type { MemoryReceiptPrinterDriver } from "../../../core/drivers/memory-receipt-printer.driver";
import type { OffReceiptPrinterDriver } from "../../../core/drivers/off-receipt-printer.driver";
import type { CapabilityResult } from "../../types/capability-result.type";
import type { DrawerPin } from "../../types/drawer-pin.type";
import type { PrintedReceipt } from "../../types/printed-receipt.type";
import type { Receipt } from "../../types/receipt.type";
import type { ReceiptPrinter } from "../receipt-printer.port";

describe("ReceiptPrinter", () => {
  it("types its calls, and its drivers implement it", () => {
    expectTypeOf<ReceiptPrinter["probe"]>().returns.toEqualTypeOf<Promise<CapabilityResult>>();
    expectTypeOf<ReceiptPrinter["print"]>().parameter(0).toEqualTypeOf<Receipt>();
    expectTypeOf<ReceiptPrinter["print"]>().returns.toEqualTypeOf<
      Promise<CapabilityResult<PrintedReceipt>>
    >();
    expectTypeOf<ReceiptPrinter["kickDrawer"]>().parameter(0).toEqualTypeOf<DrawerPin>();
    expectTypeOf<MemoryReceiptPrinterDriver>().toMatchTypeOf<ReceiptPrinter>();
    expectTypeOf<OffReceiptPrinterDriver>().toMatchTypeOf<ReceiptPrinter>();
  });
});
