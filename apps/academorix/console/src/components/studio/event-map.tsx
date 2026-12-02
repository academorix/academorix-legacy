import type { MapEventView, StudioTeam } from "@academorix/api";
import {
  useAdminEvents,
  useStudioSquad,
  useStudioTeams,
  useTagMapEvent,
  useTeamEventMap,
  useVoidMapEvent,
} from "@academorix/api/react";
import {
  eventMapTransform,
  heatGrid,
  markingPath,
  sessionTrend,
  sport,
  surface as surfaceOf,
  toEventPoint,
  zoneStats,
  type EventMapConfig,
  type EventResult,
  type Id,
  type Point,
} from "@academorix/domain";
import { ArrowDownToLine, ArrowUturnCcwLeft, ArrowUturnCwRight } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import {
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type RefObject,
} from "react";

import { formatShortDate } from "@/components/dashboard/format";
import { ErrorNote, Panel, RowsSkeleton } from "@/components/dashboard/ui";
import { EmptyState } from "@/components/platform/empty-state";
import { notify } from "@/components/platform/notify";
import { SummaryTable } from "@/components/platform/summary-table";
import { useT, useTn } from "@/components/i18n/i18n";

import { emptyHistory, nudge, pushTag, redoTag, sessionClock, undoTag } from "./event-map-model";
import { downloadPng, downloadSvg, svgToPng } from "./export";
import { EVENT_PAINT, GROUND_PAINT, RUNOFF } from "./palette";
import { ReplayView } from "./replay-view";
import { SelectInput, toastError } from "./studio-kit";
import { StudioPage } from "./studio-page";

/*
 * Shot & event maps (row 12.24): two-tap tagging on the console — tap where it happened,
 * then the result — with undo / redo (void / restore on the server, nothing deleted), the
 * team's map as dots or a heat map, % by zone and by session, PNG / SVG export, and the 2.5D
 * Replay of the same events with a video export (replay-view.tsx).
 * Kinds, targets, zones and the surface come from `sport(key).studio.eventMap`.
 * Performance data of a minor: the server answers coaches and console staff only here.
 */

const HEAT_COLS = 12;
const HEAT_ROWS = 8;
const PERIODS = ["", "1", "2", "3", "4"] as const;

/** The map in metres, target end at the top. Reused by exports (it is a standalone SVG). */
export function EventMapSvg({
  config,
  events,
  view,
  pending,
  label,
  svgRef,
  onTap,
  onKeyDown,
}: {
  config: EventMapConfig;
  events: readonly MapEventView[];
  view: "events" | "heat";
  pending: Point | null;
  label: string;
  svgRef?: RefObject<SVGSVGElement | null>;
  onTap?: (p: Point) => void;
  onKeyDown?: (e: KeyboardEvent<SVGSVGElement>) => void;
}) {
  const clipId = `em-${useId().replace(/[^\w-]/g, "")}`;
  const s = surfaceOf(config.surface);
  const paint = GROUND_PAINT[s.ground];
  const { w, d } = config.area;
  const m = Math.max(w, d) * 0.03;
  const r = Math.max(w, d) * 0.012;
  const heat = view === "heat" ? heatGrid(events, HEAT_COLS, HEAT_ROWS) : [];
  const peak = Math.max(1, ...heat);

  const tap = (e: MouseEvent<SVGSVGElement>) => {
    const svg = e.currentTarget;
    const ctm = svg.getScreenCTM();
    if (!onTap || !ctm) return;
    const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
    onTap(toEventPoint(config, pt.x, pt.y));
  };

  return (
    <svg
      ref={svgRef}
      aria-label={label}
      className={onTap ? "block h-auto w-full cursor-crosshair touch-none" : "block h-auto w-full"}
      preserveAspectRatio="xMidYMid meet"
      role={onTap ? "application" : "img"}
      tabIndex={onTap ? 0 : undefined}
      viewBox={`${-m} ${-m} ${w + 2 * m} ${d + 2 * m}`}
      xmlns="http://www.w3.org/2000/svg"
      onClick={onTap ? tap : undefined}
      onKeyDown={onKeyDown}
    >
      <defs>
        <clipPath id={clipId}>
          <rect height={d} width={w} x={0} y={0} />
        </clipPath>
      </defs>
      <rect fill={RUNOFF[s.ground]} height={d + 2 * m} width={w + 2 * m} x={-m} y={-m} />
      <g clipPath={`url(#${clipId})`}>
        <rect fill={paint.fill} height={d} width={w} x={0} y={0} />
        <g transform={`matrix(${eventMapTransform(config).join(" ")})`}>
          {s.markings.map((mk, i) => (
            <path
              key={i}
              d={markingPath(mk)}
              fill={"fill" in mk && mk.fill ? paint.line : "none"}
              stroke={paint.line}
              strokeDasharray={mk.dashed ? "0.6 0.5" : undefined}
              strokeWidth={0.12}
            />
          ))}
        </g>
        {heat.map((n, i) =>
          n ? (
            <rect
              key={i}
              fill={EVENT_PAINT.heat}
              fillOpacity={0.15 + (0.65 * n) / peak}
              height={d / HEAT_ROWS}
              width={w / HEAT_COLS}
              x={((i % HEAT_COLS) * w) / HEAT_COLS}
              y={(Math.floor(i / HEAT_COLS) * d) / HEAT_ROWS}
            />
          ) : null,
        )}
      </g>
      {view === "events"
        ? events.map((e) => (
            <circle
              key={e.id}
              cx={e.from.x * w}
              cy={e.from.y * d}
              fill={e.result === "success" ? EVENT_PAINT.success : "none"}
              r={r}
              stroke={e.result === "success" ? EVENT_PAINT.outline : EVENT_PAINT.fail}
              strokeWidth={r * 0.35}
            />
          ))
        : null}
      {pending ? (
        <circle
          cx={pending.x * w}
          cy={pending.y * d}
          fill="none"
          r={r * 1.8}
          stroke={EVENT_PAINT.marker}
          strokeDasharray={`${r * 0.6} ${r * 0.4}`}
          strokeWidth={r * 0.4}
        />
      ) : null}
    </svg>
  );
}

