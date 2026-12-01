import type { TimelineIncident, VisitTimeline } from "@academorix/oversight-api";
import { useVisitTimeline } from "@academorix/oversight-api/react";

import { QueryState } from "@/components/kit/kit";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import {
  durationParts,
  timelineCounts,
  timelineRows,
  type TimelineRow,
} from "@/functions/visit-mode.function";

/*
 * The supervisor's timeline of a visit (wave 5, officials with `can.reviewVisits`): what the app recorded from Start
 * to Close, oldest first: events, pauses, the app out of sight, proofs of place, incidents and amendments, with the
 * time on site and what the answers look like. Times are the phone's own. Nothing here says where anyone was (a stamp
 * is a kind and a time), and nothing names a person: an incident is a kind, a place and roles; a worry about a child
 * is only that the report was made.
 */

/** Whole minutes of a number of seconds, said in words ("under a minute", "12 min", "1 h 5 min"). */
export function useDuration() {
  const { t } = useI18n();
  const { n } = useFmt();
  return (seconds: number): string => {
    if (seconds < 60) return t("oversight.visitTimeline.duration.lt");
    const { hours, minutes } = durationParts(seconds);
    return hours > 0
      ? t("oversight.visitTimeline.duration.hm", { hours: n(hours), minutes: n(minutes) })
      : t("oversight.visitTimeline.duration.m", { minutes: n(minutes) });
  };
}

export function VisitTimelineSection({ inspectionId }: { inspectionId: string }) {
  const { t } = useI18n();
  const query = useVisitTimeline(inspectionId);
  return (
    <section
      aria-labelledby="visit-timeline-title"
      className="space-y-3 rounded-surface bg-surface p-4 shadow-surface"
      data-testid="visit-timeline"
    >
      <div className="space-y-1">
        <h2 className="type-section-title" id="visit-timeline-title">
          {t("oversight.visitTimeline.title")}
        </h2>
        <p className="text-sm text-muted">{t("oversight.visitTimeline.intro")}</p>
      </div>
      <QueryState compact query={query} rows={4}>
        {(timeline) => <TimelineBody timeline={timeline} />}
      </QueryState>
    </section>
  );
}

function TimelineBody({ timeline }: { timeline: VisitTimeline }) {
  const { t } = useI18n();
  const { n } = useFmt();
  const duration = useDuration();
  const rows = timelineRows(timeline);
  const a = timeline.analysis;
  const counts = timelineCounts(rows);
  const facts: [string, string][] = [
    [t("oversight.visitTimeline.fact.onSite"), duration(a.onSiteSeconds)],
    [t("oversight.visitTimeline.fact.away"), duration(a.outOfAppSeconds)],
    [t("oversight.visitTimeline.fact.answers"), n(a.answers)],
    [t("oversight.visitTimeline.fact.fast"), n(a.fastAnswers)],
    [
      t("oversight.visitTimeline.fact.median"),
      a.medianSecondsPerAnswer === null
        ? t("oversight.visitTimeline.fact.none")
        : t("oversight.visitTimeline.fact.seconds", { seconds: n(a.medianSecondsPerAnswer) }),
    ],
  ];
  return (
    <div className="space-y-3">
      <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1.5 text-sm">
        {facts.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted">{label}</dt>
            <dd className="font-medium">{value}</dd>
          </div>
        ))}
      </dl>
      {rows.length === 0 ? (
        <p className="text-sm text-muted">{t("oversight.visitTimeline.empty")}</p>
      ) : (
        <>
          <p className="text-xs text-muted">
            {t("oversight.visitTimeline.counts", {
              events: n(counts.event + counts.stamp),
              pauses: n(counts.pause),
              incidents: n(counts.incident),
              amendments: n(counts.amendment),
            })}
          </p>
          <ol className="divide-y divide-separator" aria-label={t("oversight.visitTimeline.title")}>
            {rows.map((row) => (
              <TimelineItem key={row.id} row={row} timeline={timeline} />
            ))}
          </ol>
        </>
      )}
    </div>
  );
}

function TimelineItem({ row, timeline }: { row: TimelineRow; timeline: VisitTimeline }) {
  const { t, td } = useI18n();
  const { time } = useFmt();
  const duration = useDuration();
  const text = (() => {
    switch (row.kind) {
      case "event":
        return td(`oversight.visitTimeline.event.${row.word}`, row.word ?? "");
      case "pause":
        return t("oversight.visitTimeline.pause", {
          reason: td(`oversight.visit.mode.reason.${row.word}`, row.word ?? ""),
        });
      case "resume":
        return t("oversight.visitTimeline.resume");
      case "left":
        return t("oversight.visitTimeline.left");
      case "returned":
        return t("oversight.visitTimeline.returned", { time: duration(row.seconds ?? 0) });
      case "stamp":
        return td(`oversight.inspector.outbox.kind.stamp.${row.word}`, row.word ?? "");
      case "incident":
        return row.incident ? incidentText(row.incident) : "";
      case "amendment": {
        const amendment =
          row.amendmentIndex !== undefined ? timeline.amendments[row.amendmentIndex] : undefined;
        return t("oversight.visitTimeline.amended", { reason: amendment?.reason ?? "" });
      }
    }
  })();

  function incidentText(incident: TimelineIncident): string {
    const kind = t(`oversight.visitIncident.kind.${incident.kind}`);
    // A worry about a child is a fact and a time: whether the report was made, and nothing else.
    if (incident.kind === "child_safety_worry")
      return `${kind}: ${t(
        incident.statutoryReport?.recorded
          ? "oversight.visitIncident.statutory.yes"
          : "oversight.visitIncident.statutory.no",
      )}`;
    const where = incident.where ? t(`oversight.visitIncident.place.${incident.where}`) : "";
    return where ? `${kind} · ${where}` : kind;
  }

  return (
    <li className="flex items-baseline gap-3 py-2 text-sm">
      <time className="w-14 shrink-0 text-xs text-muted tabular-nums" dateTime={row.at}>
        {time(row.at)}
      </time>
      <span className="min-w-0">{text}</span>
    </li>
  );
}
