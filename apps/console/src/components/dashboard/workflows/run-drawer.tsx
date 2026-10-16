import type { WorkflowRunDetail, WorkflowService } from "@academorix/api";
import { useCancelWorkflowRun, useRetryWorkflowRun, useWorkflowRun } from "@academorix/api/react";
import {
  ArrowRotateLeft,
  ArrowsRotateRight,
  CircleCheck,
  CircleXmark,
  Clock,
  Hourglass,
} from "@gravity-ui/icons";
import { useState } from "react";

import { ActivityTimeline, AttentionChip, notify, type ActivityEntry } from "@/components/platform";
import { useT } from "@/lib/i18n";

import { formatWhen } from "../audit/kit";
import { ConfirmDialog } from "../crud";
import { errorMessage } from "../crud/use-resource";
import { DrawerFacts, DrawerSection, OverlaySheet, ResourceDrawer } from "../drawer";
import { ErrorNote } from "../ui";
import { factLabel, RunStateChip, stepLabel, stepTone, workflowTitle } from "./kit";
import { showsDueAt } from "./model";

/*
 * One background process: its state, the step timeline (attempts, the last error, when the
 * next attempt or wake-up is due), the steps still ahead and the workflow's redacted facts (ids
 * only). Retry and Cancel show only where the server says `canRetry` / `canCancel`; cancelling
 * asks first, because the finished steps are undone. Polls every 5 s while open.
 */

