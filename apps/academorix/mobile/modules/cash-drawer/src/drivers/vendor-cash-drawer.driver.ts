/**
 * Purpose: `VendorCashDrawerDriver`, the `CashDrawer` driver of the drawer on the built-in drawer port of a Sunmi or
 *          PAX Android terminal (`cashDrawer.driver` `sunmi` or `pax`): it opens the drawer through this folder's
 *          `DeskCashDrawer` Expo module, after the printer that drives the drawer reports ready.
 * Boundary: delivers only. Its zod config is the h1 `cashDrawerConfigSchema`; a config that fails it or a driver that
 *           is not one of the two families refuses every call. No module (iOS, web, a build that does not link the
 *           family), a status other than ready (checked before every pulse) or a rejected call resolves `unavailable`
 *           with capability `print` (a drawer opens through a printer), never a throw. A pulse is one-way. A drawer on
 *           an Epson or Star printer is the core `printer_kick` driver, not this one. Built only by the native provider,
 *           which `createPeripherals` calls only while the academy's drawer switch and the desk's are on.
 * Runtime: isomorphic (the module exists in an Android build only)
 * Governing contract: ACA-2792 wave h4 (vendor drivers `implements CashDrawer` with zod configs); ADR 0052 (rewritten
 *                     from Stackra native-cash-drawer `SunmiCashDrawerDriver`, `PaxCashDrawerDriver` and their
 *                     functions, see NOTICE).
 */
import {
  cashDrawerConfigSchema,
  PeripheralCapability,
  type CapabilityResult,
  type CashDrawer,
} from "@academorix/peripherals";
import { refuse } from "@academorix/peripherals/drivers";

import { CASH_DRAWER_VENDORS } from "../constants/cash-drawer-vendors.constant";
import type { CashDrawerNativeModule } from "../types/cash-drawer-native-module.type";
import type { CashDrawerVendor } from "../types/cash-drawer-vendor.type";

/** The refusal of every call no drawer can honour (a new value each time, so no caller shares one). */
const refused = () => refuse(PeripheralCapability.Print, "unavailable");

/** The family `config` names, or null. */
function vendorOf(config: unknown): CashDrawerVendor | null {
  const parsed = cashDrawerConfigSchema.safeParse(config);
  if (!parsed.success) return null;
  const { driver } = parsed.data;
  return driver === "sunmi" || driver === "pax" ? CASH_DRAWER_VENDORS[driver] : null;
}

/**
 * The cash drawer on a terminal's drawer port.
 *
 * @example
 * const drawer = new VendorCashDrawerDriver(devices.cashDrawer, cashDrawerModule);
 * await drawer.open(); // { ok: true, data: undefined } once the Sunmi printer reports ready
 */
export class VendorCashDrawerDriver implements CashDrawer {
  /** The family; null refuses every call. */
  private readonly vendor: CashDrawerVendor | null;

  /** The `DeskCashDrawer` module; null in a build without it. */
  private readonly module: CashDrawerNativeModule | null;

  /**
   * @param config - the desk's cash drawer settings (`deviceConfigsSchema`'s `cashDrawer`).
   * @param module - the `DeskCashDrawer` Expo module, or null.
   */
  constructor(config: unknown, module: CashDrawerNativeModule | null) {
    this.vendor = vendorOf(config);
    this.module = module;
  }

  /** Answers while the printer that drives the drawer reports ready. */
  async probe(): Promise<CapabilityResult> {
    const { vendor, module } = this;
    if (vendor === null || module === null) return refused();
    try {
      const status = await module.status(vendor.name);
      return vendor.printerReady.includes(status) ? { ok: true, data: undefined } : refused();
    } catch {
      return refused();
    }
  }

  /** Opens the drawer after the readiness check. */
  async open(): Promise<CapabilityResult> {
    const { vendor, module } = this;
    if (vendor === null || module === null) return refused();
    const ready = await this.probe();
    if (!ready.ok) return ready;
    try {
      await module.open(vendor.name);
      return { ok: true, data: undefined };
    } catch {
      return refused();
    }
  }
}
