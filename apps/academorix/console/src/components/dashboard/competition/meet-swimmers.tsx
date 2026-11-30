import type { FixtureDetail, FixtureRosterRow } from "@academorix/api";
import { CircleXmark } from "@gravity-ui/icons";
import { Chip } from "@heroui/react";

import { StatusChip } from "@/components/platform/status";
import { SummaryTable, type SummaryColumn } from "@/components/platform/summary-table";
import { useT } from "@/components/i18n/i18n";

/** Our swimmers by events: the entered time in each cell, a PB marked in words, DQ as a chip. */
export function MeetSwimmers({ f }: { f: FixtureDetail }) {
  const t = useT();
  const cellOf = (athleteId: string, eventKey: string) =>
    f.swims.find((s) => s.athleteId === athleteId && s.eventKey === eventKey);

  const columns: readonly SummaryColumn<FixtureRosterRow>[] = [
    {
      id: "swimmer",
      header: t("console.rest.competition.meet.swimmer"),
      cell: (r) => <span className="font-semibold">{r.name}</span>,
    },
    ...f.galaEvents.map((ev): SummaryColumn<FixtureRosterRow> => ({
      id: ev.key,
      header: ev.label,
      align: "end",
      cell: (r) => {
        const s = cellOf(r.athleteId, ev.key);
        if (!s) return <span className="text-muted">—</span>;
        if (s.timeS === null)
          return (
            <StatusChip
              icon={CircleXmark}
              label={t("console.rest.competition.meet.dq")}
              tone="danger"
            />
          );
        return (
          <span className="inline-flex items-center gap-1.5">
            {s.formatted}
            {s.pb ? (
              <Chip color="success" size="sm" variant="soft">
                <Chip.Label>{t("console.rest.competition.pb")}</Chip.Label>
              </Chip>
            ) : null}
          </span>
        );
      },
    })),
  ];

  if (f.roster.length === 0)
    return <p className="type-small text-muted">{t("console.rest.competition.meet.noSwimmers")}</p>;

  return (
    <SummaryTable
      caption={t("console.rest.competition.meet.swimmersOf", { name: f.roundLabel })}
      columns={columns}
      getRowId={(r) => r.athleteId}
      minWidth={420 + f.galaEvents.length * 90}
      rows={f.roster}
    />
  );
}