/** Sessions of the last two weeks up to tomorrow — what a coach tags into. */
function useRecentSessions(teamId: Id<"team"> | undefined) {
  // Fixed at mount so the query key stays stable.
  const [range] = useState(() => {
    const to = new Date();
    to.setHours(0, 0, 0, 0);
    to.setDate(to.getDate() + 2);
    const from = new Date(to.getTime() - 16 * 86_400_000);
    return { from: from.toISOString(), to: to.toISOString() };
  });
  const q = useAdminEvents({ ...range, teamId });
  const sessions = (q.data ?? [])
    .map((s) => s.event)
    .filter((e) => e.status !== "cancelled")
    .sort((a, b) => b.startsAt.localeCompare(a.startsAt));
  return teamId ? sessions : [];
}

/** Route: /studio/event-map */
export function EventMapRoute() {
  const t = useT();
  const teams = useStudioTeams();
  const mapped = (teams.data ?? []).filter((tm) => sport(tm.sportKey).studio.eventMap);
  const [teamId, setTeamId] = useState("");
  const team = mapped.find((tm) => tm.id === teamId) ?? mapped[0];

  return (
    <StudioPage
      description={t("console.studio.eventMap.description")}
      documentTitle={t("console.studio.eventMap.documentTitle")}
      title={t("console.studio.kit.eventMaps")}
    >
      {teams.isLoading ? (
        <RowsSkeleton label={t("console.studio.eventMap.loading")} rows={6} />
      ) : teams.error ? (
        <ErrorNote error={teams.error} onRetry={() => void teams.refetch()} />
      ) : !team ? (
        <EmptyState
          title={t("console.studio.eventMap.noTeams")}
          why={t("console.studio.eventMap.noTeamsBody")}
        />
      ) : (
        <TeamEventMap key={team.id} team={team} teams={mapped} onTeam={(id) => setTeamId(id)} />
      )}
    </StudioPage>
  );
}

