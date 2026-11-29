/** Assessment / competition rounds: order, status and what has been played, from the competition read. */
import type { CompetitionDetail } from "@academorix/api";
import { CircleCheck, CircleDashed, Clock, Ban } from "@gravity-ui/icons";
import { Link } from "react-router";

import { EmptyState } from "@/components/platform/empty-state";
import { StatusChip } from "@/components/platform/status";
import { useT } from "@/components/i18n/i18n";
import { formatDate } from "../format";
import { currentRound, summariseRounds, type RoundState } from "./rounds-model";

const STATE: Record<
  RoundState,
  { tone: "default" | "accent" | "success" | "warning"; icon: typeof Clock }
> = {
  upcoming: { tone: "default", icon: CircleDashed },
  inProgress: { tone: "accent", icon: Clock },
  done: { tone: "success", icon: CircleCheck },
  called_off: { tone: "warning", icon: Ban },
};

export function RoundsPanel({ d }: { d: CompetitionDetail }) {
  const t = useT();
  const rounds = summariseRounds(d.rounds);
  const current = currentRound(rounds);
  if (rounds.length === 0)
    return (
      <EmptyState
        title={t("console.rest.competition.rounds.emptyTitle")}
        why={t("console.rest.competition.rounds.emptyBody")}
      />
    );
  return (
    <ol aria-label={t("console.rest.competition.rounds.title")} className="space-y-1">
      {rounds.map((r) => {
        const s = STATE[r.state];
        const first = d.rounds.find((x) => x.round === r.round)?.fixtures[0];
        return (
          <li
            key={r.round}
            aria-current={r.round === current ? "step" : undefined}
            className="group flex flex-wrap items-center gap-2 rounded-control px-2 py-1.5 type-small data-[current=true]:bg-surface-selected"
            data-current={r.round === current}
          >
            <span className="w-6 text-muted tabular-nums">{r.round}</span>
            <span className="min-w-0 flex-1 font-medium group-data-[current=true]:font-semibold">
              {first ? (
                <Link className="hover:underline" to={`/competition/fixtures/${first.id}`}>
                  {r.label}
                </Link>
              ) : (
                r.label
              )}
              {r.startsAt ? (
                <span className="ms-2 font-normal text-muted">
                  {formatDate(r.startsAt.slice(0, 10))}
                </span>
              ) : null}
            </span>
            <span className="text-muted tabular-nums">
              {t("console.rest.competition.rounds.played", {
                done: r.completed,
                total: r.total,
              })}
            </span>
            <StatusChip
              icon={s.icon}
              label={t(`console.rest.competition.rounds.state.${r.state}`)}
              tone={s.tone}
            />
          </li>
        );
      })}
    </ol>
  );
}
