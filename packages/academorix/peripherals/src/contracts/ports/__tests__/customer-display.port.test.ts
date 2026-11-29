import { describe, expectTypeOf, it } from "vitest";

import type { MemoryCustomerDisplayDriver } from "../../../core/drivers/memory-customer-display.driver";
import type { OffCustomerDisplayDriver } from "../../../core/drivers/off-customer-display.driver";
import type { CapabilityResult } from "../../types/capability-result.type";
import type { CustomerDisplayView } from "../../types/customer-display-view.type";
import type { MinorMoney } from "../../types/minor-money.type";
import type { CustomerDisplay } from "../customer-display.port";

describe("CustomerDisplay", () => {
  it("types its calls with money in minor units, and its drivers implement it", () => {
    expectTypeOf<CustomerDisplay["show"]>().parameter(0).toEqualTypeOf<CustomerDisplayView>();
    expectTypeOf<CustomerDisplay["clear"]>().returns.toEqualTypeOf<Promise<CapabilityResult>>();
    expectTypeOf<CustomerDisplayView["total"]>().toEqualTypeOf<MinorMoney | null>();
    expectTypeOf<MinorMoney["amountMinor"]>().toEqualTypeOf<number>();
    expectTypeOf<MemoryCustomerDisplayDriver>().toMatchTypeOf<CustomerDisplay>();
    expectTypeOf<OffCustomerDisplayDriver>().toMatchTypeOf<CustomerDisplay>();
  });
});
