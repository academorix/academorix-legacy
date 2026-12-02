import type { CompetitionDetail, StandingRowView } from "@academorix/api";
import { sport } from "@academorix/domain";
import { Chip } from "@heroui/react";

import { SummaryTable, type SummaryColumn } from "@/components/platform/summary-table";
import { useT } from "@/components/i18n/i18n";

/**
 * A meet's team points: one row per entry, ranked by the server (already worked out with the
 * sport's placing points), with the placing-points rule above the table.
 */
export function MeetTeamPoints({ d }: { d: CompetitionDetail }) {
  const t = useT();
  const rows = d.standings ?? [];
  const placing = sport(d.competition.sportKey).competition.placingPoints;

  const columns: readonly SummaryColumn<StandingRowView>[] = [
    {
      id: "pos",
      header: "#",
      cell: (r) => (
        <>
          {r.position}
          {r.tied ? "=" : ""}
        </>
      ),
    },
    {
      id: "team",
      header: t("console.rest.competition.col.team"),
      cell: (r) => (
        <span className={r.ours ? "font-semibold" : r.withdrawn ? "text-muted" : undefined}>
          {r.name}
          {r.withdrawn ? ` · ${t("console.rest.competition.withdrawn")}` : null}
          {r.ours ? (
            <Chip className="ms-2" color="accent" size="sm" variant="soft">
              <Chip.Label>{t("console.rest.competition.ourTeam")}</Chip.Label>
            </Chip>
          ) : null}
        </span>
      ),
    },
    {
      id: "swims",
      header: t("console.rest.competition.col.swims"),
      align: "end",
      cell: (r) => r.played,
    },
    {
      id: "wins",
      header: t("console.rest.competition.col.wins"),
      align: "end",
      cell: (r) => r.firstPlaces,
    },
    {
      id: "pts",
      header: t("console.rest.competition.col.points"),
      align: "end",
      cell: (r) => <span className="font-semibold">{r.points}</span>,
    },
  ];

  return (
    <div className="space-y-3">
      {placing.length ? (
        <p className="type-small text-muted">
          {t("console.rest.competition.meet.placingRule", {
            points: placing.join(" · "),
          })}
        </p>
      ) : null}
      {rows.length ? (
        <SummaryTable
          caption={t("console.rest.competition.meet.teamPointsOf", { name: d.competition.name })}
          columns={columns}
          getRowId={(r) => r.entryId}
          minWidth={420}
          rows={rows}
        />
      ) : (
        <p className="type-small text-muted">{t("console.rest.competition.meet.noPoints")}</p>
      )}
    </div>
  );
}
