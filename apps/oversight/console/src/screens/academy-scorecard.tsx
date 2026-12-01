import type { ScorecardPillar, ScorecardStandard, ScorecardView } from "@academorix/oversight-api";
import { useScorecard } from "@academorix/oversight-api/react";
import { CircleDashed, CircleInfo, Clock } from "@gravity-ui/icons";
import { AreaChart } from "@heroui-pro/react/area-chart";
import { Disclosure } from "@heroui/react";

import { StandardValueText, useSourceLine } from "@/components/academy-kit/academy-kit";
import { GateChip, Ltr, OfficialLine, useCaseWords } from "@/components/case-kit/case-kit";
import { ChartFigure } from "@/components/chart-figure/chart-figure";
import { SummaryTable, type SummaryColumn } from "@/components/kit-console/summary-table";
import { EntityLink } from "@/components/entity-link/entity-link";
import {
  AsOfLine,
  BandChip,
  Panel,
  PillarLine,
  QueryState,
  SafetyValue,
} from "@/components/kit/kit";
import { StatusChip } from "@/components/kit-console/status-chip";
import { Notice } from "@/components/notice/notice";
import { ActionLink, Pressable } from "@/components/pressable/pressable";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { useSessionContext } from "@/functions/session.function";
import { useTextRef } from "@/functions/text-ref.function";

/*
 * The scorecard (design canvas, board CcScorecard): the score with its band, six months of
 * history, then the seven pillars, each opening its standards with the value, where it came
 * from, when it was checked and what would raise it. A failed gate comes first. Safeguarding
 * standards carry counts and times only, banded by the server for everyone but its lead.
 */

function useStandardColumns(): SummaryColumn<ScorecardStandard>[] {
  const { t, td } = useI18n();
  const { n } = useFmt();
  const words = useCaseWords();
  const sourceLine = useSourceLine();
  const sentence = useTextRef();
  // The standard's own page, for a role the server gave the standards section.
  const seesStandards = useSessionContext().can.sections.includes("standards");
  return [
    {
      id: "standard",
      header: t("oversight.cases.col.standard"),
      cell: (s) => (
        <span className="flex min-w-48 flex-col items-start gap-1">
          {seesStandards ? (
            <Pressable href={`/standards/${encodeURIComponent(s.key)}`} look="text">
              {words.standard(s.titleKey)}
            </Pressable>
          ) : (
            <span>{words.standard(s.titleKey)}</span>
          )}
          {s.gate ? <GateChip failed={s.gateFailed} /> : null}
          {s.selfDeclared ? (
            <StatusChip
              icon={CircleInfo}
              label={t("oversight.register.selfDeclared", { count: 0 })}
              tone="default"
            />
          ) : null}
        </span>
      ),
    },
    {
      id: "value",
      header: t("oversight.scorecard.col.value"),
      cell: (s) => (
        <span className="block space-y-0.5">
          <span className="block">
            <StandardValueText value={s.value} />
          </span>
          {s.detail ? (
            <span className="block text-xs text-muted">
              {sentence("oversight.standardDetail.", s.detail)}
            </span>
          ) : null}
          {s.safety ? (
            <span className="block text-xs text-muted">
              {t("oversight.scorecard.concerns")} <SafetyValue value={s.safety} />
            </span>
          ) : null}
        </span>
      ),
    },
    {
      id: "source",
      header: t("oversight.scorecard.col.source"),
      cell: (s) => <span className="text-muted">{sourceLine(s.source, s.verifiedOn)}</span>,
    },
    {
      id: "points",
      header: t("oversight.scorecard.col.points"),
      align: "end",
      cell: (s) => (
        <>
          <b className="font-semibold">{n(s.points)}</b>{" "}
          <span className="text-muted">
            {t("oversight.common.ofTotal", { total: n(s.weight) })}
          </span>
        </>
      ),
    },
    {
      id: "raise",
      header: t("oversight.scorecard.col.raise"),
      cell: (s) =>
        s.whatWouldRaise ? (
          s.gateFailed ? (
            t("oversight.scorecard.endsGate", { points: n(s.whatWouldRaise.points) })
          ) : (
            td(`oversight.raise.${s.whatWouldRaise.textKey}`, s.whatWouldRaise.textKey, {
              count: 1,
              ...s.whatWouldRaise.params,
              points: n(s.whatWouldRaise.points),
            })
          )
        ) : (
          <span className="text-muted">{t("oversight.scorecard.fullPoints")}</span>
        ),
    },
  ];
}

