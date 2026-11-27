import type { AdminAthleteRow } from "@academorix/api";
import type { Translate } from "@academorix/i18n";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import { formatMoney } from "@academorix/domain";

/**
 * Wide enough for "Nothing owed" or "AED 12,345.00" on one line at the table's 14 px, with the
 * cell padding. The column never squeezes the words onto two lines (owner screenshot, 27 Nov).
 */
export const BALANCE_MIN_WIDTH = 136;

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
