import type { AdminAthleteRow } from "@academorix/api";
import type { SportKey } from "@academorix/domain";
import { formatMoney } from "@academorix/domain";
import type { Translate } from "@academorix/i18n";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import { TriangleExclamation } from "@gravity-ui/icons";

import { StatusChip } from "@/components/platform/status";

import { eventKindLabel, formatDateTime } from "../format";

/*
 * The athletes list's "Next session" column and "N days late" chip (ACA-2678). Both come from the
 * server's row (`nextSession`, `feeLate`): nothing is computed or permitted here, so a reader the
 * server did not allow to see family money simply gets no chip. The kind word is the sport's own
 * (`eventKindLabel`, from the terminology registry), never a sport branch; money is integer minor
 * units through `formatMoney`; the late state is an icon and a word in the warning tone, never
 * colour alone.
 */

type T = Translate<AcademorixMessageKey>;
type FeeLate = NonNullable<AdminAthleteRow["feeLate"]>;

/** The two lines of a next session: when it starts, and the sport's word for it beside the team. */
export function nextSessionLines(
  row: Pick<AdminAthleteRow, "nextSession" | "teams" | "sports">,
  t: T,
): { when: string; what: string; title: string } | null {
  const n = row.nextSession;
  if (!n) return null;
  const sportKey: SportKey =
    row.teams.find((x) => x.name === n.teamName)?.sportKey ?? row.sports[0] ?? "generic";
  return {
    when: formatDateTime(n.startsAt),
    what: [eventKindLabel(n.kind, sportKey, undefined, (k) => t(k)), n.teamName]
      .filter(Boolean)
      .join(" · "),
    title: n.title,
  };
}

/** The "Next session" cell: the start, then the kind and team, muted; a dash-word when none. */
export function NextSessionCell({
  row,
  t,
}: {
  row: Pick<AdminAthleteRow, "nextSession" | "teams" | "sports">;
  t: T;
}) {
  const lines = nextSessionLines(row, t);
  if (!lines)
    return <span className="text-muted">{t("console.athletes.list.nextSessionNone")}</span>;
  return (
    <span className="type-small block min-w-0" title={lines.title}>
      <span className="block whitespace-nowrap tabular-nums">{lines.when}</span>
      <span className="block truncate text-muted">{lines.what}</span>
    </span>
  );
}

/** The warning chip: a triangle and "12 days late". */
export function LateFeeChip({ late, t }: { late: FeeLate; t: T }) {
  return (
    <StatusChip
      icon={TriangleExclamation}
      label={t("console.athletes.list.daysLate", { count: late.daysLate })}
      tone="warning"
    />
  );
}

/** The chip with the late total under it: what the Fees column shows for a family that is late. */
export function LateFeeCell({ late, t }: { late: FeeLate; t: T }) {
  return (
    <span className="flex flex-col items-end gap-1">
      <LateFeeChip late={late} t={t} />
      <span className="type-small type-data whitespace-nowrap tabular-nums text-muted">
        {t("console.athletes.list.amountOverdue", { amount: formatMoney(late.amount) })}
      </span>
    </span>
  );
}

/** The Fees column's CSV / sort text: the late words and total, or the balance owed, or nothing. */
export function feesText(row: Pick<AdminAthleteRow, "feeLate" | "balance">, t: T): string {
  if (row.feeLate)
    return `${t("console.athletes.list.daysLate", { count: row.feeLate.daysLate })} — ${formatMoney(row.feeLate.amount)}`;
  return row.balance ? formatMoney(row.balance) : "";
}