function Pillar({
  pillar,
  widest,
  open,
}: {
  pillar: ScorecardPillar;
  widest: number;
  open: boolean;
}) {
  const { t } = useI18n();
  const { n } = useFmt();
  const words = useCaseWords();
  const sentence = useTextRef();
  const columns = useStandardColumns();
  const name = t(`oversight.pillar.${pillar.key}`);
  return (
    <Disclosure className="rounded-surface border border-separator" defaultExpanded={open}>
      <Disclosure.Heading>
        <Disclosure.Trigger className="flex min-h-11 w-full items-center gap-3 rounded-surface px-3 py-2 text-start">
          <Disclosure.Indicator className="ms-0 shrink-0" />
          <PillarLine pillar={pillar} widest={widest} />
        </Disclosure.Trigger>
      </Disclosure.Heading>
      <Disclosure.Content>
        <Disclosure.Body className="space-y-3 px-3 pt-0 pb-3">
          <SummaryTable
            caption={t("oversight.scorecard.standardsOf", { pillar: name })}
            columns={columns}
            getRowId={(s) => s.key}
            minWidth={820}
            rows={pillar.standards}
          />
          <div className="space-y-1.5 rounded-control bg-surface-secondary p-3 text-sm">
            <p className="font-semibold">
              {t("oversight.scorecard.why")} ·{" "}
              {t("oversight.scorecard.lost", { lost: pillar.why.lost })}
            </p>
            {pillar.why.reasons.length ? (
              <ul className="space-y-0.5 text-muted">
                {pillar.why.reasons.map((r) => (
                  <li key={r.standardKey}>
                    {t("oversight.scorecard.reason", {
                      standard: words.standard(r.standardKey),
                      lost: n(r.lost),
                    })}
                  </li>
                ))}
              </ul>
            ) : null}
            {pillar.why.note ? (
              <p className="text-muted">{sentence("oversight.pillarNote.", pillar.why.note)}</p>
            ) : null}
            {pillar.why.askOfficial ? (
              <p className="flex flex-wrap items-center gap-2 text-muted">
                {t("oversight.scorecard.ask")} <OfficialLine official={pillar.why.askOfficial} />
              </p>
            ) : null}
            {pillar.why.academySeesTheSame ? (
              <p className="text-xs text-muted">{t("oversight.scorecard.same")}</p>
            ) : null}
          </div>
        </Disclosure.Body>
      </Disclosure.Content>
    </Disclosure>
  );
}

function History({ card }: { card: ScorecardView }) {
  const { t, format } = useI18n();
  const { month, monthYear, n, change } = useFmt();
  if (!card.history.length) return null;
  const pack = card.history.find((m) => m.packChange);
  const low = Math.min(...card.history.map((m) => m.score));
  const first = card.history[0]!;
  const last = card.history[card.history.length - 1]!;
  return (
    <Panel title={t("oversight.scorecard.history")}>
      <ChartFigure
        summary={t("oversight.scorecard.historySummary", {
          from: monthYear(first.month),
          to: monthYear(last.month),
          first: n(first.score),
          last: n(last.score),
          change: change(first.score, last.score),
        })}
        table={{
          head: [t("oversight.chart.month"), t("oversight.scorecard.score")],
          rows: card.history.map((m) => [monthYear(m.month), n(m.score)]),
        }}
        title={t("oversight.scorecard.history")}
      >
        <div dir="ltr">
          <AreaChart
            data={card.history.map((m) => ({ month: month(m.month), score: m.score }))}
            height={200}
          >
            <AreaChart.Grid vertical={false} />
            <AreaChart.XAxis dataKey="month" minTickGap={16} tickMargin={8} />
            <AreaChart.YAxis
              domain={[Math.max(0, Math.floor((low - 10) / 10) * 10), 100]}
              width={36}
            />
            <AreaChart.Area
              dot
              dataKey="score"
              fill="transparent"
              isAnimationActive={false}
              name={t("oversight.scorecard.score")}
              stroke="var(--mark)"
              strokeWidth={2}
              type="monotone"
            />
            <AreaChart.Tooltip content={<AreaChart.TooltipContent />} />
          </AreaChart>
        </div>
      </ChartFigure>
      <p className="mt-3 text-xs text-muted">
        {pack
          ? t("oversight.scorecard.packMarker", {
              version: pack.packChange ?? "",
              month: format.date(pack.month, { month: "long" }),
              score: n(pack.score),
            })
          : t("oversight.scorecard.historyNote")}
      </p>
    </Panel>
  );
}

