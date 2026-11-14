import type { AlertSummary, OversightSession, WallView } from "@academorix/oversight-api";
import { useWall } from "@academorix/oversight-api/react";
import { ArrowUpRightFromSquare, CloudSlash, Xmark } from "@gravity-ui/icons";
import { Segment } from "@heroui-pro/react/segment";
import { Button } from "@heroui/react";
import { clsx } from "clsx";
import { useState, type ReactNode } from "react";
import { useNavigate } from "react-router";

import { BetaStrip } from "@/components/beta-strip";
import {
  AsOfLine,
  BandsBar,
  CountValue,
  InitialsTile,
  LevelChip,
  QueryState,
  RateValue,
  VisitChip,
  usePrivacyText,
} from "@/components/kit";
import { LazyOversightMap, type MapCluster, type MapEvent } from "@/components/map";
import { sameDay, useFmt } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useAlertText, useNames } from "@/lib/names";

/*
 * The command centre (design canvas, boards CcWall and CcWallLaptop): the live picture of the
 * jurisdiction. One set of blocks, two frames: inside the shell on a laptop, and alone on a large
 * screen in the operations room (`wall`: nothing under 18px, no pointer-only control).
 *
 * Everything shown is a count, a rate or a place. The live counters tick every five minutes; when
 * the server could not refresh them the screen says from when the figures are.
 */

const ALL = "all";

function Tile({
  label,
  value,
  hint,
  wall,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  wall: boolean;
}) {
  return (
    <div
      className={clsx("min-w-0 rounded-lg bg-surface shadow-surface", wall ? "px-5 py-4" : "p-4")}
    >
      <p className={clsx("text-muted", wall ? "text-lg" : "text-sm")}>{label}</p>
      <p
        className={clsx("leading-none font-semibold", wall ? "mt-1.5 text-5xl" : "mt-1.5 text-3xl")}
      >
        {value}
      </p>
      {hint ? (
        <p className={clsx("text-muted", wall ? "mt-1.5 text-lg" : "mt-1.5 text-xs")}>{hint}</p>
      ) : null}
    </div>
  );
}

function Counters({ data, wall }: { data: WallView; wall: boolean }) {
  const { t } = useI18n();
  const { n, pct, time } = useFmt();
  const stale = data.connection === "stale";
  const at = stale ? t("oversight.wall.atTime", { time: time(data.asOf.at) }) : null;
  return (
    <div
      className={clsx(
        "grid content-start gap-3",
        wall ? "grid-cols-1" : "grid-cols-2 xl:grid-cols-5",
      )}
    >
      {wall ? (
        // On the wall the two live counters share one tile, under the line that says where they come from.
        <div className="min-w-0 rounded-lg bg-surface px-5 py-4 shadow-surface">
          <p className="text-lg text-muted">
            {at ?? t("oversight.wall.liveFrom", { count: data.live.reportingAcademies })}
          </p>
          <div className="mt-2 grid grid-cols-2 gap-4">
            <div>
              <p className="text-5xl leading-none font-semibold">{n(data.live.sessionsNow)}</p>
              <p className="mt-1.5 text-lg text-muted">{t("oversight.wall.sessionsNow")}</p>
            </div>
            <div>
              <p className="text-5xl leading-none font-semibold">
                <CountValue value={data.live.athletesNow} />
              </p>
              <p className="mt-1.5 text-lg text-muted">{t("oversight.wall.athletesNow")}</p>
            </div>
          </div>
        </div>
      ) : (
        <>
          <Tile
            hint={at ?? t("oversight.wall.liveFrom", { count: data.live.reportingAcademies })}
            label={t("oversight.wall.sessionsNow")}
            value={n(data.live.sessionsNow)}
            wall={wall}
          />
          <Tile
            hint={at ?? t("oversight.wall.everyFive")}
            label={t("oversight.wall.athletesNow")}
            value={<CountValue value={data.live.athletesNow} />}
            wall={wall}
          />
        </>
      )}
      <Tile
        hint={t("oversight.wall.licensedHint", {
          lapsed: data.licensed.lapsed,
          paused: data.licensed.pausedOrSuspended,
        })}
        label={t("oversight.wall.licensed")}
        value={
          <>
            {n(data.licensed.licensed)}
            <small className={clsx("ms-2 font-medium text-muted", wall ? "text-2xl" : "text-base")}>
              {t("oversight.common.ofTotal", { total: n(data.licensed.of) })}
            </small>
          </>
        }
        wall={wall}
      />
      <Tile
        hint={t("oversight.wall.staffHint", {
          verified: n(data.staffVerified.verified),
          total: n(data.staffVerified.of),
        })}
        label={t("oversight.wall.staffVerified")}
        value={pct(data.staffVerified.pct)}
        wall={wall}
      />
      <Tile
        hint={t("oversight.wall.last30")}
        label={t("oversight.wall.withinRatio")}
        value={<RateValue value={data.sessionsWithinRatio} />}
        wall={wall}
      />
    </div>
  );
}

