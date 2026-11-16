import type { AlertEntity } from "@academorix/oversight-api";
import { useAcknowledgeAlert } from "@academorix/oversight-api/react";
import { Clock } from "@gravity-ui/icons";
import { BarChart } from "@heroui-pro/react/bar-chart";
import { Timeline } from "@heroui-pro/react/timeline";
import { Button } from "@heroui/react";
import type { ReactNode } from "react";
import { useNavigate } from "react-router";

import { useAlertsWords } from "@/components/alert-kit";
import { Ltr, OfficialLine, useCaseWords } from "@/components/case-kit";
import { ChartFigure } from "@/components/chart-figure";
import { EntityLink } from "@/components/entity-link";
import {
  BandChip,
  CountValue,
  Fact,
  Facts,
  LevelChip,
  LicenceChip,
  PersonLine,
  Stat,
} from "@/components/kit";
import { useFmt } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useNames } from "@/lib/names";
import { notify } from "@/lib/notify";
import { useTextRef } from "@/lib/text-ref";

/*
 * An alert's drawer (design canvas, board CcAlerts, "Alert AL-2026-0412"): the rule behind the
 * signal, this week's figures (sessions and adults, never children), the sessions by age band,
 * the signal's history and what has happened since. The actions are the server's `can` flags.
 */

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3 border-t border-separator pt-4 first:border-t-0 first:pt-0">
      <h3 className="type-section-title text-base">{title}</h3>
      {children}
    </section>
  );
}

