import {
  useAssistantAvailability,
  useAssistantWorkflows,
  useMyAssistantJobs,
} from "@academorix/api/react";
import { Button } from "@heroui/react";
import { useMemo } from "react";
import { Link } from "react-router";

import { LifecycleChip } from "@/components/platform";
import { AiMark } from "@/components/platform/ai-mark";
import { useT } from "@/lib/i18n";

import { formatDate } from "../format";
import { Panel } from "../ui";
import { readyBrief, todayGroups } from "./today-model";

/*
 * Home "Today" (R1-104): what the Assistant has prepared for the signed-in person, grouped by
 * area (attendance, money, marketing). It reads only the person's OWN workflow runs
 * (`myAssistantJobs`) and the server's per-workflow `available`; the "Open" action is the link the
 * server gives for the run (the result in the person's inbox, where the existing approval flow
 * lives). It writes nothing. Nothing renders while AI is off for the academy or the person, or
 * while nothing is waiting.
 */
export function TodayQueue() {
  const availability = useAssistantAvailability();
  const on = availability.data?.available === true;
  if (!on) return null;
  return <TodayQueueBody />;
}

function TodayQueueBody() {
  const t = useT();
  const workflows = useAssistantWorkflows();
  const jobs = useMyAssistantJobs();
  const list = useMemo(() => jobs.data?.jobs ?? [], [jobs.data]);
  const kinds = useMemo(
    () => new Set((workflows.data?.workflows ?? []).filter((w) => w.available).map((w) => w.kind)),
    [workflows.data],
  );
  const groups = useMemo(() => todayGroups(list, kinds), [list, kinds]);
  const brief = kinds.has("coach_brief") ? readyBrief(list) : null;
  if (!groups.length && !brief) return null;
  return (
    <Panel
      action={<AiMark size={16} />}
      description={t("console.home.today.description")}
      title={t("console.home.today.title")}
    >
      <div className="space-y-4" data-testid="home-today">
        {brief?.link ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-surface border border-separator p-3">
            <div className="min-w-0">
              <p className="type-label m-0 text-muted">{t("console.home.today.brief.label")}</p>
              <p className="type-body m-0">{t("console.home.today.brief.ready")}</p>
            </div>
            <Link to={brief.link}>
              <Button size="sm" variant="secondary">
                {t("console.home.today.brief.open")}
              </Button>
            </Link>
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
                    <Link to={i.link}>
                      <Button size="sm" variant="secondary">
                        {t("console.home.today.open")}
                      </Button>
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
  if (kind === "coach_brief") return t("console.home.today.kind.coach_brief");
  if (kind === "term_report") return t("console.home.today.kind.term_report");
  return t("console.home.today.kind.other");
}
