// Academorix file contract:
// Purpose: the refusal a failed printer send becomes: `permission_denied` when the system refused access (`EACCES`,
//          `EPERM`), `unavailable` for everything else (no answer, a timeout, no such device, not a printer device).
// Boundary: pure; reads only the error's `code`, never its message (which may name an address).
// Runtime: Electron main process.
// Governing contract: Stackra EscposReceiptPrinterDriver / ZplLabelPrinterDriver `send` (see apps/desktop/NOTICE);
//                     @academorix/peripherals (a refusal is a value, never a throw).

import { PeripheralCapability, type CapabilityRefusal } from "@academorix/peripherals";
import { refuse } from "@academorix/peripherals/drivers";

/**
 * The print refusal of `error`.
 *
 * @example
 * printerRefusal(Object.assign(new Error("x"), { code: "EACCES" })); // { ok: false, error: { code: "permission_denied", capability: "print" } }
 */
export function printerRefusal(error: unknown): {
  readonly ok: false;
  readonly error: CapabilityRefusal;
} {
  const code: unknown =
    typeof error === "object" && error !== null ? Reflect.get(error, "code") : undefined;
  return refuse(
    PeripheralCapability.Print,
    code === "EACCES" || code === "EPERM" ? "permission_denied" : "unavailable",
  );
}
