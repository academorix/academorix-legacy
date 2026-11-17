import type {
  BriefItem,
  OverviewPeriod,
  OverviewView,
  OversightSession,
} from "@academorix/oversight-api";
import { useOverview } from "@academorix/oversight-api/react";
import { AreaChart } from "@heroui-pro/react/area-chart";
import { BarChart } from "@heroui-pro/react/bar-chart";
import { PromptSuggestion } from "@heroui-pro/react/prompt-suggestion";
import { Segment } from "@heroui-pro/react/segment";
import { Button } from "@heroui/react";
import type { ReactNode } from "react";
import { useNavigate } from "react-router";

import { AiMark } from "@/components/ai-mark";
import { ChartFigure } from "@/components/chart-figure";
import { EntityLink } from "@/components/entity-link";
import { ExportMenu, useSurfaceExport, type SurfaceExport } from "@/components/export-menu";
import { ExportStatusSheet } from "@/components/export-run";
import { KpiTile, KpiTiles, type KpiMenu, Stat } from "@/components/kpi";
import {
  AsOfLine,
  BAND_ORDER,
  BandsBar,
  CountValue,
  DataBar,
  Panel,
  QueryState,
  RateValue,
  SafetyValue,
  ToneChip,
  usePrivacyText,
  useSafetyText,
} from "@/components/kit";
import { useAssistantPanel } from "@/lib/assistant";
import { useAddressValue } from "@/lib/address";
import { PageHeader, PageShell } from "@/components/kit-console/page-header";
import { useFmt } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useNames } from "@/lib/names";
import { isBuilt } from "@/lib/nav";
import { OverviewFirstRun } from "@/screens/overview-first-run";
import { Clock, House } from "@gravity-ui/icons";
import { Code } from "@/components/public-layout";
import { Notice } from "@/components/notice";
import { Widget } from "@/components/widget";

/*
 * The national overview (design canvas, board CcOverview): the standing picture for the head of
 * licensing and the chairman, worked out each night. Every figure about children arrives already
 * suppressed; the filters only choose a period and an office inside the official's reach.
 */

const ALL = "all";
const PERIODS: readonly OverviewPeriod[] = ["30d", "term", "year"];

function Kpis({ data }: { data: OverviewView }) {
  const { t } = useI18n();
  const { n, pct } = useFmt();
  const words = usePrivacyText();
  const assistant = useAssistantPanel();
  const k = data.kpis;
  // "Explain this number" only where the Assistant is on and the server has a question for the
  // figure; a figure it cannot explain gets no menu.
  const explain = (figure: keyof typeof EXPLAINS, label: string): KpiMenu | undefined =>
    assistant.enabled && assistant.offers(EXPLAINS[figure])
      ? {
          label: t("oversight.assistant.kpiMenu", { label }),
          items: [
            {
              id: "explain",
              label: t("oversight.assistant.explain"),
              icon: <AiMark className="h-3.5 w-auto" />,
              onAction: () => void assistant.askSuggestion(EXPLAINS[figure]),
            },
          ],
        }
      : undefined;
  return (
    <KpiTiles label={t("oversight.overview.kpis")}>
      <KpiTile
        hint={t("oversight.overview.kpi.academiesHint", {
          count_licensed: n(k.academies.licensed),
          applicants: n(k.academies.applicants),
        })}
        label={t("oversight.overview.kpi.academies")}
        value={n(k.academies.total)}
      />
      <KpiTile
        hint={t("oversight.overview.kpi.licensedHint", { count: k.licensed.expiringIn30Days })}
        label={t("oversight.overview.kpi.licensed")}
        menu={explain("licensed", t("oversight.overview.kpi.licensed"))}
        value={n(k.licensed.licensed)}
      />
      <KpiTile
        hint={t("oversight.overview.kpi.athletesHint", {
          girls: words.rate(k.athletes.girlsShare),
          boys: words.rate(k.athletes.boysShare),
        })}
        label={t("oversight.overview.kpi.athletes")}
        menu={explain("athletes", t("oversight.overview.kpi.athletes"))}
        value={<CountValue value={k.athletes.total} />}
      />
      <KpiTile
        hint={t("oversight.overview.kpi.staffHint", {
          verified: n(k.staffVerified.verified),
          total: n(k.staffVerified.of),
          soon: n(k.staffVerified.expiringSoon),
        })}
        label={t("oversight.overview.kpi.staff")}
        menu={explain("staff", t("oversight.overview.kpi.staff"))}
        value={pct(k.staffVerified.pct)}
      />
      <KpiTile
        hint={t("oversight.overview.kpi.medianHint", {
          scored: n(k.medianScore.scored),
          provisional: n(k.medianScore.provisional),
        })}
        label={t("oversight.overview.kpi.median")}
        value={n(k.medianScore.median)}
      />
    </KpiTiles>
  );
}

