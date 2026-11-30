import type {
  ApplicationEvent,
  ApplicationEventKind,
  ApplicationStatus,
} from "@academorix/oversight-api";
import { CircleCheck, CircleQuestion, CircleXmark, Clock, Envelope, Eye } from "@gravity-ui/icons";
import type { ComponentType, SVGProps } from "react";

import { OfficialLine } from "@/components/case-kit/case-kit";
import { StatusChip } from "@/components/kit-console/status-chip";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";

/*
 * What the registration screens share: the status of an application as an icon and a word (never colour
 * alone), and its timeline, newest last, each event with who did it (an official, or the system's clock) and,
 * for a decision or a request, the official's own words. No event names a person other than the official.
 */

type Icon = ComponentType<SVGProps<SVGSVGElement>>;
type Tone = "success" | "warning" | "danger" | "accent" | "default";

const STATUS: Record<ApplicationStatus, { tone: Tone; icon: Icon }> = {
  received: { tone: "default", icon: Envelope },
  in_review: { tone: "accent", icon: Eye },
  needs_information: { tone: "warning", icon: CircleQuestion },
  approved: { tone: "success", icon: CircleCheck },
  declined: { tone: "danger", icon: CircleXmark },
};

export function ApplicationStatusChip({ status }: { status: ApplicationStatus }) {
  const { t } = useI18n();
  return (
    <StatusChip
      icon={STATUS[status].icon}
      label={t(`oversight.applications.status.${status}`)}
      tone={STATUS[status].tone}
    />
  );
}

const EVENT_ICON: Record<ApplicationEventKind, Icon> = {
  received: Envelope,
  review_started: Eye,
  information_requested: CircleQuestion,
  information_received: Clock,
  approved: CircleCheck,
  declined: CircleXmark,
};

export function ApplicationTimeline({ events }: { events: readonly ApplicationEvent[] }) {
  const { t } = useI18n();
  const { date, time } = useFmt();
  return (
    <ol aria-label={t("oversight.applications.timeline")} className="space-y-4">
      {events.map((e, i) => {
        const Glyph = EVENT_ICON[e.kind];
        return (
          <li key={`${e.at}-${e.kind}-${i}`} className="flex gap-3">
            <span
              aria-hidden
              className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-full bg-surface-secondary"
            >
              <Glyph className="size-4" />
            </span>
            <div className="min-w-0 space-y-1 text-sm">
              <p className="font-medium">{t(`oversight.applications.event.${e.kind}`)}</p>
              <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted">
                <span>{t("oversight.reports.when", { date: date(e.at), time: time(e.at) })}</span>
                {e.by ? (
                  <OfficialLine official={e.by} />
                ) : (
                  <span>{t("oversight.applications.bySystem")}</span>
                )}
              </p>
              {e.note ? <p className="max-w-prose break-words">{e.note}</p> : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
