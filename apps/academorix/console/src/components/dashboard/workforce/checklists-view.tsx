import type { WorkforceChecklist } from "@academorix/api";
import { useWorkforceChecklists } from "@academorix/api/react";
import { Chip, Input, Label, ProgressBar, TextField } from "@heroui/react";
import { useSearchParams } from "react-router";

import { PageState } from "@/components/platform/page-states";
import { useT } from "@/components/i18n/i18n";

import { formatDate } from "../datetime";
import { PageShell } from "../layout";
import { EnumCombobox } from "../pickers";
import { isIsoDate, KindTag, shiftLine, today, useStaffNames, useVenueNames } from "./kit";
import { TaskRow } from "./tasks-view";

/*
 * Workforce → Opening and closing (`/workforce/checklists`, R1-113 `OpeningClosing`): one day's
 * opening and closing checklists (`?on=`, `?venue=`), each a template's lines on a shift with its
 * progress. A line is ticked like any duty task (its person, whoever is on the shift, or a manager
 * in reach); the server groups and counts. Checklists are put on shifts from Task templates.
 */

export function WorkforceChecklistsView() {
  const t = useT();
  const [params, setParams] = useSearchParams();
  const asked = params.get("on");
  const on = isIsoDate(asked) ? asked : today();
  const venue = params.get("venue");
  const venues = useVenueNames();
  const names = useStaffNames();
  const day = useWorkforceChecklists({ on, venueId: venue ?? undefined });
  const items = day.data?.items ?? [];
  const complete = items.filter((c) => c.complete).length;

  const setParam = (key: string, value: string | null) =>
    setParams(
      (p) => {
        const out = new URLSearchParams(p);
        if (value) out.set(key, value);
        else out.delete(key);
        return out;
      },
      { replace: true },
    );

  return (
    <PageShell
      description={t("console.workforce.checklists.hint")}
      title={t("console.workforce.checklists.title")}
      variant="list"
    >
      <div className="space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-wrap items-end gap-3">
            <TextField
              className="w-48"
              type="date"
              value={on}
              onChange={(v) => setParam("on", isIsoDate(v) && v !== today() ? v : null)}
            >
              <Label>{t("console.workforce.day")}</Label>
              <Input />
            </TextField>
            <div className="w-56">
              <EnumCombobox
                allLabel={t("console.workforce.allVenues")}
                isLoading={venues.isLoading}
                label={t("console.workforce.venue")}
                options={venues.options}
                value={venue}
                onChange={(v) => setParam("venue", v)}
              />
            </div>
          </div>
          {day.data ? (
            <p className="type-small type-data text-muted" role="status">
              {t("console.workforce.checklists.summary", { complete, total: items.length })}
            </p>
          ) : null}
        </div>
        <PageState
          count={day.data ? items.length : undefined}
          empty={{
            title: t("console.workforce.checklists.empty"),
            why: t("console.workforce.checklists.emptyHint", { date: formatDate(on) }),
          }}
          error={day.error}
          isPending={day.isPending}
          label={t("console.workforce.checklists.loading")}
          rows={3}
          onRetry={() => void day.refetch()}
        >
          <ul className="grid gap-4 lg:grid-cols-2">
            {items.map((c) => (
              <li key={`${c.shiftId}:${c.templateId}`}>
                <ChecklistCard checklist={c} names={names} venues={venues.names} />
              </li>
            ))}
          </ul>
        </PageState>
      </div>
    </PageShell>
  );
}

function ChecklistCard({
  checklist: c,
  names,
  venues,
}: {
  checklist: WorkforceChecklist;
  names: ReadonlyMap<string, string>;
  venues: ReadonlyMap<string, string>;
}) {
  const t = useT();
  const pct = c.total ? Math.round((c.done / c.total) * 100) : 0;
  return (
    <section
      aria-label={
        c.templateName ??
        t(
          c.checklist === "opening"
            ? "console.workforce.kind.opening"
            : "console.workforce.kind.closing",
        )
      }
      className="space-y-3 rounded-surface border border-separator bg-surface p-4"
    >
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <h2 className="type-body font-semibold">
            {c.templateName ?? t("console.workforce.checklists.untitled")}
          </h2>
          <p className="type-small text-muted">{shiftLine(c, venues)}</p>
        </div>
        <div className="flex items-center gap-2">
          <KindTag kind={c.checklist} />
          <Chip color={c.complete ? "success" : "default"} size="sm" variant="soft">
            <Chip.Label>
              {c.complete
                ? t("console.workforce.checklists.complete")
                : t("console.workforce.checklists.inProgress")}
            </Chip.Label>
          </Chip>
        </div>
      </header>
      <div className="space-y-1">
        <ProgressBar
          aria-label={t("console.workforce.checklists.progressA11y", {
            done: c.done,
            total: c.total,
          })}
          size="sm"
          value={pct}
        >
          <ProgressBar.Track>
            <ProgressBar.Fill />
          </ProgressBar.Track>
        </ProgressBar>
        <p className="type-small type-data text-muted">
          {t("console.workforce.checklists.progress", { done: c.done, total: c.total })}
        </p>
      </div>
      <ul className="divide-y divide-separator rounded-control border border-separator">
        {c.tasks.map((task) => (
          <TaskRow key={task.id} names={names} shift={null} task={task} venues={venues} />
        ))}
      </ul>
    </section>
  );
}
