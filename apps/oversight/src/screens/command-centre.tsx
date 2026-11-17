import type { AlertSummary, OversightSession, WallView } from "@academorix/oversight-api";
import { useWall } from "@academorix/oversight-api/react";
import { Display, ListCheck, TriangleExclamation, Xmark } from "@gravity-ui/icons";
import { Segment } from "@heroui-pro/react/segment";
import { Button } from "@heroui/react";
import { clsx } from "clsx";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router";

import { AuthorityMark } from "@/components/authority-mark";
import { EnvironmentStrip } from "@/components/environment-strip";
import {
  AsOfLine,
  BandShape,
  BandsBar,
  CountValue,
  PersonAvatar,
  LevelChip,
  QueryState,
  RateValue,
  SafetyValue,
  VisitChip,
  usePrivacyText,
} from "@/components/kit";
import { EntityLink } from "@/components/entity-link";
import { KpiTile, KpiTiles } from "@/components/kpi";
import { Notice } from "@/components/notice";
import { OfflineStrip, useOfflineBanner } from "@/components/offline-strip";
import { Widget } from "@/components/widget";
import { ActionLink } from "@/components/pressable";
import { LazyOversightMap, type MapCluster, type MapPin } from "@/components/map";
import { OfficeBandKey } from "@/components/map/office-key";
import { PageHeader, PageShell } from "@/components/kit-console/page-header";
import { useAddressValue } from "@/lib/address";
import { useDrawers } from "@/lib/drawer";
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

function Counters({ data, wall }: { data: WallView; wall: boolean }) {
  const { t } = useI18n();
  const { n, pct, time } = useFmt();
  const stale = data.connection === "stale";
  const at = stale ? t("oversight.wall.atTime", { time: time(data.asOf.at) }) : null;
  const liveFrom = at ?? t("oversight.wall.liveFrom", { count: data.live.reportingAcademies });
  return (
    <KpiTiles fill={wall} label={t("oversight.wall.counters")} layout={wall ? "stack" : "row"}>
      {wall ? (
        // On the wall the two live counters share one tile, under the line that says where they come from.
        <KpiTile wall label={liveFrom}>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <p className="kpi__value text-5xl leading-tight">{n(data.live.sessionsNow)}</p>
              <p className="text-lg text-muted">{t("oversight.wall.sessionsNow")}</p>
            </div>
            <div>
              <p className="kpi__value text-5xl leading-tight">
                <CountValue value={data.live.athletesNow} />
              </p>
              <p className="text-lg text-muted">{t("oversight.wall.athletesNow")}</p>
            </div>
          </div>
        </KpiTile>
      ) : (
        <>
          <KpiTile
            hint={liveFrom}
            label={t("oversight.wall.sessionsNow")}
            value={n(data.live.sessionsNow)}
          />
          <KpiTile
            hint={at ?? t("oversight.wall.everyFive")}
            label={t("oversight.wall.athletesNow")}
            value={<CountValue value={data.live.athletesNow} />}
          />
        </>
      )}
      <KpiTile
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
      <KpiTile
        hint={t("oversight.wall.staffHint", {
          verified: n(data.staffVerified.verified),
          total: n(data.staffVerified.of),
        })}
        label={t("oversight.wall.staffVerified")}
        value={pct(data.staffVerified.pct)}
        wall={wall}
      />
      <KpiTile
        hint={t("oversight.wall.last30")}
        label={t("oversight.wall.withinRatio")}
        value={<RateValue value={data.sessionsWithinRatio} />}
        wall={wall}
      />
    </KpiTiles>
  );
}

