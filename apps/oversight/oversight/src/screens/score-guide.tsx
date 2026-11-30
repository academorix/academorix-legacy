import type { OversightSession, ScoreGuide, ScoreGuidePillar } from "@academorix/oversight-api";
import { useScoreGuide } from "@academorix/oversight-api/react";
import { BarChart } from "@heroui-pro/react/bar-chart";
import { useSearchParams } from "react-router";

import { GateChip, Ltr, useCaseWords } from "@/components/case-kit/case-kit";
import { ChartFigure } from "@/components/chart-figure/chart-figure";
import { SummaryTable, type SummaryColumn } from "@/components/kit-console/summary-table";
import { PageHeader, PageShell } from "@/components/kit-console/page-header";
import { SubPageHeader } from "@/components/kit-console/sub-page-header";
import { BandChip, BandShape, DataBar, Panel, QueryState } from "@/components/kit/kit";
import { useFmt } from "@/functions/format.function";
import { useI18n, type OversightI18nValue } from "@/components/i18n/i18n";

type Translate = OversightI18nValue["t"];
type Fmt = ReturnType<typeof useFmt>;
type CaseWords = ReturnType<typeof useCaseWords>;

/*
 * How the scorecard works (design canvas, boards CcScoreMap, CcScoreMapP1, CcScoreMapP2): the
 * standards score kept apart from growth, the seven pillars, the gates, the four bands, the
 * computation with one academy's numbers, what is verified, the rules against gaming, who sees
 * the score when, and the two hard cases. Numbers are the server's worked examples; nothing here
 * is computed in the screen and nothing is about a child.
 */

/** The pillars table's columns. Module-level: its cells are not components defined during render. */
function pillarColumns(
  t: Translate,
  n: Fmt["n"],
  words: CaseWords,
  authority: string,
): SummaryColumn<ScoreGuidePillar>[] {
  return [
    {
      id: "pillar",
      header: t("oversight.scoreGuide.col.pillar"),
      cell: (p) => (
        <span className="block space-y-0.5">
          <span className="block font-medium">{t(`oversight.pillar.${p.key}`)}</span>
          <span className="block text-xs font-normal text-muted">
            {t(`oversight.scoreGuide.pillarSource.${p.key}`, { authority })}
          </span>
        </span>
      ),
    },
    {
      id: "weight",
      header: t("oversight.scoreGuide.col.weight"),
      align: "end",
      cell: (p) => <span className="tabular-nums">{n(p.weight)}</span>,
    },
    {
      id: "standards",
      header: t("oversight.scoreGuide.col.standards"),
      cell: (p) => (
        <span className="block space-y-1">
          <span className="block text-xs text-muted">
            {t("oversight.scoreGuide.standardsCount", { count: p.standards.length })}
          </span>
          <ul className="space-y-0.5 text-sm">
            {p.standards.map((s) => (
              <li key={s.key} className="flex flex-wrap items-center gap-1.5">
                <span>{words.standard(s.key)}</span>
                {s.gate ? <GateChip /> : null}
              </li>
            ))}
          </ul>
        </span>
      ),
    },
    {
      id: "points",
      header: t("oversight.scoreGuide.col.points"),
      align: "end",
      cell: (p) =>
        p.points === null ? (
          <span className="text-muted">{t("oversight.scoreGuide.notScored")}</span>
        ) : (
          <span className="block space-y-1">
            <span className="block tabular-nums">
              {t("oversight.scoreGuide.ofPoints", { points: n(p.points), of: n(p.weight) })}
            </span>
            <DataBar
              label={t("oversight.scoreGuide.ofPoints", { points: n(p.points), of: n(p.weight) })}
              share={(p.points / p.weight) * 100}
            />
          </span>
        ),
    },
  ];
}

