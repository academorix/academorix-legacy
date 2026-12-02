/**
 * Purpose: proves `VendorCashDrawerDriver` for the Sunmi and PAX drawer ports: it opens the drawer through the module
 *          once the printer that drives it reports ready, and refuses with capability `print`, without a pulse, without
 *          the module, for a config that names no drawer port family, out of paper, on a fault and when the module
 *          rejects.
 * Boundary: test only; a recording stand-in module replays the vendors' documented status codes.
 * Runtime: node (vitest)
 * Governing contract: ACA-2792 wave h4 (driver tests with mocked native modules); ADR 0052 (the cases of Stackra's
 *                     drawer driver tests, see NOTICE).
 */
import { describe, expect, it } from "vitest";

import { CASH_DRAWER_STATUS, fakeCashDrawerModule } from "../../__tests__/cash-drawer-sdk.fixture";
import { VendorCashDrawerDriver } from "../vendor-cash-drawer.driver";

const REFUSED = { ok: false, error: { code: "unavailable", capability: "print" } };
const DONE = { ok: true, data: undefined };

/** The drawer port families. */
const FAMILIES: ReadonlyArray<"sunmi" | "pax"> = ["sunmi", "pax"];

describe("VendorCashDrawerDriver", () => {
  for (const vendor of FAMILIES) {
    const status = CASH_DRAWER_STATUS[vendor];
    const config = { enabled: true, driver: vendor, pin: 2 };

    it(`${vendor}: refuses without the module`, async () => {
      const drawer = new VendorCashDrawerDriver(config, null);
      expect(await drawer.probe()).toEqual(REFUSED);
      expect(await drawer.open()).toEqual(REFUSED);
    });

    it(`${vendor}: opens the drawer once on a ready printer`, async () => {
      const module = fakeCashDrawerModule(status.ready);
      const drawer = new VendorCashDrawerDriver(config, module);
      expect(await drawer.probe()).toEqual(DONE);
      expect(await drawer.open()).toEqual(DONE);
      expect(module.status).toHaveBeenCalledWith(vendor);
      expect(module.open).toHaveBeenCalledWith(vendor);
      expect(module.open).toHaveBeenCalledTimes(1);
    });

    it(`${vendor}: refuses without a pulse out of paper and on a fault`, async () => {
      for (const code of [status.outOfPaper, status.fault]) {
        const module = fakeCashDrawerModule(code);
        expect(await new VendorCashDrawerDriver(config, module).open()).toEqual(REFUSED);
        expect(module.open).not.toHaveBeenCalled();
      }
    });

    it(`${vendor}: refuses when the module rejects`, async () => {
      const module = fakeCashDrawerModule(status.ready);
      module.open.mockRejectedValueOnce(new Error("no drawer port"));
      expect(await new VendorCashDrawerDriver(config, module).open()).toEqual(REFUSED);
      module.status.mockRejectedValueOnce(new Error("service unbound"));
      expect(await new VendorCashDrawerDriver(config, module).probe()).toEqual(REFUSED);
    });
  }

  it("refuses a config that names no drawer port family, or fails its schema, without calling the module", async () => {
    const module = fakeCashDrawerModule(CASH_DRAWER_STATUS.sunmi.ready);
    for (const bad of [
      { enabled: true, driver: "printer_kick", pin: 2 },
      { enabled: true, driver: "memory" },
      { enabled: true, driver: "sunmi", pin: 3 },
      { enabled: true, driver: "sunmi", key: "x" },
      undefined,
    ]) {
      const drawer = new VendorCashDrawerDriver(bad, module);
      expect(await drawer.probe()).toEqual(REFUSED);
      expect(await drawer.open()).toEqual(REFUSED);
    }
    expect(module.status).not.toHaveBeenCalled();
    expect(module.open).not.toHaveBeenCalled();
  });
});