function Card({ card }: { card: ScorecardView }) {
  const { t, band } = useI18n();
  const { n, date } = useFmt();
  const words = useCaseWords();
  const sentence = useTextRef();
  const widest = card.pillars ? Math.max(...card.pillars.map((p) => p.weight)) : 1;
  const change = card.change;
  return (
    <div className="space-y-4">
      {card.failedGate ? (
        <Notice
          kind="danger"
          role="note"
          title={t("oversight.scorecard.gate.title", {
            standard: words.standard(card.failedGate.standardKey),
          })}
        >
          {t("oversight.scorecard.gate.body", {
            date: date(card.failedGate.foundOn),
            band: band("below"),
          })}{" "}
          {t("oversight.scorecard.gate.ifResolved", {
            score: n(card.failedGate.ifResolved.score),
            band: band(card.failedGate.ifResolved.band),
          })}
          {card.failedGate.caseId ? (
            <>
              {" "}
              <EntityLink entity={{ kind: "case", id: card.failedGate.caseId }}>
                <Ltr>{card.failedGate.caseId}</Ltr>
              </EntityLink>
            </>
          ) : null}
        </Notice>
      ) : null}

      {card.provisional ? (
        <>
          <Notice
            kind="info"
            role="note"
            title={t("oversight.scorecard.provisional.title", {
              days: card.provisional.daysOfData,
            })}
          >
            {t("oversight.scorecard.provisional.body", {
              linked: date(card.provisional.linkedOn),
              date: date(card.provisional.scoreOn),
            })}
          </Notice>
          <Panel
            aside={<AsOfLine at={card.workedOutAt} />}
            title={t("oversight.scorecard.pillars")}
          >
            <ul className="divide-y divide-separator">
              {card.provisional.pillars.map((p) => (
                <li
                  key={p.key}
                  className="flex flex-wrap items-center justify-between gap-2 py-2.5"
                >
                  <span className="text-sm">{t(`oversight.pillar.${p.key}`)}</span>
                  <span className="flex flex-wrap items-center gap-2 text-xs text-muted">
                    <span>{sentence("oversight.provisionalNote.", p.note)}</span>
                    <StatusChip
                      icon={p.state === "collecting" ? Clock : CircleDashed}
                      label={t(`oversight.scorecard.state.${p.state}`)}
                      tone="default"
                    />
                  </span>
                </li>
              ))}
            </ul>
          </Panel>
        </>
      ) : null}

      {card.score !== null ? (
        <div className="grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <Panel aside={<AsOfLine at={card.workedOutAt} />} title={t("oversight.scorecard.score")}>
            <div className="flex flex-wrap items-center gap-3">
              <span className="type-figure text-5xl leading-none">{n(card.score)}</span>
              <span className="text-muted">{t("oversight.common.ofTotal", { total: n(100) })}</span>
              <BandChip band={card.band} />
            </div>
            {change ? (
              <p className="mt-3 text-sm">
                {change.points === 0
                  ? t("oversight.scorecard.change.same")
                  : change.points > 0
                    ? t("oversight.scorecard.change.up", { points: n(change.points) })
                    : t("oversight.scorecard.change.down", { points: n(-change.points) })}
                {change.pillar
                  ? ` · ${t("oversight.scorecard.moved", { pillar: t(`oversight.pillar.${change.pillar}`) })}`
                  : ""}
              </p>
            ) : null}
            <p className="mt-2 text-xs text-muted">
              {t("oversight.scorecard.pack", {
                version: card.pack.version,
                date: date(card.pack.inForceFrom),
              })}
            </p>
            {card.selfDeclared ? (
              <p className="mt-2 text-xs text-muted">
                {t("oversight.scorecard.selfDeclared", {
                  items: card.selfDeclared.items,
                  points: n(card.selfDeclared.pointsIfVerified),
                })}
              </p>
            ) : null}
          </Panel>
          <History card={card} />
        </div>
      ) : card.provisional ? null : (
        <p className="text-sm text-muted">{t("oversight.drawer.noScore")}</p>
      )}

      {card.pillars ? (
        <Panel
          aside={
            <span className="text-xs text-muted">
              {card.failedGate
                ? t("oversight.scorecard.gateFirst")
                : t("oversight.scorecard.pillarsLine", {
                    pillars: n(card.pillars.length),
                    standards: n(card.pack.standards),
                    gates: n(card.pack.gates),
                  })}
            </span>
          }
          title={t("oversight.scorecard.pillars")}
        >
          <div className="space-y-2">
            {card.pillars.map((p) => (
              <Pillar key={p.key} open={p.gateFailed} pillar={p} widest={widest} />
            ))}
          </div>
          <p className="mt-4 flex flex-wrap items-baseline justify-between gap-2 border-t border-separator pt-3 text-sm">
            <span>
              <b className="font-semibold">{t("oversight.scorecard.total")}</b>{" "}
              <span className="text-muted">· {t("oversight.scorecard.totalNote")}</span>
            </span>
            <span>
              <b className="text-lg font-semibold">{n(card.score ?? 0)}</b>{" "}
              <span className="text-muted">{t("oversight.common.ofTotal", { total: n(100) })}</span>
            </span>
          </p>
        </Panel>
      ) : null}
    </div>
  );
}

export function ScorecardTab({ academyId }: { academyId: string }) {
  const { t } = useI18n();
  const card = useScorecard(academyId);
  return (
    <QueryState query={card} rows={8}>
      {(data) => (
        <div className="space-y-3">
          <ActionLink href={`/standards/score?academy=${encodeURIComponent(academyId)}`}>
            {t("oversight.scoreGuide.link")}
          </ActionLink>
          <Card card={data} />
        </div>
      )}
    </QueryState>
  );
}