/** The figures of the headline row the Assistant can explain, each by the server's own question. */
const EXPLAINS = {
  licensed: "licences_expiring",
  athletes: "athletes_by_sport",
  staff: "first_aid_expired",
} as const;

/** The questions a headline of the brief leads to. A headline with none offers no action. */
const BRIEF_QUESTION: Partial<Record<BriefItem["kind"], string>> = {
  licences_expiring: "licences_expiring",
  sport_growth: "athletes_by_sport",
};
const BRIEF_DRAFT = "draft_monthly_brief";

/**
 * The Assistant's brief (ui.md "The Assistant's fixed places": a brief card at the top of the
 * overview): three headlines from the night's figures and up to three suggested actions. An
 * action opens the Assistant's panel with that question asked; nothing is sent or changed.
 */
function Brief({ brief }: { brief: NonNullable<OverviewView["brief"]> }) {
  const { t, td } = useI18n();
  const { time, day, n } = useFmt();
  const names = useNames();
  const assistant = useAssistantPanel();
  const sentence = (item: BriefItem) => {
    const p = item.params;
    const values: Record<string, string | number> = { ...p };
    if (typeof p.date === "string") values.date = day(p.date);
    if (typeof p.officeId === "string") values.office = names.office(p.officeId);
    if (typeof p.sport === "string") values.sport = td(`oversight.sport.${p.sport}`, p.sport);
    if (typeof p.athletes === "number") values.athletes = n(p.athletes);
    return td(`oversight.brief.${item.kind}.text`, "", values);
  };
  const wanted = [...brief.items.map((item) => BRIEF_QUESTION[item.kind]), BRIEF_DRAFT].filter(
    (id): id is string => Boolean(id),
  );
  const actions = (assistant.availability?.enabled ? assistant.availability.suggestions : [])
    .filter((s) => wanted.includes(s.id))
    .sort((a, b) => wanted.indexOf(a.id) - wanted.indexOf(b.id))
    .slice(0, 3);
  return (
    <section className="rounded-surface border border-(--ai-ink)/40 bg-surface p-4 sm:p-5">
      <header className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1">
        <AiMark className="h-4 w-auto" />
        <h2 className="type-section-title">{t("oversight.brief.title")}</h2>
        <p className="text-xs text-muted">
          {t("oversight.brief.from", { time: time(brief.from) })}
        </p>
      </header>
      <p className="mb-2 font-semibold">
        {t("oversight.brief.lead", { count: brief.items.length })}
      </p>
      <ul className="list-disc space-y-1.5 ps-5">
        {brief.items.map((item) => (
          <li key={item.id}>{sentence(item)}</li>
        ))}
      </ul>
      {actions.length ? (
        <PromptSuggestion
          aria-label={t("oversight.assistant.suggestions")}
          className="mt-4"
          role="group"
        >
          <PromptSuggestion.Items className="lg:grid-cols-3!">
            {actions.map((s) => (
              <PromptSuggestion.Item
                key={s.id}
                isDisabled={assistant.isAsking}
                onPress={() => void assistant.askSuggestion(s.id)}
              >
                <span className="min-w-0">
                  {assistant.words(s)}
                  {s.kind === "draft" ? (
                    <span className="text-xs text-muted">
                      {" "}
                      · {t("oversight.assistant.draftTag")}
                    </span>
                  ) : null}
                </span>
              </PromptSuggestion.Item>
            ))}
          </PromptSuggestion.Items>
        </PromptSuggestion>
      ) : null}
    </section>
  );
}

