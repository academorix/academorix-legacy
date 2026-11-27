import { useAssistantWorkflows, useMyAssistantJobs } from "@academorix/api/react";
import { buttonVariants } from "@heroui/react";
import { useMemo } from "react";
import { Link } from "react-router";

import { LifecycleChip } from "@/components/platform";
import { AiMark } from "@/components/platform/ai-mark";
import { useT } from "@/lib/i18n";

import { formatDate } from "../format";
import { Panel } from "../ui";
import {
  BRIEF_KIND,
  todayBrief,
  todayGroups,
  type TodayBrief,
  type TodayGroup,
} from "./today-model";

/*
 * Home "Today" (R1-104): what the Assistant has prepared for the signed-in person TODAY. It reads
 * only the person's OWN workflow runs (`myAssistantJobs`) and the server's per-workflow `available`.
 * Today's morning brief shows once, as the "Your brief" line; the other runs started today are
 * grouped by their real kind (attendance, reports, money, marketing). Earlier runs are not "Today":
 * they stay in Activity, Jobs. The "Open" action is the link the server gives for the run (the
 * result in the person's inbox, where the existing approval flow lives). It writes nothing.
 *
 * The role home band (`studio/role-home.tsx`) mounts it below the page header, between the
 * Assistant prompt and Needs you, and only while the server says AI is on for the person; it hands
 * the brief's period to Needs you so the brief is listed in one place.
 */

export interface TodayView {
  brief: TodayBrief | null;
  groups: TodayGroup[];
}

/** Today's brief and today's other prepared runs, as of `now` (ms). Mount only while AI is available. */
export function useToday(now: number): TodayView {
  const workflows = useAssistantWorkflows();
  const jobs = useMyAssistantJobs();
  const list = jobs.data?.jobs;
  const kinds = useMemo(
    () => new Set((workflows.data?.workflows ?? []).filter((w) => w.available).map((w) => w.kind)),
    [workflows.data],
  );
  return useMemo(
    () => ({
      brief: kinds.has(BRIEF_KIND) ? todayBrief(list ?? [], new Date(now)) : null,
      groups: todayGroups(list ?? [], kinds, new Date(now)),
    }),
    [list, kinds, now],
  );
}

/** The Today card. Renders nothing while nothing waits today. */
export function TodayCard({ today }: { today: TodayView }) {
  const t = useT();
  const { brief, groups } = today;
  if (!groups.length && !brief) return null;
  return (
    <Panel
      action={<AiMark size={16} />}
      description={t("console.home.today.description")}
      title={t("console.home.today.title")}
    >
      <div className="space-y-4" data-testid="home-today">
        {brief ? (
          <div
            className="flex flex-wrap items-center justify-between gap-3 rounded-surface border border-separator p-3"
            data-testid="home-today-brief"
          >
            <div className="min-w-0">
              <p className="type-label m-0 text-muted">{t("console.home.today.brief.label")}</p>
              <p className="type-body m-0">
                {brief.ready
                  ? t("console.home.today.brief.ready")
                  : t("console.home.today.brief.preparing")}
              </p>
            </div>
            {brief.ready && brief.job.link ? (
              <Link
                className={buttonVariants({ size: "sm", variant: "secondary" })}
                to={brief.job.link}
              >
                {t("console.home.today.brief.open")}
              </Link>
            ) : (
              <LifecycleChip label={t("console.home.today.status.pending")} status="pending" />
            )}
          </div>
        ) : null}
        {groups.map((g) => (
          <section key={g.area} aria-labelledby={`today-${g.area}`}>
            <h3 className="type-label m-0 mb-2 text-muted" id={`today-${g.area}`}>
              {t(`console.home.today.area.${g.area}`)}
            </h3>
            <ul className="m-0 flex list-none flex-col gap-2 p-0">
              {g.items.map((i) => (
                <li
                  key={i.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-control border border-separator px-3 py-2"
                >
                  <div className="flex min-w-0 flex-wrap items-center gap-3">
                    <LifecycleChip
                      label={t(
                        `console.home.today.status.${i.status === "sent" ? "ready" : "pending"}`,
                      )}
                      status={i.status === "sent" ? "published" : "pending"}
                    />
                    <span className="type-body">{kindLabel(t, i.kind)}</span>
                    <span className="type-small text-muted">{formatDate(i.startedAt)}</span>
                  </div>
                  {i.link ? (
                    <Link
                      aria-label={`${t("console.home.today.open")}: ${kindLabel(t, i.kind)}`}
                      className={buttonVariants({ size: "sm", variant: "secondary" })}
                      to={i.link}
                    >
                      {t("console.home.today.open")}
                    </Link>
                  ) : null}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Panel>
  );
}

function kindLabel(t: ReturnType<typeof useT>, kind: string): string {
  if (kind === "term_report") return t("console.home.today.kind.term_report");
  if (kind === "family_weekly") return t("console.home.today.kind.family_weekly");
  return t("console.home.today.kind.other");
}