function useMapMarks(data: WallView): { clusters: MapCluster[]; events: MapEvent[] } {
  const { t, td, text } = useI18n();
  const names = useNames();
  return {
    clusters: data.regions.map((r) => ({
      id: r.areaId,
      name: names.area(r.areaId),
      at: r.centre,
      academies: r.academies,
      bands: r.bands,
    })),
    events: [
      ...data.inspectionsToday.map((i) => ({
        id: i.id,
        at: i.place,
        kind: "inspection" as const,
        label: t("oversight.map.inspection", {
          academy: text(i.academy.name),
          time: i.time,
          status: td(`oversight.visit.status.${i.status}`, i.status),
        }),
      })),
      ...data.emergencies.map((e) => ({
        id: e.id,
        at: e.place,
        kind: "emergency" as const,
        label: td(`oversight.map.emergency.${e.kind}`, t("oversight.map.emergency.weather")),
      })),
    ],
  };
}

function MapKey({ wall }: { wall: boolean }) {
  const { t, band } = useI18n();
  const dot = "inline-block size-2.5 shrink-0";
  return (
    <ul
      className={clsx("flex flex-wrap gap-x-5 gap-y-1.5 text-muted", wall ? "text-lg" : "text-xs")}
    >
      <li className="flex items-center gap-2">
        <span aria-hidden className={`${dot} rounded-full bg-success`} />
        {band("meets")}
      </li>
      <li className="flex items-center gap-2">
        <span aria-hidden className={`${dot} rounded-sm bg-warning`} />
        {band("improving")}
      </li>
      <li className="flex items-center gap-2">
        <span aria-hidden className={`${dot} rotate-45 scale-90 rounded-sm bg-danger`} />
        {band("below")}
      </li>
      <li className="flex items-center gap-2">
        <span aria-hidden className={`${dot} rounded-full bg-muted`} />
        {band("provisional")}
      </li>
      <li className="flex items-center gap-2">
        <span aria-hidden className={`${dot} rounded-sm ring-[1.5px] ring-foreground`} />
        {t("oversight.map.key.inspection")}
      </li>
      <li className="flex items-center gap-2">
        <span aria-hidden className={`${dot} rounded-sm bg-danger`} />
        {t("oversight.map.key.emergency")}
      </li>
    </ul>
  );
}

function AlertRow({ alert, now, wall }: { alert: AlertSummary; now: string; wall: boolean }) {
  const { t } = useI18n();
  const { day, time } = useFmt();
  const words = useAlertText();
  const { title, detail } = words(alert);
  return (
    <li
      className={clsx(
        "relative grid items-center gap-x-3 gap-y-1 border-b border-separator last:border-b-0",
        wall
          ? "grid-cols-[auto_minmax(0,1fr)_auto] px-5 py-2.5"
          : "grid-cols-[auto_minmax(0,1fr)_auto] px-4 py-3",
      )}
    >
      {alert.pinned ? (
        <span aria-hidden className="absolute inset-y-2 start-0 w-1 -skew-x-12 bg-danger" />
      ) : null}
      <LevelChip level={alert.level} size={wall ? "lg" : "sm"} />
      <div className="min-w-0">
        <p className="truncate font-semibold">{title}</p>
        <p className={clsx("text-muted", wall ? "truncate text-lg" : "text-xs")}>
          {alert.restricted ? t("oversight.alert.restricted") : detail}
        </p>
      </div>
      <span className={clsx("whitespace-nowrap text-muted", wall ? "text-lg" : "text-xs")}>
        {sameDay(alert.since, now) ? time(alert.since) : day(alert.since)}
      </span>
    </li>
  );
}

