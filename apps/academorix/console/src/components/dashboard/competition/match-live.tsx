import type { FixtureView, MatchLiveView } from "@academorix/api";
import { useFixtures, useFlag, useMatchLive } from "@academorix/api/react";
import { Card } from "@heroui/react";
import { Link, useSearchParams } from "react-router";

import { EmptyState } from "@/components/platform/empty-state";
import { PageState } from "@/components/platform/page-states";
import { SummaryTable } from "@/components/platform/summary-table";
import { useT } from "@/components/i18n/i18n";

import { formatDate, formatTime } from "../format";
import { PageShell } from "../layout";
import { useNow } from "@/hooks/use-now";
import { MapSurface } from "../map";
import { useMatchRecorder } from "./match-panel-actions";
import { MatchPanelLog } from "./match-panel-log";
import { buildTap, kickoffPeriod, visibleInjuries, type QuickAction } from "./match-panel-model";
import { MatchPanelScore } from "./match-panel-score";
import { MatchPanelSheet } from "./match-panel-sheet";

/*
 * Competition → Match centre (plan ai-full-scope §16, M1)
 *   /competition/match-live?fixture=fxt_…   one match as it happens: score, minute, the log,
 *                                           injury flags and fair minutes (staff view, refreshed
 *                                           from the live feed's `match` notices)
 *   /competition/match-live                 our fixtures today, to pick one
 * The view is shaped by the server for the caller's role; this page renders what it returns.
 * The owner's results + fair-minutes compliance card sits under a finished match.
 */

export function MatchLiveView() {
  const t = useT();
  const logOn = useFlag("match.eventLog") === true;
  const liveOn = useFlag("match.live") === true;
  const on = logOn && liveOn;
  const [params] = useSearchParams();
  const fixtureId = params.get("fixture");
  return (
    <PageShell
      variant={fixtureId && on ? "canvas" : "document"}
      title={t("console.match.live.title")}
      description={t("console.match.live.description")}
      eyebrow={
        fixtureId ? (
          <Link className="type-small text-muted underline" to="/competition/match-live">
            {t("console.match.live.back")}
          </Link>
        ) : undefined
      }
    >
      {!on ? (
        <EmptyState title={t("console.match.unavailable")} />
      ) : fixtureId ? (
        <OneMatch fixtureId={fixtureId} />
      ) : (
        <TodayList />
      )}
    </PageShell>
  );
}

function TodayList() {
  const q = useFixtures({ when: "upcoming", oursOnly: true });
  return (
    <PageState error={q.error} isPending={q.isPending} onRetry={() => void q.refetch()} rows={4}>
      {q.data ? <TodayRows fixtures={q.data} /> : null}
    </PageState>
  );
}

