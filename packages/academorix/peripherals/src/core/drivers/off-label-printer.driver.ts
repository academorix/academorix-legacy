/**
 * Purpose: `OffLabelPrinterDriver`, the `LabelPrinter` of a desk whose label printer is switched off, not available on
 *          this platform, or has no driver here yet: every call refuses with `unavailable` (capability `print`).
 * Boundary: no device is touched and nothing is kept.
 * Runtime: isomorphic
 * Governing contract: ACA-2792 (each device off by default).
 */
import { PeripheralCapability } from "../../contracts/enums/peripheral-capability.enum";
import type { LabelPrinter } from "../../contracts/ports/label-printer.port";
import type { CapabilityResult } from "../../contracts/types/capability-result.type";
import type { PrintedLabel } from "../../contracts/types/printed-label.type";
import { refuse } from "../functions/refuse.function";

/**
 * A label printer that is off.
 *
 * @example
 * await new OffLabelPrinterDriver().probe(); // { ok: false, error: { code: "unavailable", capability: "print" } }
 */
export class OffLabelPrinterDriver implements LabelPrinter {
  /** Refuses. */
  async probe(): Promise<CapabilityResult> {
    return refuse(PeripheralCapability.Print, "unavailable");
  }

  /** Refuses; the label is not kept. */
  async print(): Promise<CapabilityResult<PrintedLabel>> {
    return refuse(PeripheralCapability.Print, "unavailable");
  }
}