function useMapMarks(data: WallView): {
  wide: MapCluster[];
  clusters: MapCluster[];
  pins: MapPin[];
} {
  const { t, td, text } = useI18n();
  const names = useNames();
  return {
    wide: data.offices.map((o) => ({
      id: o.officeId,
      name: names.office(o.officeId),
      at: o.centre,
      count: o.academies,
      bands: o.bands,
    })),
    clusters: data.regions.map((r) => ({
      id: r.areaId,
      name: names.area(r.areaId),
      at: r.centre,
      count: r.academies,
      bands: r.bands,
    })),
    pins: [
      ...data.inspectionsToday.map((i) => ({
        id: `inspection:${i.id}`,
        at: i.place,
        kind: "inspection" as const,
        label: t("oversight.map.inspection", {
          academy: text(i.academy.name),
          time: i.time,
          status: td(`oversight.visit.status.${i.status}`, i.status),
        }),
      })),
      ...data.emergencies.map((e) => ({
        id: `emergency:${e.id}`,
        at: e.place,
        kind: "emergency" as const,
        label: td(`oversight.map.emergency.${e.kind}`, t("oversight.map.emergency.weather")),
      })),
    ],
  };
}

function MapKey({ wall }: { wall: boolean }) {
  const { t, band } = useI18n();
  return (
    <ul
      className={clsx("flex flex-wrap gap-x-5 gap-y-1.5 text-muted", wall ? "text-lg" : "text-xs")}
    >
      {/* The same shape per band as the bands bar's legend: never colour alone. */}
      {(["meets", "improving", "below", "provisional"] as const).map((b) => (
        <li key={b} className="flex items-center gap-2">
          <BandShape band={b} />
          {band(b)}
        </li>
      ))}
      <li className="flex items-center gap-2">
        <ListCheck aria-hidden className="size-3.5" />
        {t("oversight.map.key.inspection")}
      </li>
      <li className="flex items-center gap-2">
        <TriangleExclamation aria-hidden className="size-3.5 text-danger" />
        {t("oversight.map.key.emergency")}
      </li>
    </ul>
  );
}

const PANEL = "min-w-0 rounded-surface bg-surface shadow-surface";
/** On the wall the two lists share the column five to four and each shows whole rows only. */
const WALL_PANEL = "xl:flex xl:min-h-0 xl:flex-col xl:overflow-hidden";
/**
 * A column that wraps: a row that does not fit moves to a second column outside the box, so the
 * box shows whole rows and never a cut one. Only where the wall is one picture (xl): below that it
 * is a page that scrolls and every row shows.
 */
const WALL_ROWS = "xl:flex xl:min-h-0 xl:flex-1 xl:flex-col xl:flex-wrap xl:overflow-hidden";

/**
 * The rows of a wall list. On the wall (one picture, xl) a row that does not fit wraps to a column
 * outside the box where it is cut off: those rows are made `inert` (out of the tab order, out of
 * the accessibility tree) and a quiet line says how many are not shown. Below xl every row shows
 * and none is touched.
 */
function WallRows({
  wall,
  className,
  children,
}: {
  wall: boolean;
  className?: string;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const { n } = useFmt();
  const list = useRef<HTMLUListElement>(null);
  const [hidden, setHidden] = useState(0);
  useEffect(() => {
    const el = list.current;
    if (!el) return;
    const measure = () => {
      const box = el.getBoundingClientRect();
      const oneColumn = getComputedStyle(el).display !== "flex";
      let out = 0;
      for (const row of Array.from(el.children) as HTMLElement[]) {
        const r = row.getBoundingClientRect();
        // Outside the box: a column past its edge (either direction), or below its foot.
        const cut =
          !oneColumn &&
          (r.left >= box.right - 1 || r.right <= box.left + 1 || r.bottom > box.bottom + 1);
        row.inert = cut;
        if (cut) row.setAttribute("aria-hidden", "true");
        else row.removeAttribute("aria-hidden");
        if (cut) out += 1;
      }
      setHidden(out);
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  });
  return (
    <>
      <ul ref={list} className={className}>
        {children}
      </ul>
      {wall && hidden > 0 ? (
        <p className="hidden px-5 pb-3 text-lg text-muted xl:block">
          {t("oversight.wall.moreRows", { count: n(hidden) })}
        </p>
      ) : null}
    </>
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
          ? "w-full grid-cols-[auto_minmax(0,1fr)_auto] px-5 py-2.5"
          : "grid-cols-[auto_minmax(0,1fr)_auto] px-4 py-3",
      )}
    >
      {alert.pinned ? (
        <span aria-hidden className="absolute inset-y-2 start-0 w-1 -skew-x-12 bg-danger" />
      ) : null}
      <LevelChip level={alert.level} size={wall ? "lg" : "sm"} />
      <div className="min-w-0">
        <p className="truncate font-semibold">
          {alert.canOpen && !wall ? (
            <EntityLink entity={{ kind: "alert", id: alert.id }}>{title}</EntityLink>
          ) : (
            title
          )}
        </p>
        <p className={clsx("text-muted", wall ? "truncate text-lg" : "text-xs")}>
          {alert.restricted ? t("oversight.alert.restricted") : detail}
        </p>
      </div>
      <span
        className={clsx(
          "flex flex-col items-end whitespace-nowrap text-muted",
          wall ? "text-lg" : "text-xs",
        )}
      >
        <span>{sameDay(alert.since, now) ? time(alert.since) : day(alert.since)}</span>
        <span className="font-medium text-foreground">
          {alert.restricted
            ? t("oversight.wall.alertStatusLead")
            : t("oversight.wall.alertStatusOpen")}
        </span>
      </span>
    </li>
  );
}