/** What an export of one of the overview's figures carries: the page's period and, when one is chosen, its office. */
const figureFilters = (data: OverviewView): Record<string, string> => ({
  period: data.period.key,
  ...(data.scope ? { scope: data.scope } : {}),
});

function Bands({ data, session }: { data: OverviewView; session: OversightSession }) {
  const { t, band } = useI18n();
  const { n, time } = useFmt();
  const navigate = useNavigate();
  const bandsExport = useSurfaceExport(session, "bands", { filters: figureFilters(data) });
  const b = data.bands;
  const total = b.total;
  return (
    <Panel aside={<AsOfLine at={data.asOf.at} />} title={t("oversight.overview.bands")}>
      <ChartFigure
        csv={{ exporting: bandsExport }}
        extra={[
          {
            id: "open",
            label: t("oversight.overview.bandsMenu.open", { count: total }),
            icon: <House aria-hidden className="size-4" />,
            onAction: () =>
              void navigate(data.scope ? `/academies?scope=${data.scope}` : "/academies"),
          },
        ]}
        how={session.can.sections.includes("academies") ? "/standards/score" : undefined}
        menuLabel={t("oversight.overview.bandsMenu")}
        summary={t("oversight.overview.bandsSummary", {
          total: n(total),
          mix: BAND_ORDER.map((key) => `${band(key)} ${n(b[key])}`).join(", "),
          time: time(data.asOf.at),
        })}
        table={{
          head: [
            t("oversight.overview.bandsTable.band"),
            t("oversight.overview.bandsTable.academies"),
          ],
          rows: [
            ...BAND_ORDER.map((key) => [band(key), n(b[key])]),
            [t("oversight.overview.bandsTable.total"), n(total)],
          ],
        }}
        title={t("oversight.overview.bands")}
      >
        <BandsBar large mix={b} />
      </ChartFigure>
      <div className="mt-5 grid grid-cols-3 gap-4">
        <Stat
          hint={t("oversight.overview.scoredHint")}
          label={t("oversight.overview.scored")}
          value={n(b.scored)}
        />
        <Stat
          hint={t("oversight.overview.movedHint", {
            up: n(b.movedThisMonth.up),
            down: n(b.movedThisMonth.down),
          })}
          label={t("oversight.overview.moved")}
          value={n(b.movedThisMonth.total)}
        />
        <Stat
          hint={t("oversight.overview.byGateHint", { below: n(b.below) })}
          label={t("oversight.overview.byGate")}
          value={n(b.belowByGate)}
        />
      </div>
      <ExportStatusSheet run={bandsExport} />
    </Panel>
  );
}

function Expiring({ data }: { data: OverviewView }) {
  const { t, td, text } = useI18n();
  const { n, day } = useFmt();
  const names = useNames();
  const navigate = useNavigate();
  const e = data.expiring;
  return (
    <Panel
      aside={<span className="text-2xl leading-none type-figure">{n(e.total)}</span>}
      title={t("oversight.overview.expiring")}
    >
      {e.featured ? (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-control bg-surface-secondary p-3">
          <div className="min-w-0">
            <p className="font-semibold">
              <EntityLink entity={{ kind: "academy", id: e.featured.academy.id }}>
                {text(e.featured.academy.name)}
              </EntityLink>
            </p>
            <p className="text-xs text-muted">
              {names.area(e.featured.areaId)} ·{" "}
              {td(`oversight.sport.${e.featured.sport}`, e.featured.sport)} ·{" "}
              <Code>{e.featured.licenceNumber}</Code> ·{" "}
              {td(`oversight.through.${e.featured.reportsThrough}`, e.featured.reportsThrough)}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <ToneChip
              icon={Clock}
              label={t("oversight.overview.expires", { date: day(e.featured.expires) })}
              tone="warning"
            />
            <span className="text-xs text-muted">
              {td(`oversight.renewal.${e.featured.renewal}`, e.featured.renewal)}
            </span>
          </div>
        </div>
      ) : null}
      <KpiTiles
        className="grid-cols-2 @min-[560px]:grid-cols-4"
        label={t("oversight.overview.expiring")}
        layout="grid"
      >
        {e.buckets.map((b) => (
          <KpiTile
            key={b.to}
            nested
            label={t("oversight.overview.toDate", { date: day(b.to) })}
            value={n(b.count)}
          />
        ))}
      </KpiTiles>
      {/* The list behind this button arrives with the academies screen. */}
      {e.total > 0 && isBuilt("/academies") ? (
        <Button
          className="mt-4"
          size="sm"
          variant="secondary"
          onPress={() => void navigate("/academies?status=expiring")}
        >
          {t("oversight.overview.seeAll", { count: e.total })}
        </Button>
      ) : null}
    </Panel>
  );
}

