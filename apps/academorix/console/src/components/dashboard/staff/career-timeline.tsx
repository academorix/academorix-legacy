import { EmptyState } from "@/components/platform/empty-state";
import type { AdminStaffRow, StaffAssignmentsView, StaffFile } from "@academorix/api";
import { useStaffAssignments } from "@academorix/api/react";
import {
  ArrowRightArrowLeft,
  Briefcase,
  Cup,
  Flag,
  FileText,
  PersonWorker,
} from "@gravity-ui/icons";
import { Timeline } from "@heroui-pro/react/timeline";
import { useTenant } from "@academorix/tenancy";

import { useT } from "@/components/i18n/i18n";

import { formatDate } from "../format";
import { careerMoves } from "./staff-assignments-model";
import { useStaffLabels } from "./staff-labels";

/*
 * Career timeline — from the first recorded role to now, newest first (HeroUI Pro Timeline):
 * experience (started / left), joining this academy (the pay profile's start, payroll staff only),
 * achievements and milestones, HR documents issued, and (ACA-448) branch assignments and completed
 * transfers from the tenancy assignments read. Built only from what the server returned; nothing is
 * invented. A caller the assignments read refuses simply sees no branch moves.
 */

interface Entry {
  key: string;
  date: string;
  title: string;
  detail?: string;
  icon: typeof Cup;
  status: "success" | "current" | "default";
}

export function careerEntries(
  f: StaffFile,
  t: ReturnType<typeof useT>,
  l: ReturnType<typeof useStaffLabels>,
  academy: string | null,
  moves?: StaffAssignmentsView | null,
): Entry[] {
  const out: Entry[] = [];
  for (const m of moves ? careerMoves(moves) : [])
    out.push({
      key: m.key,
      date: m.date,
      title:
        m.kind === "transferred"
          ? t("console.staff.timeline.transferred", {
              from: m.values.from,
              to: m.values.to,
              role: l.title(m.values.role),
            })
          : t("console.staff.timeline.assigned", {
              branch: m.values.branch,
              role: l.title(m.values.role),
            }),
      icon: m.kind === "transferred" ? ArrowRightArrowLeft : PersonWorker,
      status: "default",
    });
  for (const x of f.experience) {
    out.push({
      key: `xs-${x.id}`,
      date: x.startsOn,
      title: t("console.staff.timeline.started", { role: x.role, organisation: x.organisation }),
      detail: x.summary || undefined,
      icon: Briefcase,
      status: "default",
    });
    if (x.endsOn)
      out.push({
        key: `xe-${x.id}`,
        date: x.endsOn,
        title: t("console.staff.timeline.left", { organisation: x.organisation }),
        icon: Briefcase,
        status: "default",
      });
  }
  if (f.compensation)
    out.push({
      key: "joined",
      date: f.compensation.startsOn,
      title: academy
        ? t("console.staff.timeline.joinedNamed", { academy })
        : t("console.staff.timeline.joined"),
      icon: PersonWorker,
      status: "current",
    });
  for (const a of f.achievements)
    out.push({
      key: `a-${a.id}`,
      date: a.achievedOn,
      title: a.title,
      detail: a.details || t(`console.staff.file.achievementKind.${a.kind}`),
      icon: a.kind === "milestone" ? Flag : Cup,
      status: "success",
    });
  for (const d of f.documents)
    if (d.issuedOn)
      out.push({
        key: `d-${d.id}`,
        date: d.issuedOn,
        title: t("console.staff.timeline.document", { kind: l.documentKind(d.kind) }),
        detail: d.title,
        icon: FileText,
        status: "default",
      });
  return out.sort((x, y) => y.date.localeCompare(x.date));
}

export function CareerTimeline({ file: f, row }: { file: StaffFile; row: AdminStaffRow }) {
  const t = useT();
  const l = useStaffLabels();
  const { tenant } = useTenant();
  const moves = useStaffAssignments({ staffId: row.staff.id });
  const items = careerEntries(f, t, l, tenant?.name ?? null, moves.data ?? null);
  return (
    <div className="space-y-4">
      <div>
        <h3 className="type-h3">{t("console.staff.tab.timeline")}</h3>
        <p className="type-small mt-0.5 text-muted">{t("console.staff.timeline.note")}</p>
      </div>
      {items.length ? (
        <Timeline density="compact" size="sm">
          {items.map((e) => {
            const I = e.icon;
            return (
              <Timeline.Item key={e.key} align={e.detail ? "start" : "center"} status={e.status}>
                <Timeline.Marker aria-hidden="true">
                  <I />
                </Timeline.Marker>
                <Timeline.Content className="gap-1">
                  <div className="flex min-w-0 flex-col gap-1 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
                    <p className="m-0 type-small font-medium leading-tight">
                      <bdi dir="auto">{e.title}</bdi>
                    </p>
                    <time className="type-small shrink-0 text-muted" dateTime={e.date}>
                      {formatDate(e.date)}
                    </time>
                  </div>
                  {e.detail ? (
                    <p className="type-small m-0 text-muted">
                      <bdi dir="auto">{e.detail}</bdi>
                    </p>
                  ) : null}
                </Timeline.Content>
              </Timeline.Item>
            );
          })}
        </Timeline>
      ) : (
        <EmptyState
          title={t("console.staff.timeline.empty")}
          why={t("console.staff.timeline.emptyBody")}
        />
      )}
    </div>
  );
}