function TeamEventMap({
  team,
  teams,
  onTeam,
}: {
  team: StudioTeam;
  teams: readonly StudioTeam[];
  onTeam: (id: string) => void;
}) {
  const t = useT();
  const tn = useTn();
  const config = sport(team.sportKey).studio.eventMap!;
  const sessions = useRecentSessions(team.id);
  const [sessionId, setSessionId] = useState("");
  const session = sessions.find((s) => s.id === sessionId) ?? null;
  const map = useTeamEventMap(team.id, session?.id);
  const squad = useStudioSquad(team.id, session?.id ?? null);
  const players = squad.data?.players ?? [];

  const [show, setShow] = useState("");
  const [view, setView] = useState<"events" | "heat" | "replay">("events");
  const svgRef = useRef<SVGSVGElement>(null);

  const live = useMemo(
    () =>
      (map.data?.find((v) => v.sportKey === team.sportKey)?.events ?? []).filter((e) => !e.voided),
    [map.data, team.sportKey],
  );
  const shown = useMemo(
    () => (show ? live.filter((e) => e.athleteId === show) : live),
    [live, show],
  );
  const zones = zoneStats(config, shown);
  const trend = sessionTrend(shown);
  const sessionTitle = (id: string) => {
    const s = sessions.find((x) => x.id === id);
    return s ? `${formatShortDate(s.startsAt)} · ${s.title}` : id;
  };
  const kind0 = config.kinds[0]!;
  const title = t("console.studio.eventMap.exportTitle", { team: team.name });

  const exportSvg = () => {
    if (svgRef.current) downloadSvg(svgRef.current.outerHTML, title);
  };
  const exportPng = () => {
    const el = svgRef.current;
    if (!el) return;
    // Explicit size: Firefox can't draw an SVG without intrinsic dimensions; the viewBox
    // includes the run-off margin, so its aspect (not the area's) avoids letterboxing.
    const vb = el.viewBox.baseVal;
    const width = 1600;
    const height = Math.round((width * vb.height) / vb.width);
    const copy = el.cloneNode(true) as SVGSVGElement;
    copy.setAttribute("width", String(width));
    copy.setAttribute("height", String(height));
    svgToPng(copy.outerHTML, width, height / width)
      .then((url) => downloadPng(url, title))
      .catch((e: unknown) => toastError(t("console.studio.eventMap.exportFailed"), e));
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <SelectInput
          className="w-56"
          label={t("console.studio.eventMap.team")}
          options={teams.map((tm) => ({ id: tm.id as string, label: tm.name }))}
          value={team.id}
          onChange={onTeam}
        />
        <SelectInput
          className="w-72"
          label={t("console.studio.eventMap.session")}
          options={[
            { id: "", label: t("console.studio.eventMap.allSessions") },
            ...sessions.map((s) => ({ id: s.id as string, label: sessionTitle(s.id) })),
          ]}
          value={sessionId}
          onChange={setSessionId}
        />
        <SelectInput
          className="w-56"
          label={t("console.studio.eventMap.showAthlete")}
          options={[
            { id: "", label: t("console.studio.eventMap.allAthletes") },
            ...players.map((p) => ({ id: p.athleteId as string, label: p.name })),
          ]}
          value={show}
          onChange={setShow}
        />
        <SelectInput<"events" | "heat" | "replay">
          className="w-44"
          label={t("console.studio.eventMap.view")}
          options={[
            { id: "events", label: t("console.studio.eventMap.viewEvents") },
            { id: "heat", label: t("console.studio.eventMap.viewHeat") },
            { id: "replay", label: t("console.studio.eventMap.viewReplay") },
          ]}
          value={view}
          onChange={setView}
        />
      </div>

      {map.error ? <ErrorNote error={map.error} onRetry={() => void map.refetch()} /> : null}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Panel
          action={
            view === "replay" ? null : (
              <div className="flex gap-1">
                <Button size="sm" variant="tertiary" onPress={exportPng}>
                  <ArrowDownToLine aria-hidden className="size-4" />
                  {t("console.studio.eventMap.exportPng")}
                </Button>
                <Button size="sm" variant="tertiary" onPress={exportSvg}>
                  <ArrowDownToLine aria-hidden className="size-4" />
                  {t("console.studio.eventMap.exportSvg")}
                </Button>
              </div>
            )
          }
          description={tn("console.studio.eventMap.privacy")}
          title={surfaceOf(config.surface).label}
        >
          {map.isLoading ? (
            <RowsSkeleton label={t("console.studio.eventMap.loading")} rows={6} />
          ) : view === "replay" ? (
            <ReplayView config={config} events={shown} players={players} title={title} />
          ) : (
            <Tagger
              config={config}
              events={shown}
              players={players}
              session={session}
              svgRef={svgRef}
              team={team}
              view={view}
            />
          )}
          <p className="type-small mt-2 text-muted">
            {view === "heat"
              ? t("console.studio.eventMap.legendHeat")
              : t("console.studio.eventMap.legend", {
                  success: kind0.results.success,
                  fail: kind0.results.fail,
                })}
          </p>
        </Panel>

        <div className="space-y-4">
          <Panel title={t("console.studio.eventMap.zones")}>
            {shown.length ? (
              <SummaryTable
                caption={t("console.studio.eventMap.zones")}
                columns={[
                  {
                    id: "zone",
                    header: t("console.studio.eventMap.zone"),
                    cell: (z) => config.zones.find((x) => x.key === z.zone)?.label ?? z.zone,
                  },
                  {
                    id: "attempts",
                    header: t("console.studio.eventMap.attempts"),
                    align: "end",
                    cell: (z) => z.attempts,
                  },
                  {
                    id: "successes",
                    header: t("console.studio.eventMap.successes"),
                    align: "end",
                    cell: (z) => z.successes,
                  },
                  {
                    id: "pct",
                    header: t("console.studio.eventMap.pct"),
                    align: "end",
                    cell: (z) => (z.pct === null ? "—" : `${z.pct}%`),
                  },
                ]}
                getRowId={(z) => z.zone}
                minWidth={360}
                rows={zones}
              />
            ) : (
              <EmptyState
                className="py-6"
                title={t("console.studio.eventMap.noEvents")}
                why={t("console.studio.eventMap.noEventsBody")}
              />
            )}
          </Panel>
          {trend.length > 1 ? (
            <Panel title={t("console.studio.eventMap.trend")}>
              <SummaryTable
                caption={t("console.studio.eventMap.trend")}
                columns={[
                  {
                    id: "session",
                    header: t("console.studio.eventMap.session"),
                    cell: (s) => sessionTitle(s.sessionId),
                  },
                  {
                    id: "attempts",
                    header: t("console.studio.eventMap.attempts"),
                    align: "end",
                    cell: (s) => s.attempts,
                  },
                  {
                    id: "pct",
                    header: t("console.studio.eventMap.pct"),
                    align: "end",
                    cell: (s) => (s.pct === null ? "—" : `${s.pct}%`),
                  },
                ]}
                getRowId={(s) => s.sessionId}
                minWidth={360}
                rows={trend}
              />
            </Panel>
          ) : null}
        </div>
      </div>
    </div>
  );
}