/** Charts keep a physical left-to-right axis in every language, as a printed chart does. */
function Ltr({ children }: { children: ReactNode }) {
  // rtl-physical: a score or time axis reads left to right in Arabic too.
  return (
    <div className="min-w-0" dir="ltr">
      {children}
    </div>
  );
}

const BINS = ["30", "40", "50", "60", "70", "80", "90"];

function ScoresByOffice({ data, session }: { data: OverviewView; session: OversightSession }) {
  const { t } = useI18n();
  const { n } = useFmt();
  const names = useNames();
  // Each office's histogram exports its own table: the surface of the figure, narrowed to that office.
  const exporting = useSurfaceExport(session, "overview_offices", {
    filters: figureFilters(data),
  });
  const forOffice = (officeId: string): SurfaceExport => ({
    ...exporting,
    run: (format, start) =>
      exporting.run(format, { ...start, filters: { ...figureFilters(data), scope: officeId } }),
  });
  return (
    <Panel aside={<AsOfLine at={data.asOf.at} />} title={t("oversight.overview.scoresByOffice")}>
      <div className="grid gap-5 md:grid-cols-3">
        {data.scoresByOffice.map((o) => {
          const office = names.office(o.officeId);
          const mode = o.modeBin;
          const ranges = BINS.map((from, i) =>
            i === BINS.length - 1 ? `${from}\u2013100` : `${from}\u2013${Number(BINS[i + 1]) - 1}`,
          );
          const params = {
            office,
            academies: n(o.academies),
            scored: n(o.scored),
            median: n(o.median),
          };
          return (
            <div key={o.officeId} className="min-w-0">
              <div className="flex items-baseline justify-between gap-2">
                <p className="truncate font-semibold">
                  <EntityLink entity={{ kind: "office", id: o.officeId }}>{office}</EntityLink>
                </p>
                <p className="text-sm whitespace-nowrap">
                  <span className="text-muted">{t("oversight.overview.median")}</span>{" "}
                  <b className="font-semibold">{n(o.median)}</b>
                </p>
              </div>
              <p className="mb-2 text-xs text-muted">
                {t("oversight.overview.officeCount", {
                  academies: n(o.academies),
                  scored: n(o.scored),
                })}
              </p>
              <ChartFigure
                csv={{ exporting: forOffice(o.officeId) }}
                how="/standards/score"
                summary={
                  o.histogram[mode]
                    ? t("oversight.overview.histogramSummary", {
                        ...params,
                        range: ranges[mode]!,
                        count: o.histogram[mode]!,
                      })
                    : t("oversight.overview.histogramSummaryNone", params)
                }
                table={{
                  head: [
                    t("oversight.overview.histogramRange"),
                    t("oversight.overview.bandsTable.academies"),
                  ],
                  rows: o.histogram.map((count, i) => [ranges[i]!, n(count)]),
                }}
                title={t("oversight.overview.histogramTitle", { office })}
              >
                <Ltr>
                  <BarChart
                    data={o.histogram.map((count, i) => ({ bin: BINS[i]!, count }))}
                    height={120}
                  >
                    <BarChart.XAxis dataKey="bin" tickMargin={6} />
                    <BarChart.Bar
                      dataKey="count"
                      fill="var(--mark)"
                      isAnimationActive={false}
                      maxBarSize={22}
                      radius={[2, 2, 0, 0]}
                    />
                  </BarChart>
                </Ltr>
              </ChartFigure>
            </div>
          );
        })}
      </div>
      <p className="mt-3 text-xs text-muted">{t("oversight.overview.scoresNote")}</p>
      <ExportStatusSheet run={exporting} />
    </Panel>
  );
}

