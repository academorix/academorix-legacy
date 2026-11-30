/**
 * Purpose: `CASH_DRAWER_STATUS` and `fakeCashDrawerModule`, the recorded vendor SDK answers the drawer tests replay for
 *          each family (the printer that drives the drawer ready, out of paper, a fault) and a recording stand-in
 *          `DeskCashDrawer` module that answers one of them.
 * Boundary: test only. The codes are transcribed from the vendors' public SDK documents (Sunmi `updatePrinterState()`,
 *           PAX NeptuneLite `IPrinter.getStatus()`), never recorded from a device. Every call's arguments are kept.
 * Runtime: node (vitest)
 * Governing contract: ACA-2792 wave h4 (driver tests with mocked native modules); ADR 0052 (copied from Stackra
 *                     native-cash-drawer `src/core/__tests__/cash-drawer-sdk.fixture.ts`, see NOTICE).
 */
import { vi, type Mock } from "vitest";

import type { CashDrawerNativeModule } from "../types/cash-drawer-native-module.type";

/** The stand-in module: each method as a recording mock. */
export type FakeCashDrawerModule = {
  readonly [K in keyof CashDrawerNativeModule]: Mock<CashDrawerNativeModule[K]>;
};

/** Each family's printer statuses; `fault` is Sunmi 505 no printer, PAX 4 malfunction. */
export const CASH_DRAWER_STATUS = Object.freeze({
  sunmi: Object.freeze({ ready: 1, outOfPaper: 4, fault: 505 }),
  pax: Object.freeze({ ready: 0, outOfPaper: 2, fault: 4 }),
});

/**
 * A stand-in `DeskCashDrawer` module whose drawer's printer answers `status`.
 *
 * @example
 * const module = fakeCashDrawerModule(CASH_DRAWER_STATUS.sunmi.ready);
 */
export function fakeCashDrawerModule(status: number): FakeCashDrawerModule {
  return {
    status: vi.fn<CashDrawerNativeModule["status"]>(async () => status),
    open: vi.fn<CashDrawerNativeModule["open"]>(async () => undefined),
  };
}
