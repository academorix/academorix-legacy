/**
 * Purpose: the `LabelPrinter` port: the desk's label printer (kit labels, badges, pickup and lost-property tags). It
 *          prints a ZPL or raster label and answers a probe, each as a `CapabilityResult` that refuses with capability
 *          `print` when no printer answers.
 * Boundary: an interface; a driver `implements LabelPrinter` with a zod device config. Which printers are certified is
 *           data, not code (none is certified yet, STA-739).
 * Runtime: isomorphic
 * Governing contract: ACA-2792; ADR 0052 (copied from Stackra `contracts/ports/label-printer.port.ts`, see NOTICE).
 */
import type { CapabilityResult } from "../types/capability-result.type";
import type { Label } from "../types/label.type";
import type { PrintedLabel } from "../types/printed-label.type";

/**
 * The label printer.
 *
 * @example
 * const printed = await peripherals.labelPrinter.print({ jobId, copies: 2, format: LabelFormat.Zpl, zpl });
 * if (!printed.ok) toast.warning(t(`peripherals.refusal.${printed.error.code}`));
 */
export interface LabelPrinter {
  /** Whether a printer answers now. */
  probe(): Promise<CapabilityResult>;

  /** Prints `label.copies` copies of the label. */
  print(label: Label): Promise<CapabilityResult<PrintedLabel>>;
}
