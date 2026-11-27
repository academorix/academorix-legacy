import type { AdminAthleteRow } from "@academorix/api";
import type { Translate } from "@academorix/i18n";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import { formatMoney } from "@academorix/domain";

/** "AED 12,345.00" on one line at the table's 14 px, with the cell padding: the floor. */
const AMOUNT_WIDTH = 136;
/** One character at the table's 14 px, a little over the font's `1ch`, so no script runs short. */
const CHAR_WIDTH = 8;
/** The cell's padding, both sides. */
const CELL_PADDING = 32;

/**
 * The Balance column's minimum width in the active locale: its zero wording ("Nothing owed",
 * "Nada pendiente de pago") or "AED 12,345.00", whichever is longer, on one line. Grouped mode fixes
 * every column at its minimum (crud/resource-table), so a width sized for English alone clipped the
 * longer locales; this is sized from the string the person reads (owner screenshot, 27 Nov).
 */
export function balanceMinWidth(zeroLabel: string): number {
  return Math.max(AMOUNT_WIDTH, [...zeroLabel].length * CHAR_WIDTH + CELL_PADDING);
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
