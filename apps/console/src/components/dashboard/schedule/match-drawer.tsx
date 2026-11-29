import { EmptyState } from "@/components/platform/empty-state";
import type { Id } from "@academorix/domain";
import { Button } from "@heroui/react";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router";

import { useT } from "@/components/i18n/i18n";
import { useAcademyDefaults } from "@/hooks/use-academy-defaults";

import { DrawerFacts, OverlaySheet } from "../drawer";
import { formatShortDate, formatTime } from "../format";
import { ErrorNote, DetailSkeleton } from "../ui";
import { useBoard } from "./data";
import type { MatchRow } from "./matches-view";
import { ChangeDialog, type PendingChange } from "./move-dialog";
import { SessionPanel } from "./session-panel";
import { formatClock, formatDay } from "./time";

/*
 * A match row's drawer: the schedule's own session panel (when, where, coaches, RSVPs,
 * conflicts, cancel) for the event, read from a board narrowed to that team and day, plus the
 * match facts — opponent, home/away, competition (→ the fixture), lineup, register, result.
 */
export function MatchDrawer({ row, onClose }: { row: MatchRow | null; onClose: () => void }) {
  // Keep the last row so the sheet's exit animation still has content.
  const [last, setLast] = useState(row);
  if (row && row !== last) setLast(row);
  const shown = row ?? last;
  const t = useT();
  return (
    <OverlaySheet
      ariaLabel={
        shown
          ? t("console.ops.schedule.matchOf", { team: shown.summary.team.name })
          : t("console.ops.schedule.match")
      }
      isOpen={row !== null}
      size="sm"
      onOpenChange={(o) => (o ? undefined : onClose())}
    >
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
        {shown ? <MatchBody row={shown} onClose={onClose} /> : null}
      </div>
    </OverlaySheet>
  );
}

function MatchBody({ row, onClose }: { row: MatchRow; onClose: () => void }) {
  const t = useT();
  const navigate = useNavigate();
  const e = row.summary.event;
  const academyZone = useAcademyDefaults().timezone;
  const [pending, setPending] = useState<PendingChange | null>(null);
  const range = useMemo(
    () => ({
      from: new Date(Date.parse(e.startsAt) - 3_600_000).toISOString(),
      to: new Date(Date.parse(e.endsAt) + 3_600_000).toISOString(),
      teamId: row.summary.team.id as Id<"team">,
    }),
    [e.startsAt, e.endsAt, row.summary.team.id],
  );
  const board = useBoard(range);
  const session = board.data?.sessions.find((s) => s.eventId === e.id);
  const side = row.side
    ? t(row.side === "home" ? "console.matches.home" : "console.matches.away")
    : "—";

  return (
    <>
      {session && board.data ? (
        <SessionPanel
          board={board.data}
          session={session}
          onCancel={() => setPending({ kind: "cancel", session })}
          onClose={onClose}
        />
      ) : board.isError ? (
        <ErrorNote error={board.error} onRetry={() => void board.refetch()} />
      ) : board.isPending ? (
        <DetailSkeleton label={t("console.matches.loadingSession")} rows={4} />
      ) : null}
      <section aria-label={t("console.matches.details")} className="rounded-surface bg-surface p-3">
        <DrawerFacts
          items={[
            {
              label: t("console.matches.kickoff"),
              // The academy's clock once the board is here (the session panel above uses it).
              value: board.data
                ? `${formatDay(e.startsAt, board.data.timeZone)} · ${formatClock(e.startsAt, board.data.timeZone)}`
                : `${formatShortDate(e.startsAt)} · ${formatTime(e.startsAt)}`,
            },
            {
              label: t("console.matches.col.opponent"),
              value: row.opponent ?? (row.fixture ? "—" : t("console.matches.tbc")),
            },
            { label: t("console.matches.col.homeAway"), value: side },
            {
              label: t("console.matches.col.competition"),
              value: row.fixture?.competitionName ?? t("console.matches.friendly"),
            },
            {
              label: t("console.matches.col.lineup"),
              value:
                row.lineupSet === null
                  ? "—"
                  : t(row.lineupSet ? "console.matches.lineupSet" : "console.matches.lineupNotSet"),
            },
            {
              label: t("console.matches.col.attendance"),
              value: row.attendance
                ? t(
                    row.attendance === "open"
                      ? "console.matches.attendanceOpen"
                      : "console.matches.attendanceSubmitted",
                  )
                : "—",
            },
            {
              label: t("console.matches.col.result"),
              value: row.result
                ? `${row.result.label}${row.result.outcome ? ` · ${t(`console.matches.outcome.${row.result.outcome}`)}` : ""}`
                : "—",
              wide: true,
            },
          ]}
        />
        {row.fixture ? (
          <Button
            className="mt-3 w-full"
            size="sm"
            variant="secondary"
            onPress={() => void navigate(`/competition/fixtures/${row.fixture!.id}`)}
          >
            {t("console.matches.openFixture")}
          </Button>
        ) : null}
      </section>
      {row.side === "away" ? (
        // The away venue's location and the meeting point are not on the match yet.
        <section
          aria-label={t("console.matches.awayMap.title")}
          className="rounded-surface bg-surface p-3"
        >
          <EmptyState
            pictogram="venue"
            title={t("console.matches.awayMap.title")}
            why={t("console.matches.awayMap.why")}
          />
        </section>
      ) : null}
      <ChangeDialog
        pending={pending}
        timeZone={board.data?.timeZone ?? academyZone}
        onClose={() => setPending(null)}
        onStale={() => void board.refetch()}
      />
    </>
  );
}
