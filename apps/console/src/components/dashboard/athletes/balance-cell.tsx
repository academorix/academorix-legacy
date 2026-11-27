import type { AdminAthleteRow } from "@academorix/api";
import type { Translate } from "@academorix/i18n";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import { boundMoneyLocaleTag, currencyExponent, formatMoney } from "@academorix/domain";

/** One character at the table's 14 px, a little over the font's `1ch`, so no script runs short. */
const CHAR_WIDTH = 8;
/** The cell's padding, both sides. */
const CELL_PADDING = 32;

/**
 * The widest amount the column is sized for: six integer digits in the currency's own minor digits
 * ("AED 888,888.88", "KWD 888,888.888"; "AED 8,88,888.88" in Hindi, "‏888,888.88 د.إ.‏" in Arabic), 8
 * being the widest figure in most faces. Formatted by `formatMoney` in the locale, so the grouping,
 * the symbol and the digits are the person's. The list passes the academy's own currency.
 */
export function balanceAmountSample(
  locale: string = boundMoneyLocaleTag(),
  currency = "AED",
): string {
  // Every digit an 8: six before the point, then the currency's own minor digits.
  const amountMinor = Number("8".repeat(6 + currencyExponent(currency)));
  return formatMoney({ amountMinor, currency }, locale);
}

/** A string's width on one line at the table's 14 px, with the cell padding; marks take no room. */
const oneLine = (s: string): number =>
  [...s.replace(/\p{Cf}/gu, "")].length * CHAR_WIDTH + CELL_PADDING;

/**
 * The Balance column's minimum width in the active locale: its zero wording ("Nothing owed",
 * "Nada pendiente de pago") or the widest amount formatted in that locale (`balanceAmountSample`),
 * whichever is longer, on one line. Grouped mode fixes every column at its minimum
 * (crud/resource-table), so a width sized for English alone clipped the longer locales and Hindi's
 * lakh grouping; this is sized from the strings the person reads (owner screenshot, 27 Nov), in the
 * academy's currency (`currency`, from the tenant: a three-decimal one is a digit wider).
 */
export function balanceMinWidth(
  zeroLabel: string,
  locale: string = boundMoneyLocaleTag(),
  currency = "AED",
): number {
  return Math.max(oneLine(balanceAmountSample(locale, currency)), oneLine(zeroLabel));
}

/**
 * The athletes list's Balance cell: the amount owed (tabular figures), or the Money screens' own
 * zero wording ("Nothing owed", as in Families and Memberships), muted. Both stay on one line.
 */
export function BalanceCell({
  balance,
  t,
}: {
  balance: AdminAthleteRow["balance"];
  t: Translate<AcademorixMessageKey>;
}) {
  return balance ? (
    <span className="type-data whitespace-nowrap tabular-nums">{formatMoney(balance)}</span>
  ) : (
    <span className="whitespace-nowrap text-muted">
      {t("console.athletes.families.nothingOwed")}
    </span>
  );
}