function Pillars({ guide, authority }: { guide: ScoreGuide; authority: string }) {
  const { t } = useI18n();
  const { n, date } = useFmt();
  const words = useCaseWords();
  const columns = pillarColumns(t, n, words, authority);
  return (
    <Panel
      aside={
        <span className="text-xs text-muted">
          {t("oversight.scoreGuide.pillarsPack", {
            version: guide.pack.version,
            date: date(guide.pack.inForceFrom),
          })}
        </span>
      }
      title={t("oversight.scoreGuide.pillars")}
    >
      <SummaryTable
        caption={t("oversight.scoreGuide.pillars")}
        columns={columns}
        getRowId={(p) => p.key}
        minWidth={760}
        rows={guide.pillars}
      />
      <p className="mt-3 flex flex-wrap justify-between gap-2 text-sm font-medium">
        <span>{t("oversight.scoreGuide.total")}</span>
        <span className="text-muted">
          {t("oversight.scoreGuide.totalLine", {
            standards: n(guide.pack.standards),
            gates: n(guide.pack.gates),
          })}
        </span>
        {guide.academy.score !== null ? (
          <span className="flex items-center gap-2">
            <span className="tabular-nums">{n(guide.academy.score)}</span>
            <BandChip band={guide.academy.band} />
          </span>
        ) : null}
      </p>
    </Panel>
  );
}

