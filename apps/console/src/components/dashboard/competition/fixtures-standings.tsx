import { PageState } from "@/components/platform/page-states";
import type { CompetitionDetail, StandingRowView } from "@academorix/api";
import { useCompetition, useCompetitions } from "@academorix/api/react";
import { COMPETITION_FORMAT_LABEL, TIE_BREAKER_LABEL, sport, type Id } from "@academorix/domain";
import { Card } from "@heroui/react";
import { clsx } from "clsx";
import { Link, useSearchParams } from "react-router";

import { SummaryTable } from "@/components/platform/summary-table";
import { PageShell } from "../layout";
import { ErrorNote } from "../ui";
import { PickSelect } from "../development/kit";
import { useT } from "@/components/i18n/i18n";
import { deciderLabel, formatLabel, scoreColumnLabel, tieBreakerLabel } from "../sports-labels";
import { Side, whenLabel } from "./fixtures-kit";

export function Bracket({ d }: { d: CompetitionDetail }) {
  const t = useT();
  return (
    <div className="space-y-3">
      {d.rules.decider ? (
        <p className="type-small text-muted">
          {t("console.rest.competition.decidedBy", {
            decider: deciderLabel(t, d.rules.decider).toLowerCase(),
          })}
        </p>
      ) : null}
      <div className="flex gap-4 overflow-x-auto pb-2">
        {d.rounds.map((r) => (
          <section key={r.round} aria-label={r.label} className="w-64 shrink-0 space-y-2">
            <h3 className="type-label text-muted">{r.label}</h3>
            {r.fixtures.map((f) => (
              <Link key={f.id} className="block" to={`/competition/fixtures/${f.id}`}>
                <Card className="space-y-1 p-3 type-small hover:bg-surface-row-hover">
                  {[f.home, f.away].map((s, i) =>
                    s ? (
                      <p key={i} className="flex items-center justify-between gap-2">
                        <Side name={s.name} ours={s.ours} />
                        {f.result?.kind === "score" ? (
                          <span className="tabular-nums">
                            {i === 0 ? f.result.home : f.result.away}
                          </span>
                        ) : null}
                      </p>
                    ) : (
                      <p key={i} className="type-small text-muted">
                        {t("console.rest.competition.bye")}
                      </p>
                    ),
                  )}
                  <p className="type-small text-muted">
                    {f.status === "completed"
                      ? (f.scoreLabel ?? t("console.rest.competition.through"))
                      : whenLabel(f.startsAt)}
                  </p>
                </Card>
              </Link>
            ))}
          </section>
        ))}
        {d.rounds.length < Math.log2(Math.max(2, d.entries.length)) ? (
          <section aria-label={t("console.rest.competition.laterRounds")} className="w-64 shrink-0">
            <h3 className="type-label text-muted">{t("console.rest.competition.nextRounds")}</h3>
            <p className="type-small mt-2 text-muted">
              {t("console.rest.competition.nextRoundsHint")}
            </p>
          </section>
        ) : null}
      </div>
    </div>
  );
}