function AlertsFeed({ data, now, wall }: { data: WallView; now: string; wall: boolean }) {
  const { t } = useI18n();
  const { n } = useFmt();
  return (
    <section className="min-w-0 rounded-lg bg-surface shadow-surface">
      <header
        className={clsx(
          "flex flex-wrap items-baseline justify-between gap-2",
          wall ? "px-5 pt-4" : "px-4 pt-4",
        )}
      >
        <h2 className={clsx("type-section-title", wall && "text-2xl")}>
          {t("oversight.wall.alerts")}
        </h2>
        <p className={clsx("text-muted", wall ? "text-lg" : "text-xs")}>
          {t("oversight.wall.alertsOpen", {
            open: n(data.alerts.open),
            serious: n(data.alerts.serious),
          })}
        </p>
      </header>
      {data.alerts.top.length ? (
        <ul className={wall ? "mt-1" : "mt-2"}>
          {data.alerts.top.slice(0, wall ? 4 : 5).map((a) => (
            <AlertRow key={a.id} alert={a} now={now} wall={wall} />
          ))}
        </ul>
      ) : (
        <p className={clsx("text-muted", wall ? "p-5 text-lg" : "p-4 text-sm")}>
          {t("oversight.wall.noAlerts")}
        </p>
      )}
    </section>
  );
}

function InspectionsToday({ data, wall }: { data: WallView; wall: boolean }) {
  const { t, td, text } = useI18n();
  const { n } = useFmt();
  const done = data.inspectionsToday.filter((i) => i.status === "done").length;
  return (
    <section className="min-w-0 rounded-lg bg-surface shadow-surface">
      <header
        className={clsx(
          "flex flex-wrap items-baseline justify-between gap-2",
          wall ? "px-5 pt-4" : "px-4 pt-4",
        )}
      >
        <h2 className={clsx("type-section-title", wall && "text-2xl")}>
          {t("oversight.wall.inspectionsToday")}
        </h2>
        <p className={clsx("text-muted", wall ? "text-lg" : "text-xs")}>
          {t("oversight.wall.inspectionsCount", {
            total: n(data.inspectionsToday.length),
            done: n(done),
          })}
        </p>
      </header>
      {data.inspectionsToday.length ? (
        <ul className={wall ? "mt-1" : "mt-2"}>
          {data.inspectionsToday.map((i) => (
            <li
              key={i.id}
              className={clsx(
                "grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 border-b border-separator last:border-b-0",
                wall ? "px-5 py-2.5" : "px-4 py-3",
              )}
            >
              <span className="font-semibold" dir="ltr">
                {i.time}
              </span>
              <div className="min-w-0">
                <p className="truncate font-semibold">{text(i.academy.name)}</p>
                <p
                  className={clsx(
                    "flex items-center gap-1.5 text-muted",
                    wall ? "text-lg" : "text-xs",
                  )}
                >
                  {td(`oversight.visit.kind.${i.kind}`, i.kind)}
                  <span aria-hidden>·</span>
                  {wall ? null : <InitialsTile initials={i.inspector.initials} size="sm" />}
                  {text(i.inspector.name)}
                </p>
              </div>
              <VisitChip size={wall ? "lg" : "sm"} status={i.status} />
            </li>
          ))}
        </ul>
      ) : (
        <p className={clsx("text-muted", wall ? "p-5 text-lg" : "p-4 text-sm")}>
          {t("oversight.wall.noInspections")}
        </p>
      )}
    </section>
  );
}

