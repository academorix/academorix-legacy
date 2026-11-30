import type { AdminSportRow } from "@academorix/api";
import { COMPETITION_FORMAT_LABEL, type SportKey } from "@academorix/domain";
import { ChevronRight } from "@gravity-ui/icons";
import { Button, Chip, Skeleton } from "@heroui/react";
import { useMemo } from "react";

import { SummaryTable, type SummaryColumn } from "@/components/platform/summary-table";
import { useT } from "@/components/i18n/i18n";

import { buildSportMapRows, words, type SportMapRow } from "./sports-map-model";
import { SportTag } from "./programme";
import { formatLabel } from "./sports-labels";
import { EnabledChip } from "./structure-kit";

/** Readable capability name; an unknown code reads as words, never the raw code. */
export const capabilityLabel = (t: ReturnType<typeof useT>, c: string) =>
  t.dynamic(`console.sportsSettings.cap.${c}`, words(c));

function ChipList({ items, empty }: { items: readonly string[]; empty: string }) {
  if (items.length === 0) return <span className="type-small text-muted">{empty}</span>;
  return (
    <ul className="flex flex-wrap gap-1">
      {items.map((x) => (
        <li key={x}>
          <Chip size="sm" variant="soft">
            <Chip.Label>{x}</Chip.Label>
          </Chip>
        </li>
      ))}
    </ul>
  );
}

/**
 * Settings → Sports → Map: every sport in the registry on one table, with what the academy
 * has switched on. Read from the registry by iterating it; the sport shows only as its tag.
 * A row opens the sport's detail (`onOpen`).
 */
export function SportsMap({
  sports,
  loading,
  onOpen,
}: {
  sports: readonly AdminSportRow[] | undefined;
  loading: boolean;
  onOpen: (key: SportKey) => void;
}) {
  const t = useT();
  const rows = useMemo(() => buildSportMapRows(sports), [sports]);

  const columns: readonly SummaryColumn<SportMapRow>[] = [
    {
      id: "sport",
      header: t("console.sportsMap.col.sport"),
      cell: (r) => <SportTag sportKey={r.sportKey} />,
    },
    {
      id: "scoring",
      header: t("console.sportsMap.col.scoring"),
      cell: (r) => t.dynamic(`console.sportsMap.scoring.${r.scoring}`, words(r.scoring)),
    },
    {
      id: "teamSize",
      header: t("console.sportsMap.col.teamSize"),
      align: "end",
      cell: (r) => r.teamSize ?? t("console.sportsMap.teamSizeVaries"),
    },
    {
      id: "formats",
      header: t("console.sportsMap.col.formats"),
      cell: (r) => (
        <ChipList
          items={r.formats.map((f) => formatLabel(t, f, COMPETITION_FORMAT_LABEL[f]))}
          empty="—"
        />
      ),
    },
    {
      id: "result",
      header: t("console.sportsMap.col.result"),
      cell: (r) => t.dynamic(`console.sportsMap.result.${r.result}`, words(r.result)),
    },
    {
      id: "features",
      header: t("console.sportsMap.col.features"),
      cell: (r) => (
        <ChipList
          items={r.capabilities.map((c) => capabilityLabel(t, c))}
          empty={t("console.sportsSettings.coreScheduling")}
        />
      ),
    },
    {
      id: "academy",
      header: t("console.sportsMap.col.academy"),
      cell: (r) =>
        r.enabled !== null ? (
          <span className="flex flex-col items-start gap-1">
            <EnabledChip enabled={r.enabled} />
            <span className="type-caption text-muted tabular-nums">
              {t("console.sportsSettings.counts", {
                enrolled: r.activeEnrollments ?? 0,
                teams: r.teamCount ?? 0,
              })}
            </span>
          </span>
        ) : loading ? (
          <Skeleton className="h-6 w-20" />
        ) : (
          <span className="type-small text-muted">—</span>
        ),
    },
    {
      id: "open",
      header: <span className="sr-only">{t("console.sportsMap.col.open")}</span>,
      cell: (r) => (
        <Button
          aria-label={t("console.sportsMap.openSport", { name: r.name })}
          className="max-sm:min-h-11"
          size="sm"
          variant="ghost"
          onPress={() => onOpen(r.sportKey)}
        >
          {t("console.sportsMap.open")}
          <ChevronRight aria-hidden className="size-3.5 rtl:-scale-x-100" />
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-3">
      <SummaryTable
        caption={t("console.sportsMap.caption")}
        columns={columns}
        getRowId={(r) => r.sportKey}
        minWidth={960}
        rows={rows}
      />
    </div>
  );
}