export function ScoreGuideBody({
  guide,
  session,
}: {
  guide: ScoreGuide;
  session: OversightSession;
}) {
  const { t, text, band } = useI18n();
  const { n, date, month: monthName, monthYear, change: changeOf } = useFmt();
  const words = useCaseWords();
  const authority = session.authority.shortName;
  const c = guide.computation;
  const academy = text(guide.academy.ref.name);
  const failed = guide.gates.failed;
  const h = guide.hardCases;
  const packChange = guide.history.find((m) => m.packChange);
  const packIndex = packChange ? guide.history.indexOf(packChange) : -1;
  const change = packIndex > 0 ? packChange!.score - guide.history[packIndex - 1]!.score : 0;
  return (
    <div className="space-y-4">
      <p className="max-w-3xl text-sm text-muted">
        {t("oversight.scoreGuide.intro", {
          version: guide.pack.version,
          pack: text(guide.pack.name),
          date: date(guide.pack.inForceFrom),
          academy,
        })}
      </p>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title={t("oversight.scoreGuide.part1")}>
          <div className="mb-3 flex flex-wrap items-center gap-3">
            {guide.academy.score !== null ? (
              <span className="type-figure text-4xl leading-none">{n(guide.academy.score)}</span>
            ) : null}
            <BandChip band={guide.academy.band} />
          </div>
          <ul className="space-y-1.5 text-sm">
            <li className="font-medium">{t("oversight.scoreGuide.part1.used")}</li>
            <li>{t("oversight.scoreGuide.part1.decides")}</li>
            <li>{t("oversight.scoreGuide.part1.range", { standards: n(guide.pack.standards) })}</li>
            <li>{t("oversight.scoreGuide.part1.evidence")}</li>
            <li className="font-medium">{t("oversight.scoreGuide.part1.nobody")}</li>
            <li className="text-muted">{t("oversight.scoreGuide.part1.noHand")}</li>
          </ul>
        </Panel>
        <Panel title={t("oversight.scoreGuide.part2")}>
          <ul className="space-y-1.5 text-sm">
            <li className="font-medium">{t("oversight.scoreGuide.part2.beside")}</li>
            <li>{t("oversight.scoreGuide.part2.why")}</li>
            <li className="text-muted">{t("oversight.scoreGuide.part2.suppressed")}</li>
          </ul>
        </Panel>
      </div>

      <Pillars authority={authority} guide={guide} />
      <p className="max-w-3xl text-xs text-muted">
        {t("oversight.scoreGuide.weights", { authority })} {t("oversight.scoreGuide.notApplicable")}
      </p>

      <Panel
        aside={<GateChip />}
        title={t("oversight.scoreGuide.gates", { count: guide.gates.standards.length })}
      >
        <ul className="grid gap-1.5 text-sm sm:grid-cols-2">
          {guide.gates.standards.map((k) => (
            <li key={k} className="flex flex-wrap items-center gap-1.5">
              <GateChip />
              {words.standard(k)}
            </li>
          ))}
        </ul>
        <p className="mt-3 text-sm">{t("oversight.scoreGuide.gates.rule")}</p>
        {failed ? (
          <p className="mt-2 text-sm text-muted">
            {t("oversight.scoreGuide.gates.example", {
              academy: text(failed.academy.name),
              date: date(failed.found),
              score: n(failed.score),
              until: failed.until ? date(failed.until) : "none",
            })}
          </p>
        ) : null}
      </Panel>

      <Panel title={t("oversight.scoreGuide.bands")}>
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {guide.bands.map((b) => (
            <li key={b.band} className="space-y-1.5 rounded-control bg-surface-secondary p-3">
              <span className="flex items-center gap-2 text-sm font-semibold">
                <BandShape band={b.band} />
                {band(b.band)}
                {b.from !== undefined && b.band !== "below" ? (
                  <span className="ms-auto tabular-nums text-muted">{n(b.from)}</span>
                ) : null}
              </span>
              <span className="block text-xs text-muted">
                {t(`oversight.scoreGuide.band.${b.band}`, {
                  from: n(b.from ?? 0),
                  to: n(b.to ?? 0),
                })}
              </span>
              <span className="block text-sm font-medium">
                {t("oversight.scoreGuide.band.count", { count: b.academies })}
              </span>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-xs text-muted">{t("oversight.scoreGuide.band.rule")}</p>
      </Panel>

      <Panel title={t("oversight.scoreGuide.compute", { academy })}>
        <ol className="space-y-4 text-sm">
          <li className="space-y-1">
            <p className="font-semibold">1 · {t("oversight.scoreGuide.step1")}</p>
            <p className="text-muted">{t("oversight.scoreGuide.step1.body")}</p>
          </li>
          <li className="space-y-1">
            <p className="font-semibold">
              2 · {t("oversight.scoreGuide.step2", { standard: words.standard(c.rate.standard) })}
            </p>
            <p className="text-muted">
              {t("oversight.scoreGuide.step2.body", {
                met: n(c.rate.met),
                of: n(c.rate.of),
                pct: n(c.rate.pct),
                floor: n(c.rate.floor),
                target: n(c.rate.target),
                range: n(c.rate.target - c.rate.floor),
                ratio: n(c.rate.ratio),
                weight: n(c.rate.weight),
                points: n(c.rate.points),
              })}
            </p>
          </li>
          <li className="space-y-1">
            <p className="font-semibold">3 · {t("oversight.scoreGuide.step3")}</p>
            <p className="text-muted">
              {t("oversight.scoreGuide.step3.body", {
                pillar: t(`oversight.pillar.${c.pillar.key}`),
                parts: c.pillar.parts
                  .map((p) => `${words.standard(p.standard)} ${n(p.points)}`)
                  .join(", "),
              })}{" "}
              {t("oversight.scoreGuide.ofPoints", {
                points: n(c.pillar.total),
                of: n(c.pillar.weight),
              })}
            </p>
          </li>
          <li className="space-y-1">
            <p className="font-semibold">4 · {t("oversight.scoreGuide.step4")}</p>
            <p className="text-muted">
              {t("oversight.scoreGuide.step4.body", {
                exact: n(c.total.exact),
                shown: n(c.total.shown),
              })}
            </p>
          </li>
          <li className="space-y-1">
            <p className="font-semibold">5 · {t("oversight.scoreGuide.step5")}</p>
            <p className="flex flex-wrap items-center gap-2 text-muted">
              {t("oversight.scoreGuide.step5.body", {
                score: n(c.total.shown),
                band: band("meets"),
              })}
              <BandChip band="meets" score={c.total.shown} />
            </p>
          </li>
        </ol>
      </Panel>

      {guide.history.length ? (
        <Panel title={t("oversight.scoreGuide.history")}>
          <ChartFigure
            summary={t("oversight.scoreGuide.historySummary", {
              from: monthYear(guide.history[0]!.month),
              to: monthYear(guide.history[guide.history.length - 1]!.month),
              first: n(guide.history[0]!.score),
              last: n(guide.history[guide.history.length - 1]!.score),
              change: changeOf(
                guide.history[0]!.score,
                guide.history[guide.history.length - 1]!.score,
              ),
            })}
            table={{
              head: [t("oversight.chart.month"), t("oversight.scorecard.score")],
              rows: guide.history.map((m) => [monthYear(m.month), n(m.score)]),
            }}
            title={t("oversight.scoreGuide.history")}
          >
            <Ltr>
              <BarChart
                data={guide.history.map((m) => ({ month: monthName(m.month), score: m.score }))}
                height={140}
              >
                <BarChart.XAxis dataKey="month" tickMargin={6} />
                <BarChart.Bar
                  dataKey="score"
                  fill="var(--mark)"
                  isAnimationActive={false}
                  maxBarSize={32}
                  radius={[2, 2, 0, 0]}
                />
              </BarChart>
            </Ltr>
          </ChartFigure>
          {packChange ? (
            <p className="mt-3 text-sm">
              {t("oversight.scoreGuide.history.pack", {
                month: monthName(packChange.month),
                score: n(packChange.score),
                change: `${change > 0 ? "+" : ""}${n(change)}`,
                version: packChange.packChange ?? "",
                date: date(guide.pack.inForceFrom),
              })}
            </p>
          ) : null}
          <p className="mt-2 text-xs text-muted">{t("oversight.scoreGuide.history.why")}</p>
        </Panel>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title={t("oversight.scoreGuide.verified")}>
          <p className="mb-2 text-sm font-medium">{text(guide.verified.academy.name)}</p>
          <ul className="divide-y divide-separator text-sm">
            {guide.verified.examples.map((e) => (
              <li
                key={e.standard}
                className="flex flex-wrap items-center justify-between gap-2 py-2"
              >
                <span>
                  {words.standard(e.standard)}
                  <span className="block text-xs text-muted">{date(e.on)}</span>
                </span>
                <span className="text-end">
                  <span className="block font-medium">
                    {t(`oversight.scoreGuide.verified.state.${e.state}`)}
                  </span>
                  <span className="block text-xs text-muted tabular-nums">
                    {t("oversight.scoreGuide.ofPoints", { points: n(e.points), of: n(1) })}
                  </span>
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-sm">
            {t("oversight.scoreGuide.verified.items", {
              count: n(guide.verified.selfDeclaredItems),
              points: n(guide.verified.worth),
            })}
          </p>
          <p className="mt-2 text-xs text-muted">
            {t("oversight.scoreGuide.verified.half")} {t("oversight.scoreGuide.verified.portal")}
          </p>
        </Panel>
        <Panel title={t("oversight.scoreGuide.gaming")}>
          <ol className="space-y-2 text-sm">
            {[1, 2, 3, 4, 5, 6, 7].map((i) => (
              <li key={i} className="flex gap-2">
                <span aria-hidden className="w-4 shrink-0 text-muted tabular-nums">
                  {n(i)}
                </span>
                <span>{t(`oversight.scoreGuide.gaming.${i as 1}`)}</span>
              </li>
            ))}
          </ol>
        </Panel>
      </div>

      <Panel title={t("oversight.scoreGuide.publication")}>
        <ul className="grid gap-4 text-sm md:grid-cols-3">
          <li className="space-y-1">
            <p className="font-semibold">{t("oversight.scoreGuide.publication.academy")}</p>
            <p className="text-muted">{t("oversight.scoreGuide.publication.academyBody")}</p>
          </li>
          <li className="space-y-1">
            <p className="font-semibold">
              {t("oversight.scoreGuide.publication.officials", {
                authority,
                days: n(guide.publication.afterDays),
              })}
            </p>
            <p className="text-muted">
              {t("oversight.scoreGuide.publication.officialsBody", {
                days: n(guide.publication.afterDays),
              })}
            </p>
            {guide.publication.firstScoreExample ? (
              <p className="text-muted">
                {t("oversight.scoreGuide.publication.first", {
                  academy: text(guide.publication.firstScoreExample.academy.name),
                  date: date(guide.publication.firstScoreExample.on),
                })}
              </p>
            ) : null}
            <p className="font-semibold">
              {t("oversight.scoreGuide.publication.review", {
                days: n(guide.publication.reviewDays),
              })}
            </p>
            <p className="text-muted">
              {t("oversight.scoreGuide.publication.reviewBody", {
                from: date(guide.publication.window.from),
                to: date(guide.publication.window.to),
                quarter: date(guide.publication.window.quarterTo),
              })}
            </p>
          </li>
          <li className="space-y-1">
            <p className="font-semibold">{t("oversight.scoreGuide.publication.public")}</p>
            <p className="text-muted">
              {t("oversight.scoreGuide.publication.publicBody", {
                date: date(guide.publication.publicFrom),
                authority,
              })}
            </p>
          </li>
        </ul>
      </Panel>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title={t("oversight.scoreGuide.hard.tooFew")}>
          <p className="mb-2 text-sm font-medium">
            {t("oversight.scoreGuide.hard.tooFewLine", {
              academy: text(h.tooFew.academy.name),
              answers: n(h.tooFew.answers),
              needed: n(h.tooFew.needed),
            })}
          </p>
          <ul className="divide-y divide-separator text-sm">
            {h.tooFew.pillars.map((p) => (
              <li key={p.key} className="flex justify-between gap-3 py-1.5">
                <span>{t(`oversight.pillar.${p.key}`)}</span>
                <span className="tabular-nums text-muted">
                  {p.points === null
                    ? t("oversight.scoreGuide.notScored")
                    : t("oversight.scoreGuide.ofPoints", { points: n(p.points), of: n(p.weight) })}
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-sm">
            {t("oversight.scoreGuide.hard.spread", {
              points: n(h.tooFew.points),
              of: n(h.tooFew.of),
              exact: n(Math.round((h.tooFew.points / h.tooFew.of) * 1000) / 10),
              score: n(h.tooFew.score),
            })}
          </p>
          <p className="mt-2 text-xs text-muted">{t("oversight.scoreGuide.hard.spreadNote")}</p>
        </Panel>
        <Panel title={t("oversight.scoreGuide.hard.gate")}>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <span className="type-figure text-4xl leading-none">{n(h.gateOverScore.score)}</span>
            <BandChip band={h.gateOverScore.band} />
            <GateChip failed />
          </div>
          <p className="text-sm">
            {t("oversight.scoreGuide.hard.gateBody", {
              date: date(h.gateOverScore.lapsedOn),
              score: n(h.gateOverScore.score),
            })}
          </p>
        </Panel>
      </div>
    </div>
  );
}

export function ScoreGuideScreen({ session }: { session: OversightSession }) {
  const { t } = useI18n();
  const [params] = useSearchParams();
  const guide = useScoreGuide(params.get("academy") ?? undefined);
  return (
    <PageShell variant="list">
      <SubPageHeader fallback="/academies" title={t("oversight.scoreGuide.title")} />
      <PageHeader
        description={t("oversight.scoreGuide.heading")}
        title={t("oversight.scoreGuide.title")}
      />
      <QueryState query={guide} rows={10}>
        {(data) => <ScoreGuideBody guide={data} session={session} />}
      </QueryState>
    </PageShell>
  );
}