function Headline({ data, wall }: { data: WallView; wall: boolean }) {
  const { t } = useI18n();
  const { n } = useFmt();
  const words = usePrivacyText();
  const cell = clsx("min-w-0 rounded-lg bg-surface shadow-surface", wall ? "px-5 py-4" : "p-4");
  const label = clsx("text-muted", wall ? "text-lg" : "text-sm");
  const value = clsx("leading-none font-semibold", wall ? "mt-1.5 text-4xl" : "mt-1.5 text-2xl");
  const hint = clsx("text-muted", wall ? "mt-1.5 text-lg" : "mt-1 text-xs");
  return (
    <div
      className={clsx(
        "grid gap-3",
        wall
          ? "grid-cols-[minmax(0,2fr)_repeat(4,minmax(0,1fr))]"
          : "lg:grid-cols-[minmax(0,2fr)_repeat(4,minmax(0,1fr))] grid-cols-2",
      )}
    >
      <div className={clsx(cell, "col-span-2 lg:col-span-1")}>
        <p className={label}>
          {t("oversight.wall.bands", {
            scored: n(data.bands.scored),
            median: n(data.bands.median),
          })}
        </p>
        <div className={wall ? "mt-2" : "mt-3"}>
          <BandsBar mix={data.bands} />
        </div>
      </div>
      <div className={cell}>
        <p className={label}>{t("oversight.wall.findings")}</p>
        <p className={value}>{n(data.findings.open)}</p>
        <p className={hint}>
          {t("oversight.wall.findingsHint", {
            critical: n(data.findings.critical),
            major: n(data.findings.major),
          })}
        </p>
      </div>
      <div className={cell}>
        <p className={label}>{t("oversight.wall.cases")}</p>
        <p className={value}>{n(data.cases.open)}</p>
        <p className={hint}>{t("oversight.wall.casesHint", { appeals: data.cases.appeals })}</p>
      </div>
      <div className={cell}>
        <p className={label}>{t("oversight.wall.concerns")}</p>
        <p className={value}>{n(data.safeguarding.concernsRaised30Days)}</p>
        <p className={hint}>{t("oversight.wall.concernsHint")}</p>
      </div>
      <div className={cell}>
        <p className={label}>{t("oversight.wall.triaged")}</p>
        <p className={value}>
          <RateValue value={data.safeguarding.triagedOnTime} />
        </p>
        <p className={hint}>
          {data.safeguarding.triagedOnTime.kind === "value"
            ? t("oversight.wall.triagedHint", { base: n(data.safeguarding.triagedOnTime.base) })
            : words.rate(data.safeguarding.triagedOnTime)}
        </p>
      </div>
    </div>
  );
}

function Trouble({ data }: { data: WallView }) {
  const { t, text } = useI18n();
  const { time } = useFmt();
  if (data.connection !== "stale" && data.late.count === 0) return null;
  return (
    <div className="space-y-2">
      {data.connection === "stale" ? (
        <p
          className="flex items-center gap-2 rounded-md bg-warning-soft px-3 py-2 text-sm font-medium text-warning-soft-foreground"
          role="status"
        >
          <CloudSlash aria-hidden className="size-4 shrink-0" />
          {t("oversight.wall.stale", { time: time(data.asOf.at) })}
        </p>
      ) : null}
      {data.late.count > 0 && data.late.first ? (
        <p className="rounded-md bg-surface-secondary px-3 py-2 text-sm">
          {t("oversight.wall.late", {
            count: data.late.count,
            more: data.late.count - 1,
            academy: text(data.late.first.name),
          })}
        </p>
      ) : null}
    </div>
  );
}

/** The scope filter: every office in reach (two to five view options stay a segmented control). */
function ScopeSegment({
  session,
  value,
  onChange,
}: {
  session: OversightSession;
  value: string;
  onChange: (scope: string) => void;
}) {
  const { t, text } = useI18n();
  const offices = session.profile.organisation.offices.filter(
    (o) => session.reach.all || session.reach.officeIds.includes(o.id),
  );
  // One office in reach: there is nothing to choose between.
  if (offices.length < 2) return null;
  return (
    <Segment
      aria-label={t("oversight.scope.label")}
      selectedKey={value}
      size="sm"
      onSelectionChange={(key) => onChange(String(key))}
    >
      <Segment.Item id={ALL}>{t("oversight.scope.all")}</Segment.Item>
      {offices.map((o) => (
        <Segment.Item key={o.id} id={o.id}>
          {text(o.name)}
        </Segment.Item>
      ))}
    </Segment>
  );
}