function Participation({ data }: { data: OverviewView }) {
  const { t, td } = useI18n();
  const words = usePrivacyText();
  const share = (r: OverviewView["bySport"][number]["share"]) => (r.kind === "value" ? r.pct : 0);
  // Bars are drawn against the largest row of their own list, so the longest fills the track.
  const top = (rows: readonly { share: OverviewView["bySport"][number]["share"] }[]) =>
    Math.max(1, ...rows.map((r) => share(r.share)));
  const sportTop = top(data.bySport);
  const ageTop = top(data.byAge);
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Panel title={t("oversight.overview.bySport")}>
        <ul className="space-y-3">
          {data.bySport.map((row) => {
            const name =
              row.sport === null
                ? t("oversight.overview.moreSports", { count: row.moreSports ?? 0 })
                : td(`oversight.sport.${row.sport}`, row.sport);
            return (
              <li
                key={row.sport ?? "more"}
                className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)_auto] items-center gap-3 text-sm"
              >
                <span className="wrap-break-word">{name}</span>
                <DataBar
                  label={t("oversight.overview.shareLabel", { name, share: words.rate(row.share) })}
                  share={(share(row.share) / sportTop) * 100}
                />
                <span className="flex items-center gap-2 whitespace-nowrap">
                  <b className="font-semibold">
                    <CountValue value={row.athletes} />
                  </b>
                  <span className="text-muted">
                    <RateValue value={row.share} />
                  </span>
                  {row.growthPct ? (
                    <span className="text-xs text-success" dir="ltr">
                      {t("oversight.overview.growth", { pct: row.growthPct })}
                    </span>
                  ) : null}
                </span>
              </li>
            );
          })}
        </ul>
      </Panel>
      <Panel title={t("oversight.overview.byAge")}>
        <ul className="space-y-3">
          {data.byAge.map((row) => {
            const name = t(`oversight.age.${row.band}`);
            return (
              <li
                key={row.band}
                className="grid grid-cols-[minmax(0,6rem)_minmax(0,1fr)_auto] items-center gap-3 text-sm"
              >
                <span>{name}</span>
                <DataBar
                  label={t("oversight.overview.shareLabel", { name, share: words.rate(row.share) })}
                  share={(share(row.share) / ageTop) * 100}
                />
                <span className="flex items-center gap-2 whitespace-nowrap">
                  <b className="font-semibold">
                    <CountValue value={row.athletes} />
                  </b>
                  <span className="text-muted">
                    <RateValue value={row.share} />
                  </span>
                </span>
              </li>
            );
          })}
        </ul>
        <div className="mt-4 grid grid-cols-2 gap-4 border-t border-separator pt-4">
          <Stat
            hint={<RateValue value={data.byGender.girlsShare} />}
            label={t("oversight.overview.girls")}
            value={<CountValue value={data.byGender.girls} />}
          />
          <Stat
            hint={<RateValue value={data.byGender.boysShare} />}
            label={t("oversight.overview.boys")}
            value={<CountValue value={data.byGender.boys} />}
          />
        </div>
        <p className="mt-3 text-xs text-muted">{t("oversight.privacy.note")}</p>
      </Panel>
    </div>
  );
}

