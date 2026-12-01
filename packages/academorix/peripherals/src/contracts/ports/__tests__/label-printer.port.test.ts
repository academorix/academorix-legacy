import { describe, expectTypeOf, it } from "vitest";

import type { MemoryLabelPrinterDriver } from "../../../core/drivers/memory-label-printer.driver";
import type { OffLabelPrinterDriver } from "../../../core/drivers/off-label-printer.driver";
import type { CapabilityResult } from "../../types/capability-result.type";
import type { Label } from "../../types/label.type";
import type { PrintedLabel } from "../../types/printed-label.type";
import type { LabelPrinter } from "../label-printer.port";

describe("LabelPrinter", () => {
  it("types its calls, and its drivers implement it", () => {
    expectTypeOf<LabelPrinter["probe"]>().returns.toEqualTypeOf<Promise<CapabilityResult>>();
    expectTypeOf<LabelPrinter["print"]>().parameter(0).toEqualTypeOf<Label>();
    expectTypeOf<LabelPrinter["print"]>().returns.toEqualTypeOf<
      Promise<CapabilityResult<PrintedLabel>>
    >();
    expectTypeOf<MemoryLabelPrinterDriver>().toMatchTypeOf<LabelPrinter>();
    expectTypeOf<OffLabelPrinterDriver>().toMatchTypeOf<LabelPrinter>();
  });
});