function TodayRows({ fixtures }: { fixtures: readonly FixtureView[] }) {
  const openedAt = useNow();
  const t = useT();
  const today = new Date(openedAt).toDateString();
  const rows = fixtures.filter(
    (f: FixtureView) => new Date(f.startsAt).toDateString() === today && f.away,
  );
  if (!rows.length) return <EmptyState title={t("console.match.live.none")} />;
  return (
    <ul className="flex flex-col gap-2">
      {rows.map((f) => (
        <li key={f.id}>
          <Link
            to={`/competition/match-live?fixture=${f.id}`}
            className="flex items-center justify-between rounded-control border border-border bg-surface px-4 py-3 hover:bg-surface-row-hover"
          >
            <span className="font-semibold">
              {f.home.name} · {f.away?.name}
            </span>
            <span className="type-small tabular-nums text-muted">
              {formatDate(f.startsAt)} {formatTime(f.startsAt)}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function OneMatch({ fixtureId }: { fixtureId: string }) {
  const q = useMatchLive(fixtureId);
  return (
    <PageState error={q.error} isPending={q.isPending} onRetry={() => void q.refetch()} rows={6}>
      {q.data ? <OneMatchBody m={q.data} /> : null}
    </PageState>
  );
}

function OneMatchBody({ m }: { m: MatchLiveView }) {
  const t = useT();
  const rec = useMatchRecorder(m);
  const injuries = visibleInjuries(m);
  const onPitch = (m.fairMinutes?.rows ?? []).filter((r) => r.onPitch).map((r) => r.athleteId);
  const ctx = (period = Math.max(1, m.state.period)) => ({
    clientEventId: "",
    minute: m.state.minute,
    period,
    onPitch,
  });
  const quick = (a: QuickAction) =>
    void rec.send(
      buildTap(a, ctx(a === "kickoff" ? kickoffPeriod(m.state.phase, m.state.period) : undefined)),
    );
  const aside = (
    <MatchPanelLog
      busy={rec.busy}
      canConfirm={rec.canConfirm}
      canRecord={rec.canRecord}
      m={m}
      version={rec.version}
      onQuick={quick}
    />
  );
  const list = (
    <MatchPanelSheet
      busy={rec.busy}
      canRecord={rec.canRecord}
      m={m}
      onGoal={(id) => void rec.send(buildTap("goal_player", ctx(), id))}
      onHurt={(id) => void rec.send(buildTap("injury_flag", ctx(), id))}
    />
  );
  return (
    <div className="h-full min-h-0">
      <MapSurface
        aside={aside}
        asideLabel={t("console.match.panel.logPanel")}
        kind="match-live"
        list={list}
        listLabel={t("console.match.panel.sheet")}
        toolbar={
          <span className="type-small truncate tabular-nums text-muted">
            {m.teamName} {m.state.ours} – {m.state.theirs}
            {m.state.phase === "live" ? ` · ${m.state.minute}′` : ""}
          </span>
        }
      >
        <div className="flex h-full min-h-0 flex-col gap-4 overflow-y-auto p-4">
          <MatchPanelScore m={m} />
          {m.state.phase === "full_time" ? <ComplianceCard m={m} /> : null}

          {injuries.length ? (
            <Card>
              <Card.Header>
                <Card.Title>{t("console.match.live.injuries")}</Card.Title>
                <Card.Description>{t("console.match.live.injuriesWhy")}</Card.Description>
              </Card.Header>
              <Card.Content>
                <ul className="flex flex-col gap-1">
                  {injuries.map((x) => (
                    <li key={`${x.athleteId}-${x.minute}`} className="flex gap-3">
                      <span className="w-10 tabular-nums text-muted">{x.minute}′</span>
                      <span>{x.name ?? "—"}</span>
                    </li>
                  ))}
                </ul>
              </Card.Content>
            </Card>
          ) : null}

          {m.fairMinutes ? (
            <Card>
              <Card.Header>
                <Card.Title>{t("console.match.fair.title")}</Card.Title>
                <Card.Description>
                  {t("console.match.fair.target", {
                    minutes: m.fairMinutes.target,
                    met: m.fairMinutes.met,
                    total: m.fairMinutes.rows.length,
                  })}
                </Card.Description>
              </Card.Header>
              <Card.Content>
                <SummaryTable
                  caption={t("console.match.fair.title")}
                  minWidth={320}
                  rows={m.fairMinutes.rows}
                  getRowId={(r) => r.athleteId}
                  columns={[
                    {
                      id: "player",
                      header: t("console.match.fair.col.player"),
                      cell: (r) => (
                        <>
                          {r.name ?? "—"}
                          {r.onPitch ? (
                            <span className="ms-2 text-muted">
                              ({t("console.match.fair.onPitch")})
                            </span>
                          ) : null}
                        </>
                      ),
                    },
                    {
                      id: "minutes",
                      header: t("console.match.fair.col.minutes"),
                      align: "end",
                      cell: (r) => r.minutes,
                    },
                    {
                      id: "short",
                      header: t("console.match.fair.col.short"),
                      align: "end",
                      cell: (r) =>
                        r.short > 0 ? (
                          <span className={r.atRisk ? "text-danger" : "text-warning"}>
                            {r.short}
                            {r.atRisk ? ` · ${t("console.match.fair.atRisk")}` : ""}
                          </span>
                        ) : (
                          t("console.match.fair.met")
                        ),
                    },
                  ]}
                />
              </Card.Content>
            </Card>
          ) : null}
        </div>
      </MapSurface>
    </div>
  );
}

/** The owner's view of a finished match: the result and whether the team met fair minutes. */
function ComplianceCard({ m }: { m: MatchLiveView }) {
  const t = useT();
  const f = m.fairMinutes;
  const outcome =
    m.state.ours > m.state.theirs ? "win" : m.state.ours < m.state.theirs ? "loss" : "draw";
  return (
    <Card>
      <Card.Header>
        <Card.Title>{t("console.match.owner.title")}</Card.Title>
        <Card.Description>{t("console.match.owner.description")}</Card.Description>
      </Card.Header>
      <Card.Content className="flex flex-wrap gap-6">
        <div>
          <p className="type-small text-muted">{t("console.match.owner.result")}</p>
          <p className="font-semibold tabular-nums">
            {m.state.ours} – {m.state.theirs} · {t(`console.match.owner.outcome.${outcome}`)}
          </p>
        </div>
        {f ? (
          <div>
            <p className="type-small text-muted">{t("console.match.owner.fair")}</p>
            <p className="font-semibold tabular-nums">
              {t("console.match.owner.fairValue", { met: f.met, total: f.rows.length })}
            </p>
          </div>
        ) : null}
      </Card.Content>
    </Card>
  );
}
