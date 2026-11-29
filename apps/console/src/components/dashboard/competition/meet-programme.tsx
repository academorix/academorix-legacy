import type { FixtureDetail } from "@academorix/api";
import { Chip } from "@heroui/react";
import { clsx } from "clsx";

import { SummaryTable, type SummaryColumn } from "@/components/platform/summary-table";
import { useT } from "@/components/i18n/i18n";
import { TruncatedName } from "./fixtures-kit";

type Placing = FixtureDetail["swims"][number];

/**
 * An event's placings, best first, as a read-only table: place, swimmer, club (when `clubs` is
 * given), time, points, PB. Ours (a swimmer of the academy) are bold and tagged "Ours" (a word,
 * never colour alone).
 */
export function EventPlacings({
  caption,
  placings,
  clubs,
}: {
  /** The table's accessible name ("Placings, 50 m free"). */
  caption: string;
  placings: readonly Placing[];
  /** Entry id → club name; the club column shows only when it is given. */
  clubs?: ReadonlyMap<string, string>;
}) {
  const t = useT();
  const sorted = [...placings].sort((a, b) => (a.place ?? 99) - (b.place ?? 99));
  const columns: readonly SummaryColumn<Placing>[] = [
    {
      id: "place",
      header: t("console.rest.competition.meet.col.place"),
      cell: (p) => p.place ?? "—",
    },
    {
      id: "swimmer",
      header: t("console.rest.competition.meet.swimmer"),
      cell: (p) => (
        <span className={clsx("flex min-w-0 items-center gap-2", p.athleteId && "font-semibold")}>
          <TruncatedName className="max-w-48" name={p.swimmerName} />
          {p.athleteId ? (
            <Chip className="shrink-0" size="sm" variant="secondary">
              <Chip.Label>{t("console.rest.competition.meet.ours")}</Chip.Label>
            </Chip>
          ) : null}
        </span>
      ),
    },
    ...(clubs
      ? [
          {
            id: "club",
            header: t("console.rest.competition.meet.col.club"),
            cell: (p: Placing) => {
              const club = clubs.get(p.entryId);
              return club ? <TruncatedName className="max-w-40 text-muted" name={club} /> : "—";
            },
          },
        ]
      : []),
    {
      id: "time",
      header: t("console.rest.competition.meet.col.time"),
      align: "end",
      cell: (p) => (p.timeS === null ? t("console.rest.competition.meet.dq") : p.formatted),
    },
    {
      id: "points",
      header: t("console.rest.competition.col.points"),
      align: "end",
      cell: (p) => p.points,
    },
    {
      id: "pb",
      header: t("console.rest.competition.pb"),
      cell: (p) =>
        p.pb ? (
          <Chip color="success" size="sm" variant="soft">
            <Chip.Label>{t("console.rest.competition.pb")}</Chip.Label>
          </Chip>
        ) : (
          <span className="text-muted">—</span>
        ),
    },
  ];
  return (
    <SummaryTable
      caption={caption}
      columns={columns}
      getRowId={(p, i) => `${p.eventKey}:${p.entryId}:${p.athleteId ?? ""}:${i}`}
      minWidth={clubs ? 520 : 440}
      rows={sorted}
    />
  );
}

/**
 * The meet's programme: one block per event with its placings (place, swimmer, club, time,
 * points, PB). An event with no times yet says so instead of drawing an empty table.
 */
export function MeetProgramme({
  f,
  clubs,
}: {
  f: FixtureDetail;
  clubs?: ReadonlyMap<string, string>;
}) {
  const t = useT();
  return (
    <div className="space-y-4">
      {f.galaEvents.map((ev) => {
        const placings = f.swims.filter((s) => s.eventKey === ev.key);
        return (
          <section key={ev.key} aria-label={ev.label} className="space-y-1.5">
            <h3 className="type-label text-muted">{ev.label}</h3>
            {placings.length ? (
              <EventPlacings
                caption={t("console.rest.competition.meet.placingsOf", { event: ev.label })}
                clubs={clubs}
                placings={placings}
              />
            ) : (
              <p className="type-small text-muted">{t("console.rest.competition.meet.noTimes")}</p>
            )}
          </section>
        );
      })}
    </div>
  );
}