export function StandingsTable({ d }: { d: CompetitionDetail }) {
  const t = useT();
  const cfg = sport(d.competition.sportKey).competition;
  const rows = d.standings ?? [];
  const gala = d.competition.format === "gala";
  // A tournament's group stage: rows come grouped (A, B, …) with positions per group.
  const groupOf = new Map(d.entries.map((e) => [e.id as string, e.group]));
  const grouped = d.entries.some((e) => e.group);

  // The points rule is read from the registry's numbers, so the page speaks the reader's language.
  const pointsRule = cfg.placingPoints.length
    ? t("console.rest.competition.meet.placingRule", { points: cfg.placingPoints.join(" · ") })
    : `${t("console.sportsSettings.rules.pointsLine", { win: cfg.points.win, loss: cfg.points.loss })} · ${
        cfg.points.draw === null
          ? t("console.sportsSettings.rules.noDraws")
          : t("console.sportsSettings.rules.drawPoints", { draw: cfg.points.draw })
      }`;

  const columns = gala
    ? ([
        {
          id: "pos",
          header: "#",
          cell: (r: StandingRowView) => (
            <>
              {r.position}
              {r.tied ? "=" : ""}
            </>
          ),
        },
        {
          id: "team",
          header: t("console.rest.competition.col.team"),
          cell: (r: StandingRowView) => (
            <Side name={r.name} ours={r.ours} withdrawn={r.withdrawn} />
          ),
        },
        {
          id: "swims",
          header: t("console.rest.competition.col.swims"),
          align: "end" as const,
          cell: (r: StandingRowView) => r.played,
        },
        {
          id: "wins",
          header: t("console.rest.competition.col.wins"),
          align: "end" as const,
          cell: (r: StandingRowView) => r.firstPlaces,
        },
        {
          id: "pts",
          header: t("console.rest.competition.col.points"),
          align: "end" as const,
          cell: (r: StandingRowView) => <span className="font-semibold">{r.points}</span>,
        },
      ] as const)
    : ([
        ...(grouped
          ? [
              {
                id: "group" as const,
                header: t("console.rest.competition.col.group"),
                cell: (r: StandingRowView) => groupOf.get(r.entryId) ?? "—",
              },
            ]
          : []),
        {
          id: "pos",
          header: "#",
          cell: (r: StandingRowView) => (
            <>
              {r.position}
              {r.tied ? "=" : ""}
            </>
          ),
        },
        {
          id: "team",
          header: t("console.rest.competition.col.team"),
          cell: (r: StandingRowView) => (
            <Side name={r.name} ours={r.ours} withdrawn={r.withdrawn} />
          ),
        },
        {
          id: "p",
          header: t("console.rest.competition.col.p"),
          align: "end" as const,
          cell: (r: StandingRowView) => r.played,
        },
        {
          id: "w",
          header: t("console.rest.competition.outcome.win"),
          align: "end" as const,
          cell: (r: StandingRowView) => r.won,
        },
        ...(cfg.points.draw !== null
          ? [
              {
                id: "d" as const,
                header: t("console.rest.competition.outcome.draw"),
                align: "end" as const,
                cell: (r: StandingRowView) => r.drawn,
              },
            ]
          : []),
        {
          id: "l",
          header: t("console.rest.competition.outcome.loss"),
          align: "end" as const,
          cell: (r: StandingRowView) => r.lost,
        },
        {
          id: "for",
          header: scoreColumnLabel(t, cfg.forLabel),
          align: "end" as const,
          cell: (r: StandingRowView) => r.for,
        },
        {
          id: "against",
          header: scoreColumnLabel(t, cfg.againstLabel),
          align: "end" as const,
          cell: (r: StandingRowView) => r.against,
        },
        {
          id: "diff",
          header: "+/−",
          align: "end" as const,
          cell: (r: StandingRowView) => (r.diff > 0 ? `+${r.diff}` : r.diff),
        },
        {
          id: "pts",
          header: t("console.rest.competition.col.pts"),
          align: "end" as const,
          cell: (r: StandingRowView) => <span className="font-semibold">{r.points}</span>,
        },
        {
          id: "form",
          header: t("console.rest.competition.col.form"),
          cell: (r: StandingRowView) => (
            <span
              className="flex gap-0.5"
              aria-label={t("console.rest.competition.formOf", { form: r.form.join(" ") })}
            >
              {r.form.map((f, i) => (
                <span
                  key={i}
                  aria-hidden
                  className={clsx(
                    "type-caption flex size-5 items-center justify-center rounded-control font-semibold",
                    f === "W"
                      ? "bg-success/20 text-success"
                      : f === "L"
                        ? "bg-danger/15 text-danger"
                        : "bg-surface-secondary text-muted",
                  )}
                >
                  {f}
                </span>
              ))}
            </span>
          ),
        },
      ] as const);

  return (
    <div className="space-y-3">
      <p className="type-small text-muted">
        {pointsRule}
        {cfg.tieBreakers.length
          ? ` · ${t("console.rest.competition.ties", { rules: cfg.tieBreakers.map((b) => tieBreakerLabel(t, b, TIE_BREAKER_LABEL[b])).join(t("console.rest.competition.thenSeparator")) })}`
          : ""}
      </p>
      <SummaryTable
        caption={t("console.rest.competition.tableOf", { name: d.competition.name })}
        rows={rows}
        getRowId={(r) => r.entryId}
        columns={columns}
      />
    </div>
  );
}

// --- standings page ------------------------------------------------------------------------------

export function StandingsView() {
  const t = useT();
  const list = useCompetitions();
  const [params, setParams] = useSearchParams();
  const id = (params.get("competition") ??
    list.data?.find((c) => c.format !== "cup")?.id ??
    list.data?.[0]?.id ??
    null) as Id<"competition"> | null;
  const d = useCompetition(id);
  return (
    <PageShell
      description={t("console.rest.competition.standingsDescription")}
      title={t("console.rest.competition.standings")}
      variant="list"
    >
      <div className="space-y-5">
        {list.isError ? (
          <ErrorNote error={list.error} />
        ) : (
          <PickSelect
            className="w-full sm:w-80"
            label={t("console.rest.competition.col.competition")}
            options={(list.data ?? []).map((c) => ({
              id: c.id,
              label: `${c.name} · ${formatLabel(t, c.format, COMPETITION_FORMAT_LABEL[c.format])}`,
            }))}
            value={id}
            onChange={(v) => setParams({ competition: v }, { replace: true })}
          />
        )}
        <PageState
          error={d.error}
          isPending={!id || d.isPending}
          label={t("console.rest.competition.loadingTable")}
          onRetry={() => void d.refetch()}
          rows={6}
        >
          {d.data ? (
            d.data.standings ? (
              <StandingsTable d={d.data} />
            ) : (
              <Bracket d={d.data} />
            )
          ) : null}
        </PageState>
      </div>
    </PageShell>
  );
}