function Safety({ data }: { data: OverviewView }) {
  const { t } = useI18n();
  const { n } = useFmt();
  const words = useSafetyText();
  const s = data.safety;
  return (
    <Panel title={t("oversight.overview.safety")}>
      <div className="mb-4">
        <Notice title={t("oversight.safeguarding.notice")} />
      </div>
      <div className="grid grid-cols-2 gap-x-4 gap-y-5 md:grid-cols-3">
        <Stat
          hint={t("oversight.overview.incidentsHint", {
            injury: words(s.incidents.injury),
            illness: words(s.incidents.illness),
            behaviour: words(s.incidents.behaviour),
            nearMiss: words(s.incidents.nearMiss),
          })}
          label={t("oversight.overview.incidents")}
          value={<SafetyValue value={s.incidents.total} />}
        />
        <Stat
          hint={t("oversight.overview.signedOffHint", { total: words(s.incidents.total) })}
          label={t("oversight.overview.signedOff")}
          value={<RateValue value={s.signedOffInTime} />}
        />
        <Stat
          hint={t("oversight.overview.ratioHint", { count: s.reportingAcademies })}
          label={t("oversight.wall.withinRatio")}
          value={<RateValue value={s.sessionsWithinRatio} />}
        />
        <Stat
          hint={t("oversight.wall.last30")}
          label={t("oversight.wall.concerns")}
          value={<SafetyValue value={s.concernsRaised30Days} />}
        />
        {/* Only where triage times are part of the authority's links. */}
        {s.triagedOnTime ? (
          <Stat
            hint={
              s.triagedOnTime.kind === "value"
                ? t("oversight.wall.triagedHint", { base: n(s.triagedOnTime.base) })
                : null
            }
            label={t("oversight.wall.triaged")}
            value={<RateValue value={s.triagedOnTime} />}
          />
        ) : null}
        <Stat
          hint={s.referrals.allWithinTime ? t("oversight.overview.referralsHint") : null}
          label={t("oversight.overview.referrals")}
          value={<SafetyValue value={s.referrals.made} />}
        />
      </div>
      <p className="mt-4 text-xs text-muted">
        {t("oversight.overview.safetyFoot", {
          alerts: words(s.emergencyAlertsToday),
          withLead: n(s.academiesWithLead.withLead),
          total: n(s.academiesWithLead.of),
        })}
      </p>
    </Panel>
  );
}

function Work({ data }: { data: OverviewView }) {
  const { t } = useI18n();
  const { n, list } = useFmt();
  const names = useNames();
  const i = data.inspections;
  const c = data.cases;
  return (
    <Panel title={t("oversight.overview.inspections")}>
      <div className="grid grid-cols-2 gap-x-4 gap-y-5 md:grid-cols-3">
        <Stat
          hint={t("oversight.overview.inspectionsHint", {
            done: n(i.done),
            today: n(i.today),
            unannounced: n(i.unannounced),
          })}
          label={t("oversight.overview.inspectionsMonth")}
          value={n(i.thisMonth)}
        />
        <Stat
          hint={t("oversight.overview.findingsHint", {
            academies: n(i.openFindings.academies),
            critical: n(i.openFindings.critical),
            major: n(i.openFindings.major),
            minor: n(i.openFindings.minor),
          })}
          label={t("oversight.wall.findings")}
          value={n(i.openFindings.total)}
        />
        <Stat
          hint={list(
            i.correctiveOverdue.byOffice
              .filter((o) => o.count > 0)
              .map((o) => `${names.office(o.officeId)} ${n(o.count)}`),
          )}
          label={t("oversight.overview.corrective")}
          value={n(i.correctiveOverdue.total)}
        />
      </div>
      <div className="mt-5 border-t border-separator pt-4">
        <p className="mb-3 font-semibold">
          {t("oversight.overview.casesOpen", { count: n(c.open) })}
        </p>
        <ul className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
          <li>
            {t("oversight.case.step.notice")} <b className="font-semibold">{n(c.notice)}</b>
          </li>
          <li>
            {t("oversight.case.step.warning")} <b className="font-semibold">{n(c.warning)}</b>
          </li>
          <li>
            {t("oversight.case.step.fineReference")}{" "}
            <b className="font-semibold">{n(c.fineReference)}</b>
          </li>
          <li>
            {t("oversight.case.step.measure")} <b className="font-semibold">{n(c.measure)}</b>
          </li>
        </ul>
        <p className="mt-2 text-xs text-muted">
          {t("oversight.wall.casesHint", { appeals: c.appeals })}
        </p>
      </div>
    </Panel>
  );
}