function AlertsFeed({
  data,
  now,
  wall,
  seeAll = false,
}: {
  data: WallView;
  now: string;
  wall: boolean;
  /** The official may open the alerts page: the feed links to it. */
  seeAll?: boolean;
}) {
  const { t } = useI18n();
  const { n } = useFmt();
  return (
    <section className={clsx(PANEL, wall && WALL_PANEL, wall && "flex-[5_1_0%]")}>
      <header
        className={clsx(
          "flex flex-wrap items-baseline justify-between gap-2",
          wall ? "px-5 pt-4" : "px-4 pt-4",
        )}
      >
        <h2 className={clsx("type-section-title", wall && "text-2xl")}>
          {t("oversight.wall.alerts")}
          {wall ? null : (
            <span className="ms-2 text-muted tabular-nums">{n(data.alerts.open)}</span>
          )}
        </h2>
        <p className={clsx("flex items-baseline gap-3 text-muted", wall ? "text-lg" : "text-xs")}>
          <span>
            {t("oversight.wall.alertsOpen", {
              open: n(data.alerts.open),
              serious: n(data.alerts.serious),
            })}
          </span>
          {!wall && seeAll ? (
            <ActionLink href="/alerts">{t("oversight.wall.allAlerts")}</ActionLink>
          ) : null}
        </p>
      </header>
      {data.alerts.top.length ? (
        <WallRows className={clsx(wall ? "mt-1" : "mt-2", wall && WALL_ROWS)} wall={wall}>
          {data.alerts.top.slice(0, wall ? 6 : 5).map((a) => (
            <AlertRow key={a.id} alert={a} now={now} wall={wall} />
          ))}
        </WallRows>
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
    <section className={clsx(PANEL, wall && WALL_PANEL, wall && "flex-[4_1_0%]")}>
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
        <WallRows className={clsx(wall ? "mt-1" : "mt-2", wall && WALL_ROWS)} wall={wall}>
          {data.inspectionsToday.map((i) => (
            <li
              key={i.id}
              className={clsx(
                "grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-1 border-b border-separator last:border-b-0 sm:grid-cols-[auto_minmax(0,1fr)_auto]",
                wall && "w-full",
                wall ? "px-5 py-2.5" : "px-4 py-3",
              )}
            >
              <span className="font-semibold" dir="ltr">
                {i.time}
              </span>
              <div className="min-w-0">
                <p className="font-semibold sm:truncate">
                  {wall ? (
                    text(i.academy.name)
                  ) : (
                    <EntityLink entity={{ kind: "inspection", id: i.id }}>
                      {text(i.academy.name)}
                    </EntityLink>
                  )}
                </p>
                <p
                  className={clsx(
                    "flex flex-wrap items-center gap-x-1.5 text-muted",
                    wall ? "text-lg" : "text-xs",
                  )}
                >
                  {td(`oversight.visit.kind.${i.kind}`, i.kind)}
                  <span aria-hidden>·</span>
                  <PersonAvatar person={i.inspector} size={wall ? "md" : "sm"} />
                  {text(i.inspector.name)}
                </p>
              </div>
              <span className="col-start-2 justify-self-start sm:col-start-auto">
                <VisitChip size={wall ? "lg" : "sm"} status={i.status} />
              </span>
            </li>
          ))}
        </WallRows>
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
  return (
    <KpiTiles
      className="grid-cols-2 lg:grid-cols-[minmax(0,2fr)_repeat(4,minmax(0,1fr))]"
      label={t("oversight.wall.headline")}
      layout="grid"
    >
      <KpiTile
        className="col-span-2 lg:col-span-1"
        label={t("oversight.wall.bands", {
          scored: n(data.bands.scored),
          median: n(data.bands.median),
        })}
        wall={wall}
      >
        <div className={wall ? "text-lg" : undefined}>
          <BandsBar mix={data.bands} />
        </div>
      </KpiTile>
      <KpiTile
        hint={t("oversight.wall.findingsHint", {
          critical: n(data.findings.critical),
          major: n(data.findings.major),
        })}
        label={t("oversight.wall.findings")}
        value={n(data.findings.open)}
        wall={wall}
      />
      <KpiTile
        hint={t("oversight.wall.casesHint", { appeals: data.cases.appeals })}
        label={t("oversight.wall.cases")}
        value={n(data.cases.open)}
        wall={wall}
      />
      <KpiTile
        hint={t("oversight.wall.concernsHint")}
        label={t("oversight.wall.concerns")}
        value={<SafetyValue value={data.safeguarding.concernsRaised30Days} />}
        wall={wall}
      />
      {/* Only where triage times are part of the authority's links. */}
      {data.safeguarding.triagedOnTime ? (
        <KpiTile
          hint={
            data.safeguarding.triagedOnTime.kind === "value"
              ? t("oversight.wall.triagedHint", { base: n(data.safeguarding.triagedOnTime.base) })
              : words.rate(data.safeguarding.triagedOnTime)
          }
          label={t("oversight.wall.triaged")}
          value={<RateValue value={data.safeguarding.triagedOnTime} />}
          wall={wall}
        />
      ) : null}
    </KpiTiles>
  );
}

function Trouble({ data }: { data: WallView }) {
  const { t, text } = useI18n();
  const { time } = useFmt();
  if (data.connection !== "stale" && data.late.count === 0) return null;
  return (
    <div className="space-y-2">
      {data.connection === "stale" ? (
        <Notice
          kind="warning"
          role="status"
          title={t("oversight.wall.stale", { time: time(data.asOf.at) })}
        />
      ) : null}
      {data.late.count > 0 ? (
        <Notice
          kind="info"
          title={
            data.late.first
              ? t("oversight.wall.late", {
                  count: data.late.count,
                  more: data.late.count - 1,
                  academy: text(data.late.first.name),
                })
              : t("oversight.wall.lateUnnamed", { count: data.late.count })
          }
        />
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
    <div className="max-w-full overflow-x-auto">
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
    </div>
  );
}

/** The command centre inside the shell (a laptop). */
export function CommandCentreScreen({ session }: { session: OversightSession }) {
  const { t } = useI18n();
  const { longDate, time, ago } = useFmt();
  const navigate = useNavigate();
  // The office is in the address (`?scope=<office id>`), as on the Overview.
  const [scopeParam, setScopeParam] = useAddressValue("scope");
  const scope =
    session.profile.organisation.offices.find(
      (o) => o.id === scopeParam && (session.reach.all || session.reach.officeIds.includes(o.id)),
    )?.id ?? ALL;
  const setScope = (next: string) => setScopeParam(next === ALL ? null : next);
  const wall = useWall(scope === ALL ? {} : { scope });
  return (
    <PageShell variant="list">
      <PageHeader
        actions={
          <div className="flex max-w-full min-w-0 flex-wrap items-center gap-3">
            <ScopeSegment session={session} value={scope} onChange={setScope} />
            <Button size="sm" variant="secondary" onPress={() => void navigate("/wall")}>
              <Display aria-hidden className="size-4" />
              {t("oversight.wall.openWall")}
            </Button>
          </div>
        }
        description={
          <p className="text-sm text-muted">
            {t("oversight.wall.subtitle", {
              date: longDate(session.now),
              time: time(session.now),
            })}
          </p>
        }
        title={t("oversight.wall.title")}
      />
      <QueryState query={wall} rows={8} surface="wall">
        {(data) => (
          <WallBody
            data={data}
            session={session}
            updated={t("oversight.wall.updated", { ago: ago(data.asOf.at, session.now) })}
            wall={false}
          />
        )}
      </QueryState>
    </PageShell>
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
  const { open } = useDrawers();
  const marks = useMapMarks(data);
  const map = (
    <div className={clsx("flex min-w-0 flex-col gap-3", wall ? "xl:h-full xl:min-h-0" : "")}>
      <div className={wall ? "h-[32rem] xl:h-auto xl:min-h-80 xl:flex-1" : "h-[26rem]"}>
        <LazyOversightMap
          ariaLabel={t("oversight.wall.mapLabel", { authority: session.authority.shortName })}
          clusters={marks.clusters}
          pins={marks.pins}
          view={session.profile.map}
          wall={wall}
          wide={marks.wide}
          onSelect={(kind, id) => {
            if (kind === "wide") open({ kind: "office", id });
            else if (kind === "cluster") open({ kind: "area", id });
            else if (id.startsWith("inspection:"))
              open({ kind: "inspection", id: id.slice("inspection:".length) });
          }}
        />
      </div>
      {/* Where nobody can point at a ring the offices are printed in words: beside the map, never over it. */}
      {wall ? <OfficeBandKey offices={marks.wide} /> : null}
      <MapKey wall={wall} />
    </div>
  );
  if (wall) {
    return (
      // The wall is one fixed picture on a large screen; on a narrower one it becomes a page that scrolls.
      <div className="grid gap-4 xl:min-h-0 xl:flex-1 xl:grid-rows-[minmax(0,1fr)_auto]">
        <div className="grid gap-4 xl:min-h-0 xl:grid-cols-[minmax(0,22rem)_minmax(0,1fr)_minmax(0,32rem)]">
          <Widget>
            <Counters data={data} wall />
          </Widget>
          <Widget>{map}</Widget>
          <div className="flex flex-col gap-4 xl:min-h-0">
            <Widget>
              <AlertsFeed data={data} now={session.now} wall />
            </Widget>
            <Widget>
              <InspectionsToday data={data} wall />
            </Widget>
          </div>
        </div>
        <Widget>
          <Headline data={data} wall />
        </Widget>
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <Widget>
        <Trouble data={data} />
      </Widget>
      <div className="flex items-center justify-end">
        <AsOfLine at={data.asOf.at}>{updated}</AsOfLine>
      </div>
      <Widget>
        <Counters data={data} wall={false} />
      </Widget>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Widget>{map}</Widget>
        <div className="space-y-4">
          <Widget>
            <AlertsFeed
              data={data}
              now={session.now}
              seeAll={session.can.sections.includes("alerts")}
              wall={false}
            />
          </Widget>
          <Widget>
            <InspectionsToday data={data} wall={false} />
          </Widget>
        </div>
      </div>
      <Widget>
        <Headline data={data} wall={false} />
      </Widget>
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
  const offline = useOfflineBanner() !== null;
  return (
    <div className="wall flex min-h-screen flex-col xl:h-screen xl:min-h-[67.5rem] xl:max-[1699px]:min-h-[78rem]">
      {/* One strip: no connection is the more severe and takes the place of the beta notice. */}
      {offline ? (
        <OfflineStrip large />
      ) : session.environment === "beta" ? (
        <EnvironmentStrip environment={session.environment} large />
      ) : null}
      <div className="flex flex-1 flex-col gap-4 p-4 sm:p-5 xl:min-h-0">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex min-w-0 items-center gap-4">
            <AuthorityMark authority={session.authority} size="lg" tone="brand" />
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