export function WorkflowRunDrawer({
  open,
  onOpenChange,
}: {
  open: { service: WorkflowService; id: string } | null;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  return (
    <OverlaySheet
      ariaLabel={t("console.workflows.drawer.ariaLabel")}
      isOpen={open !== null}
      size="md"
      onOpenChange={onOpenChange}
    >
      {open ? (
        <RunBody key={`${open.service}:${open.id}`} id={open.id} service={open.service} />
      ) : null}
    </OverlaySheet>
  );
}

const ICONS = {
  success: <CircleCheck aria-hidden className="size-3.5" />,
  danger: <CircleXmark aria-hidden className="size-3.5" />,
  current: <ArrowsRotateRight aria-hidden className="size-3.5" />,
  warning: <Clock aria-hidden className="size-3.5" />,
  muted: <Hourglass aria-hidden className="size-3.5" />,
  default: <Hourglass aria-hidden className="size-3.5" />,
} as const;

function RunBody({ service, id }: { service: WorkflowService; id: string }) {
  const t = useT();
  const q = useWorkflowRun(service, id);
  const retry = useRetryWorkflowRun();
  const cancel = useCancelWorkflowRun();
  const [confirming, setConfirming] = useState(false);

  if (q.isError && !q.data)
    return (
      <ResourceDrawer hideCancel title={t("console.workflows.drawer.ariaLabel")}>
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      </ResourceDrawer>
    );
  if (!q.data)
    return (
      <ResourceDrawer hideCancel title={t("console.workflows.drawer.ariaLabel")}>
        <p className="type-small text-muted">{t("console.workflows.drawer.loading")}</p>
      </ResourceDrawer>
    );

  const d: WorkflowRunDetail = q.data;
  const run = d.run;

  const doRetry = async () => {
    try {
      await retry.mutateAsync({ service, id });
      notify.success(t("console.workflows.retried"));
    } catch (e) {
      notify.danger(t("console.workflows.retryFailed"), { description: errorMessage(e) });
    }
  };
  const doCancel = async () => {
    try {
      await cancel.mutateAsync({ service, id });
      notify.success(t("console.workflows.cancelled"));
    } catch (e) {
      notify.danger(t("console.workflows.cancelFailed"), { description: errorMessage(e) });
    }
  };

  const entries: ActivityEntry[] = d.steps.map((s) => {
    const tone = stepTone(s.state);
    const meta = [
      t.dynamic(`console.workflows.stepState.${s.state}`, s.state),
      s.kind === "sleep" ? t("console.workflows.drawer.timer") : null,
      s.attempts > 1 ? t("console.workflows.drawer.attempts", { count: s.attempts }) : null,
      s.compensationAttempts > 0
        ? t("console.workflows.drawer.undoAttempts", { count: s.compensationAttempts })
        : null,
      s.dueAt && showsDueAt(s.state)
        ? t("console.workflows.drawer.dueAt", { when: formatWhen(s.dueAt) })
        : s.finishedAt
          ? formatWhen(s.finishedAt)
          : null,
    ]
      .filter(Boolean)
      .join(" · ");
    return {
      id: `${s.index}`,
      icon: ICONS[tone],
      status: tone,
      title: stepLabel(t, s.name),
      meta,
      detail: s.error ? <span className="text-danger">{s.error}</span> : undefined,
    };
  });

  return (
    <>
      <ResourceDrawer
        hideCancel
        meta={
          <>
            <RunStateChip state={run.state} />
            {run.attention ? (
              <AttentionChip label={t("console.workflows.attention")} status="action_required" />
            ) : null}
          </>
        }
        primary={
          d.canRetry
            ? {
                label: t("console.workflows.retry"),
                icon: <ArrowsRotateRight aria-hidden className="size-4" />,
                isPending: retry.isPending,
                onPress: () => void doRetry(),
              }
            : undefined
        }
        secondary={
          d.canCancel
            ? [
                {
                  label: t("console.workflows.cancel"),
                  icon: <ArrowRotateLeft aria-hidden className="size-4 rtl:-scale-x-100" />,
                  variant: "danger-soft",
                  isPending: cancel.isPending,
                  onPress: () => setConfirming(true),
                },
              ]
            : undefined
        }
        subtitle={`${formatWhen(run.createdAt)} · ${run.startedBy}`}
        title={workflowTitle(t, run.workflow, run.title)}
      >
        <div className="space-y-5 px-1">
          {run.error ? (
            <p className="rounded-md bg-danger-soft p-3 text-sm text-danger-soft-foreground">
              {run.error}
            </p>
          ) : null}
          <DrawerFacts
            items={[
              { label: t("console.workflows.drawer.started"), value: formatWhen(run.createdAt) },
              { label: t("console.workflows.drawer.updated"), value: formatWhen(run.updatedAt) },
              ...(run.finishedAt
                ? [
                    {
                      label: t("console.workflows.drawer.finished"),
                      value: formatWhen(run.finishedAt),
                    },
                  ]
                : []),
              { label: t("console.workflows.drawer.startedBy"), value: run.startedBy },
              ...(run.key
                ? [
                    {
                      label: t("console.workflows.drawer.key"),
                      value: <bdi>{run.key}</bdi>,
                      wide: true,
                    },
                  ]
                : []),
              ...d.facts.map((f) => ({
                label: factLabel(t, f.key),
                value: <bdi>{f.value || "—"}</bdi>,
              })),
            ]}
          />
          <DrawerSection title={t("console.workflows.drawer.steps")}>
            <ActivityTimeline entries={entries} label={t("console.workflows.drawer.steps")} />
          </DrawerSection>
          {d.upcoming.length ? (
            <DrawerSection title={t("console.workflows.drawer.upcoming")}>
              <ol className="type-small list-decimal space-y-1 ps-5 text-muted">
                {d.upcoming.map((n) => (
                  <li key={n}>{stepLabel(t, n)}</li>
                ))}
              </ol>
            </DrawerSection>
          ) : null}
        </div>
      </ResourceDrawer>
      <ConfirmDialog
        isOpen={confirming}
        spec={{
          title: t("console.workflows.cancelTitle"),
          body: t("console.workflows.cancelBody"),
          confirmLabel: t("console.workflows.cancelConfirm"),
          tone: "danger",
        }}
        onConfirm={doCancel}
        onOpenChange={setConfirming}
      />
    </>
  );
}