function Trend({ data, session }: { data: OverviewView; session: OversightSession }) {
  const { t } = useI18n();
  const { month, monthYear, n, change } = useFmt();
  const exporting = useSurfaceExport(session, "overview_trend", { filters: figureFilters(data) });
  const pack = data.trend.find((p) => p.packChange);
  const first = data.trend[0];
  const last = data.trend[data.trend.length - 1];
  return (
    <Panel title={t("oversight.overview.trend")}>
      <ChartFigure
        csv={{ exporting }}
        how="/standards/score"
        summary={
          first && last
            ? t("oversight.overview.trendSummary", {
                from: monthYear(first.month),
                to: monthYear(last.month),
                first: n(first.median),
                last: n(last.median),
                change: change(first.median, last.median),
              })
            : t("oversight.overview.trend")
        }
        table={{
          head: [t("oversight.chart.month"), t("oversight.overview.median")],
          rows: data.trend.map((p) => [monthYear(p.month), n(p.median)]),
        }}
        title={t("oversight.overview.trend")}
      >
        <Ltr>
          <AreaChart
            data={data.trend.map((p) => ({ month: month(p.month), median: p.median }))}
            height={200}
          >
            <AreaChart.Grid vertical={false} />
            <AreaChart.XAxis dataKey="month" minTickGap={16} tickMargin={8} />
            <AreaChart.YAxis domain={[40, 100]} width={36} />
            <AreaChart.Area
              dataKey="median"
              dot
              fill="transparent"
              isAnimationActive={false}
              name={t("oversight.overview.median")}
              stroke="var(--mark)"
              strokeWidth={2}
              type="monotone"
            />
            <AreaChart.Tooltip content={<AreaChart.TooltipContent />} />
          </AreaChart>
        </Ltr>
      </ChartFigure>
      <p className="mt-3 text-xs text-muted">
        {pack
          ? t("oversight.overview.trendPack", {
              version: pack.packChange ?? "",
              month: month(pack.month),
            })
          : t("oversight.overview.trendNote")}
      </p>
      <ExportStatusSheet run={exporting} />
    </Panel>
  );
}

/**
 * On an authority's first day (the session's `setup`) there are no figures to ask for: the
 * first-day view stands in the overview's place (board CcFirstRun).
 */
export function OverviewScreen({ session }: { session: OversightSession }) {
  return session.setup ? (
    <OverviewFirstRun session={session} />
  ) : (
    <OverviewFigures session={session} />
  );
}