export function AlertDrawerBody({ e }: { e: AlertEntity }) {
  const { t, td, text } = useI18n();
  const { n, date, time, day, change } = useFmt();
  const names = useNames();
  const words = useAlertsWords();
  const caseWords = useCaseWords();
  const sentence = useTextRef();
  const d = e.detail;
  const like = { ...e, restricted: false };
  return (
    <>
      <Section title={t("oversight.drawer.alert.what")}>
        <div className="flex flex-wrap items-center gap-2">
          <LevelChip level={e.level} />
          <span className="text-sm">{words.detail(like)}</span>
        </div>
        {e.dismissed ? (
          <p className="text-sm text-muted">
            {t("oversight.alerts.dismissedBy", {
              name: text(e.dismissed.by.name),
              reason: words.reason(e.dismissed.reason),
            })}
          </p>
        ) : null}
        <Facts>
          {e.academy && d.standing ? (
            <Fact label={t("oversight.drawer.academy.label")}>
              <span className="block space-y-1">
                <EntityLink entity={{ kind: "academy", id: e.academy.id }}>
                  {text(e.academy.name)}
                </EntityLink>
                <span className="block text-xs text-muted">
                  {[
                    e.areaId ? names.area(e.areaId) : "",
                    d.standing.sports.map((s) => td(`oversight.sport.${s}`, s)).join(", "),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                  {d.standing.athletes ? (
                    <>
                      {" · "}
                      <CountValue value={d.standing.athletes} /> {t("oversight.map.athletes")}
                    </>
                  ) : null}
                </span>
                <span className="flex flex-wrap items-center gap-1.5">
                  <BandChip band={d.standing.band} score={d.standing.score} />
                  <LicenceChip status={d.standing.licenceStatus} />
                </span>
              </span>
            </Fact>
          ) : e.areaId ? (
            <Fact label={t("oversight.drawer.where")}>
              <EntityLink entity={{ kind: "area", id: e.areaId }}>
                {names.area(e.areaId)}
              </EntityLink>
            </Fact>
          ) : null}
          <Fact label={t("oversight.drawer.alert.since")}>
            {date(e.since)} · <span dir="ltr">{time(e.since)}</span>
          </Fact>
          <Fact label={t("oversight.drawer.alert.assigned")}>
            {e.assignedTo ? (
              <OfficialLine official={e.assignedTo} />
            ) : (
              t("oversight.drawer.alert.unassigned")
            )}
          </Fact>
          {e.acknowledged ? (
            <Fact label={t("oversight.alerts.acknowledged")}>
              <PersonLine detail={date(e.acknowledged.at)} person={e.acknowledged.by} />
            </Fact>
          ) : null}
        </Facts>
      </Section>

      <Section title={t("oversight.alerts.drawer.rule")}>
        <p className="text-sm">{sentence("oversight.alertRule.", d.rule)}</p>
        {d.standardKey ? (
          <p className="text-xs text-muted">
            {t("oversight.alerts.drawer.standard", {
              standard: caseWords.standard(d.standardKey),
              pillar: t(`oversight.pillar.${d.standardKey.split(".")[0] as "licensing"}`),
              version: d.packVersion ?? "",
            })}
          </p>
        ) : null}
      </Section>

      {d.figures.length ? (
        <Section title={t("oversight.alerts.drawer.figures")}>
          <div className="grid grid-cols-3 gap-3">
            {d.figures.map((f) => (
              <Stat
                key={f.key}
                hint={f.hint ? sentence("oversight.alertFigure.", f.hint) : undefined}
                label={sentence("oversight.alertFigure.", { key: f.key })}
                value={n(f.value)}
              />
            ))}
          </div>
        </Section>
      ) : null}

      {d.byAgeBand.length ? (
        <Section title={t("oversight.alerts.drawer.byAge")}>
          <ul className="space-y-1 text-sm">
            {d.byAgeBand.map((b) => (
              <li key={b.band} className="flex justify-between gap-3">
                <span>{t(`oversight.age.${b.band}`)}</span>
                <span className="tabular-nums">
                  {t("oversight.alerts.detail.sessions_below_ratio", {
                    below: n(b.below),
                    of: n(b.of),
                  })}
                </span>
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted">{t("oversight.alerts.drawer.byAgeNote")}</p>
        </Section>
      ) : null}

      {d.history.length ? (
        <Section title={t("oversight.alerts.drawer.history")}>
          <ChartFigure
            summary={t("oversight.alerts.drawer.historySummary", {
              from: day(d.history[0]!.weekOf),
              to: day(d.history[d.history.length - 1]!.weekOf),
              first: n(d.history[0]!.value),
              last: n(d.history[d.history.length - 1]!.value),
              change: change(d.history[0]!.value, d.history[d.history.length - 1]!.value),
            })}
            table={{
              head: [t("oversight.chart.week"), t("oversight.chart.value")],
              rows: d.history.map((h) => [day(h.weekOf), n(h.value)]),
            }}
            title={t("oversight.alerts.drawer.history")}
          >
            <Ltr>
              <BarChart
                aria-label={t("oversight.alerts.drawer.historyLabel", {
                  from: day(d.history[0]!.weekOf),
                  to: day(d.history[d.history.length - 1]!.weekOf),
                })}
                data={d.history.map((h, i) => ({
                  week:
                    i === d.history.length - 1
                      ? t("oversight.alerts.drawer.historyNow")
                      : day(h.weekOf),
                  value: h.value,
                }))}
                height={120}
              >
                <BarChart.XAxis dataKey="week" tickMargin={6} />
                <BarChart.Bar
                  dataKey="value"
                  fill="var(--mark)"
                  isAnimationActive={false}
                  maxBarSize={28}
                  radius={[2, 2, 0, 0]}
                />
              </BarChart>
            </Ltr>
          </ChartFigure>
        </Section>
      ) : null}

      <Section title={t("oversight.alerts.drawer.story")}>
        <Timeline aria-label={t("oversight.alerts.drawer.story")} density="compact" size="sm">
          {d.story.map((item, i) => {
            const reasonParam = item.text.params?.reason;
            const words2 = sentence(
              "oversight.alertStory.",
              item.text,
              typeof reasonParam === "string" ? { reason: words.reason(reasonParam as never) } : {},
            );
            return (
              <Timeline.Item key={`${item.at}-${i}`} align="start">
                <Timeline.Marker aria-hidden="true">
                  <Clock className="size-3.5" />
                </Timeline.Marker>
                <Timeline.Content>
                  <div className="space-y-0.5 pb-2 text-sm">
                    <p className="font-medium">
                      {item.opens ? <EntityLink entity={item.opens}>{words2}</EntityLink> : words2}
                    </p>
                    <p className="text-xs text-muted">
                      {date(item.at)} <span dir="ltr">{time(item.at)}</span>
                      {item.by ? ` · ${text(item.by.name)}` : ""}
                    </p>
                  </div>
                </Timeline.Content>
              </Timeline.Item>
            );
          })}
        </Timeline>
      </Section>
    </>
  );
}

/** The drawer's actions, each only where the server says the official may. */
export function AlertDrawerFooter({
  e,
  onDismiss,
  onAssign,
}: {
  e: AlertEntity;
  onDismiss: () => void;
  onAssign: () => void;
}) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const acknowledge = useAcknowledgeAlert();
  const caseRef = e.detail.story.find((s) => s.opens?.kind === "case")?.opens;
  return (
    <>
      {e.can.dismiss ? (
        <Button size="sm" variant="danger-soft" onPress={onDismiss}>
          {t("oversight.alerts.dismiss.action")}
        </Button>
      ) : null}
      {e.can.assign ? (
        <Button size="sm" variant="secondary" onPress={onAssign}>
          {t("oversight.alerts.assign")}
        </Button>
      ) : null}
      {e.can.openCase && caseRef ? (
        <Button
          size="sm"
          variant="secondary"
          onPress={() => void navigate(`/cases/${encodeURIComponent(caseRef.id)}`)}
        >
          {t("oversight.alerts.drawer.openCase")}
        </Button>
      ) : null}
      {e.can.planInspection && e.academy ? (
        <Button
          size="sm"
          variant="secondary"
          onPress={() =>
            void navigate(
              `/academies/${encodeURIComponent(e.academy!.id)}?sheet=plan-inspection&academy=${encodeURIComponent(e.academy!.id)}`,
            )
          }
        >
          {t("oversight.plan.action")}
        </Button>
      ) : null}
      {e.can.acknowledge ? (
        <Button
          isPending={acknowledge.isPending}
          size="sm"
          variant="primary"
          onPress={() =>
            acknowledge.mutate(
              { alertId: e.id },
              {
                onSuccess: () => notify.success(t("oversight.alerts.acknowledgedToast")),
                onError: () => notify.error(t("oversight.alerts.error")),
              },
            )
          }
        >
          {t("oversight.alerts.acknowledge")}
        </Button>
      ) : null}
    </>
  );
}
