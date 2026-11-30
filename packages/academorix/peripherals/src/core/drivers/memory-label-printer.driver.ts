/**
 * Purpose: `MemoryLabelPrinterDriver`, the `LabelPrinter` driver that prints into memory: the driver of tests and of
 *          local development (`memory` platform only).
 * Boundary: no device is touched. `printed` records each job in order, in memory only; a test sets `isPresent = false`
 *           to see the refusal a missing printer gives.
 * Runtime: isomorphic
 * Governing contract: ACA-2792; ADR 0052 (copied from Stackra `core/drivers/memory-label-printer.driver.ts`, now
 *                     `implements LabelPrinter`, see NOTICE).
 */
import { PeripheralCapability } from "../../contracts/enums/peripheral-capability.enum";
import type { LabelPrinter } from "../../contracts/ports/label-printer.port";
import type { CapabilityResult } from "../../contracts/types/capability-result.type";
import type { Label } from "../../contracts/types/label.type";
import type { PrintedLabel } from "../../contracts/types/printed-label.type";
import { refuse } from "../functions/refuse.function";

/**
 * A label printer in memory.
 *
 * @example
 * const labels = new MemoryLabelPrinterDriver();
 * await labels.print({ jobId: "job_1", copies: 1, format: LabelFormat.Zpl, zpl: "^XA^XZ" });
 * labels.printed; // [the label]
 */
export class MemoryLabelPrinterDriver implements LabelPrinter {
  /** Every label printed, in order. */
  readonly printed: Label[] = [];

  /** Whether the printer answers; false makes every call refuse with `unavailable`. */
  isPresent = true;

  /** Answers while present. */
  async probe(): Promise<CapabilityResult> {
    if (!this.isPresent) return refuse(PeripheralCapability.Print, "unavailable");
    return { ok: true, data: undefined };
  }

  /** Records the label. */
  async print(label: Label): Promise<CapabilityResult<PrintedLabel>> {
    if (!this.isPresent) return refuse(PeripheralCapability.Print, "unavailable");
    this.printed.push(label);
    return { ok: true, data: { printer: "memory", jobId: label.jobId } };
  }
}