function OverviewFigures({ session }: { session: OversightSession }) {
  const { t, td, text, band } = useI18n();
  const { n, pct, date } = useFmt();
  const names = useNames();
  const privacy = usePrivacyText();
  const safety = useSafetyText();
  const offices = session.profile.organisation.offices.filter(
    (o) => session.reach.all || session.reach.officeIds.includes(o.id),
  );
  // The period and the office are in the address (`?period=term&scope=<office id>`): a reload or
  // a colleague's link opens the same view. A value the address cannot hold falls back.
  const [periodParam, setPeriodParam] = useAddressValue("period");
  const [scopeParam, setScopeParam] = useAddressValue("scope");
  const period = PERIODS.find((p) => p === periodParam) ?? "30d";
  const scope = offices.find((o) => o.id === scopeParam)?.id ?? ALL;
  const setPeriod = (next: OverviewPeriod) => setPeriodParam(next === "30d" ? null : next);
  const setScope = (next: string) => setScopeParam(next === ALL ? null : next);
  const overview = useOverview({ period, ...(scope === ALL ? {} : { scope }) });
  const data = overview.data;
  // The figures on the screen as a file: section, measure, value. A figure about children is
  // cut or banded as the screen shows it; a safety count is the server's own band.
  const exportOverview = data
    ? () => {
        const d = data;
        const k = d.kpis;
        const kpis = t("oversight.overview.kpis");
        const rows: string[][] = [
          [kpis, t("oversight.overview.kpi.academies"), n(k.academies.total)],
          [kpis, t("oversight.overview.kpi.licensed"), n(k.licensed.licensed)],
          [kpis, t("oversight.export.col.expiring"), n(k.licensed.expiringIn30Days)],
          [kpis, t("oversight.overview.kpi.athletes"), privacy.count(k.athletes.total)],
          [kpis, t("oversight.overview.girls"), privacy.rate(k.athletes.girlsShare)],
          [kpis, t("oversight.overview.boys"), privacy.rate(k.athletes.boysShare)],
          [kpis, t("oversight.overview.kpi.staff"), pct(k.staffVerified.pct)],
          [kpis, t("oversight.overview.kpi.median"), n(k.medianScore.median)],
        ];
        const bands = t("oversight.overview.bands");
        for (const b of ["meets", "improving", "below", "provisional"] as const)
          rows.push([bands, band(b), n(d.bands[b])]);
        const byOffice = t("oversight.overview.scoresByOffice");
        for (const o of d.scoresByOffice)
          rows.push([byOffice, names.office(o.officeId), n(o.median)]);
        const bySport = t("oversight.overview.bySport");
        for (const r of d.bySport)
          rows.push([
            bySport,
            r.sport === null
              ? t("oversight.overview.moreSports", { count: r.moreSports ?? 0 })
              : td(`oversight.sport.${r.sport}`, r.sport),
            `${privacy.count(r.athletes)} (${privacy.rate(r.share)})`,
          ]);
        const byAge = t("oversight.overview.byAge");
        for (const r of d.byAge)
          rows.push([
            byAge,
            t(`oversight.age.${r.band}`),
            `${privacy.count(r.athletes)} (${privacy.rate(r.share)})`,
          ]);
        const sf = t("oversight.overview.safety");
        rows.push(
          [sf, t("oversight.overview.incidents"), safety(d.safety.incidents.total)],
          [sf, t("oversight.overview.signedOff"), privacy.rate(d.safety.signedOffInTime)],
          [sf, t("oversight.wall.withinRatio"), privacy.rate(d.safety.sessionsWithinRatio)],
          [sf, t("oversight.wall.concerns"), safety(d.safety.concernsRaised30Days)],
          [sf, t("oversight.overview.referrals"), safety(d.safety.referrals.made)],
        );
        return {
          head: [
            t("oversight.export.col.section"),
            t("oversight.compare.col.measure"),
            t("oversight.export.col.value"),
          ],
          rows,
        };
      }
    : null;
  return (
    <PageShell variant="list">
      <PageHeader
        actions={
          <div className="flex max-w-full flex-wrap items-center gap-3 overflow-x-auto">
            <Segment
              aria-label={t("oversight.overview.period")}
              selectedKey={period}
              size="sm"
              onSelectionChange={(key) => setPeriod(key as OverviewPeriod)}
            >
              {PERIODS.map((p) => (
                <Segment.Item key={p} id={p}>
                  {t(`oversight.period.${p}`)}
                </Segment.Item>
              ))}
            </Segment>
            {offices.length > 1 ? (
              <Segment
                aria-label={t("oversight.scope.label")}
                selectedKey={scope}
                size="sm"
                onSelectionChange={(key) => setScope(String(key))}
              >
                <Segment.Item id={ALL}>{t("oversight.scope.all")}</Segment.Item>
                {offices.map((o) => (
                  <Segment.Item key={o.id} id={o.id}>
                    {text(o.name)}
                  </Segment.Item>
                ))}
              </Segment>
            ) : null}
            <ExportMenu
              build={exportOverview}
              filters={{ period, ...(scope === ALL ? {} : { scope }) }}
              session={session}
              surface="overview"
            />
          </div>
        }
        description={
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
            {data ? (
              <>
                <span>
                  {t("oversight.overview.range", {
                    from: date(data.period.from),
                    to: date(data.period.to),
                    scope: data.scope ? names.scope(data.scope) : t("oversight.scope.all"),
                  })}
                </span>
                <AsOfLine at={data.asOf.at} />
              </>
            ) : null}
          </p>
        }
        title={t("oversight.overview.title")}
      />
      <QueryState query={overview} rows={10}>
        {(d) => (
          // Each figure is its own widget: one that cannot draw says so by itself and the page stays.
          <div className="space-y-4">
            <Widget>
              <Kpis data={d} />
            </Widget>
            {d.brief ? (
              <Widget>
                <Brief brief={d.brief} />
              </Widget>
            ) : null}
            <div className="grid gap-4 lg:grid-cols-2">
              <Widget>
                <Bands data={d} session={session} />
              </Widget>
              <Widget>
                <Expiring data={d} />
              </Widget>
            </div>
            <Widget>
              <ScoresByOffice data={d} session={session} />
            </Widget>
            <Widget>
              <Participation data={d} />
            </Widget>
            <div className="grid gap-4 lg:grid-cols-2">
              <Widget>
                <Safety data={d} />
              </Widget>
              <Widget>
                <Work data={d} />
              </Widget>
            </div>
            <Widget>
              <Trend data={d} session={session} />
            </Widget>
          </div>
        )}
      </QueryState>
    </PageShell>
  );
}
