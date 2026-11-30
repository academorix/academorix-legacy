/**
 * Prices as the pricing boards print them (LandPricingCurrencies): the currency's code and every
 * decimal it is charged in ("AED 249.00", "KWD 21.000", "USD 70.00"), from integer minor units.
 *
 * The implementation is the landing's ONE money function (`src/constants/marketing/prices/money.constant.ts`); this
 * module keeps the components' import path.
 */
export { formatAmount, formatPrice } from "../../../../constants/marketing/prices/money.constant";