/** The command centre inside the shell (a laptop). */
export function CommandCentreScreen({ session }: { session: OversightSession }) {
  const { t } = useI18n();
  const { longDate, time, ago } = useFmt();
  const navigate = useNavigate();
  const [scope, setScope] = useState(ALL);
  const wall = useWall(scope === ALL ? {} : { scope });
  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h1 className="type-page-title">{t("oversight.wall.title")}</h1>
          <p className="text-sm text-muted">
            {t("oversight.wall.subtitle", {
              date: longDate(session.now),
              time: time(session.now),
            })}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <ScopeSegment session={session} value={scope} onChange={setScope} />
          <Button size="sm" variant="secondary" onPress={() => void navigate("/wall")}>
            <ArrowUpRightFromSquare aria-hidden className="size-4 rtl:-scale-x-100" />
            {t("oversight.wall.openWall")}
          </Button>
        </div>
      </header>
      <QueryState query={wall} rows={8}>
        {(data) => (
          <WallBody
            data={data}
            session={session}
            updated={t("oversight.wall.updated", { ago: ago(data.asOf.at, session.now) })}
            wall={false}
          />
        )}
      </QueryState>
    </div>
  );
}

function WallBody({
  data,
  session,
  updated,
  wall,
}: {
  data: WallView;
  session: OversightSession;
  updated: string;
  wall: boolean;
}) {
  const { t } = useI18n();
  const marks = useMapMarks(data);
  const map = (
    <div className={clsx("flex min-w-0 flex-col gap-3", wall ? "h-full" : "")}>
      <div className={wall ? "min-h-0 flex-1" : "h-[26rem]"}>
        <LazyOversightMap
          ariaLabel={t("oversight.wall.mapLabel", { authority: session.authority.shortName })}
          clusters={marks.clusters}
          events={marks.events}
          view={session.profile.map}
          wall={wall}
        />
      </div>
      <MapKey wall={wall} />
    </div>
  );
  if (wall) {
    return (
      <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)_auto] gap-4">
        <div className="grid min-h-0 grid-cols-[minmax(0,22rem)_minmax(0,1fr)_minmax(0,32rem)] gap-4">
          <Counters data={data} wall />
          {map}
          <div className="flex min-h-0 flex-col gap-4 overflow-hidden">
            <AlertsFeed data={data} now={session.now} wall />
            <InspectionsToday data={data} wall />
          </div>
        </div>
        <Headline data={data} wall />
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <Trouble data={data} />
      <div className="flex items-center justify-end">
        <AsOfLine at={data.asOf.at}>{updated}</AsOfLine>
      </div>
      <Counters data={data} wall={false} />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        {map}
        <div className="space-y-4">
          <AlertsFeed data={data} now={session.now} wall={false} />
          <InspectionsToday data={data} wall={false} />
        </div>
      </div>
      <Headline data={data} wall={false} />
    </div>
  );
}

/**
 * The wall: the same picture alone on a large screen (1920 × 1080), no rail and no control that
 * needs a pointer besides the way back.
 */
export function WallScreen({ session }: { session: OversightSession }) {
  const { t, text } = useI18n();
  const { longDate, time, ago } = useFmt();
  const navigate = useNavigate();
  const wall = useWall();
  return (
    <div className="wall flex h-screen min-h-[48rem] flex-col">
      {session.environment === "beta" ? <BetaStrip /> : null}
      <div className="flex min-h-0 flex-1 flex-col gap-4 p-5">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex min-w-0 items-center gap-4">
            <InitialsTile initials={session.authority.brand.markInitials} size="lg" tone="brand" />
            <div className="min-w-0">
              <p className="truncate text-lg text-muted">{text(session.authority.name)}</p>
              <h1 className="type-page-title text-4xl">{t("oversight.wall.title")}</h1>
            </div>
          </div>
          <div className="flex items-center gap-5">
            <div className="text-end">
              <p className="text-2xl font-semibold">
                {longDate(session.now)} · {time(session.now)}
              </p>
              <p className="text-lg text-muted">
                {wall.data
                  ? wall.data.connection === "stale"
                    ? t("oversight.wall.stale", { time: time(wall.data.asOf.at) })
                    : t("oversight.wall.updatedLive", { ago: ago(wall.data.asOf.at, session.now) })
                  : ""}
              </p>
            </div>
            <Button
              isIconOnly
              aria-label={t("oversight.wall.leaveWall")}
              variant="ghost"
              onPress={() => void navigate("/")}
            >
              <Xmark aria-hidden className="size-5" />
            </Button>
          </div>
        </header>
        <QueryState query={wall} rows={10}>
          {(data) => <WallBody data={data} session={session} updated="" wall />}
        </QueryState>
      </div>
    </div>
  );
}