/** The map plus, for the team's editors in a chosen session, two-tap tagging and undo / redo. */
function Tagger({
  config,
  events,
  players,
  session,
  svgRef,
  team,
  view,
}: {
  config: EventMapConfig;
  events: readonly MapEventView[];
  players: readonly { athleteId: Id<"athlete">; name: string }[];
  session: { id: Id<"event">; startsAt: string; endsAt: string } | null;
  svgRef: RefObject<SVGSVGElement | null>;
  team: StudioTeam;
  view: "events" | "heat";
}) {
  const t = useT();
  const tag = useTagMapEvent();
  const voidTag = useVoidMapEvent();
  const [pending, setPending] = useState<Point | null>(null);
  const [athleteId, setAthleteId] = useState("");
  const [kind, setKind] = useState(config.kinds[0]!.key);
  const [target, setTarget] = useState("");
  const [period, setPeriod] = useState<(typeof PERIODS)[number]>("");
  const [history, setHistory] = useState(emptyHistory);
  const athlete = (athleteId || players[0]?.athleteId) as Id<"athlete"> | undefined;
  const kindDef = config.kinds.find((k) => k.key === kind) ?? config.kinds[0]!;
  // The server's answer: tagging is for the team's editors (coaches, owner / admin).
  const canTag = team.canEdit && !!session && !!athlete;
  const busy = tag.isPending || voidTag.isPending;
  const label = t("console.studio.eventMap.mapLabel", {
    team: team.name,
    count: String(events.length),
  });

  const record = (result: EventResult) => {
    if (!pending || !session || !athlete) return;
    tag.mutate(
      {
        teamId: team.id,
        athleteId: athlete,
        sessionId: session.id,
        kind: kindDef.key,
        from: pending,
        target: target || null,
        result,
        t: sessionClock(session.startsAt, session.endsAt, Date.now()),
        period: period ? Number(period) : null,
      },
      {
        onSuccess: (v) => {
          setHistory((h) => pushTag(h, v.id));
          setPending(null);
          notify.success(t("console.studio.eventMap.tagged"));
        },
        onError: (e) => toastError(t("console.studio.eventMap.tagFailed"), e),
      },
    );
  };

  const step = (dir: "undo" | "redo") => {
    const move = dir === "undo" ? undoTag(history) : redoTag(history);
    if (!move) return;
    voidTag.mutate(
      { id: move.id as Id<"mapEvent">, voided: dir === "undo" },
      {
        onSuccess: () => setHistory(move.next),
        onError: (e) =>
          toastError(
            t(
              dir === "undo"
                ? "console.studio.eventMap.undoFailed"
                : "console.studio.eventMap.redoFailed",
            ),
            e,
          ),
      },
    );
  };

  const onKeyDown = (e: KeyboardEvent<SVGSVGElement>) => {
    const next = nudge(pending ?? { x: 0.5, y: 0.5 }, e.key);
    if (next) {
      e.preventDefault();
      setPending(next);
    } else if (e.key === "Escape") setPending(null);
  };

  return (
    <div className="space-y-3">
      <EventMapSvg
        config={config}
        events={events}
        label={label}
        pending={canTag ? pending : null}
        svgRef={svgRef}
        view={view}
        onKeyDown={canTag ? onKeyDown : undefined}
        onTap={canTag ? setPending : undefined}
      />
      {!team.canEdit ? (
        <p className="type-small text-muted">{t("console.studio.eventMap.readOnly")}</p>
      ) : !session ? (
        <p className="type-small text-muted">{t("console.studio.eventMap.pickSession")}</p>
      ) : !players.length ? (
        <p className="type-small text-muted">{t("console.studio.eventMap.noAthletes")}</p>
      ) : (
        <section aria-label={t("console.studio.eventMap.tagTitle")} className="space-y-3">
          <p className="type-small text-muted">{t("console.studio.eventMap.tagHint")}</p>
          <div className="flex flex-wrap items-end gap-2">
            <SelectInput
              className="w-52"
              label={t("console.studio.eventMap.athlete")}
              options={players.map((p) => ({ id: p.athleteId as string, label: p.name }))}
              value={athlete ?? ""}
              onChange={setAthleteId}
            />
            <SelectInput
              className="w-40"
              label={t("console.studio.eventMap.kind")}
              options={config.kinds.map((k) => ({ id: k.key, label: k.label }))}
              value={kindDef.key}
              onChange={setKind}
            />
            <SelectInput
              className="w-40"
              label={t("console.studio.eventMap.target")}
              options={[
                { id: "", label: t("console.studio.eventMap.noTarget") },
                ...config.targets.map((x) => ({ id: x.key, label: x.label })),
              ]}
              value={target}
              onChange={setTarget}
            />
            <SelectInput<(typeof PERIODS)[number]>
              className="w-32"
              label={t("console.studio.eventMap.period")}
              options={PERIODS.map((p) => ({
                id: p,
                label: p
                  ? t("console.studio.eventMap.periodN", { n: p })
                  : t("console.studio.eventMap.noPeriod"),
              }))}
              value={period}
              onChange={setPeriod}
            />
          </div>
          <div aria-live="polite" className="flex flex-wrap items-center gap-2">
            {pending ? (
              <>
                <span className="type-small">{t("console.studio.eventMap.pending")}</span>
                <Button isDisabled={busy} size="sm" onPress={() => record("success")}>
                  {kindDef.results.success}
                </Button>
                <Button
                  isDisabled={busy}
                  size="sm"
                  variant="secondary"
                  onPress={() => record("fail")}
                >
                  {kindDef.results.fail}
                </Button>
                <Button size="sm" variant="tertiary" onPress={() => setPending(null)}>
                  {t("console.studio.eventMap.cancel")}
                </Button>
              </>
            ) : null}
            <span className="ms-auto flex gap-1">
              <Button
                isDisabled={busy || !history.done.length}
                size="sm"
                variant="tertiary"
                onPress={() => step("undo")}
              >
                <ArrowUturnCcwLeft aria-hidden className="size-4 rtl:-scale-x-100" />
                {t("console.studio.eventMap.undo")}
              </Button>
              <Button
                isDisabled={busy || !history.undone.length}
                size="sm"
                variant="tertiary"
                onPress={() => step("redo")}
              >
                <ArrowUturnCwRight aria-hidden className="size-4 rtl:-scale-x-100" />
                {t("console.studio.eventMap.redo")}
              </Button>
            </span>
          </div>
        </section>
      )}
    </div>
  );
}
