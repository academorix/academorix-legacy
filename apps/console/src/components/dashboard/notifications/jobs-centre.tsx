import {
  useBackgroundJobs,
  useDiscardBackgroundJob,
  useRetryBackgroundJob,
} from "@academorix/api/react";
import type { BackgroundJob } from "@academorix/domain";
import { ArrowRotateRight, ArrowUpRightFromSquare, TrashBin } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { clsx } from "clsx";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";

import { EmptyState } from "@/components/platform/empty-state";
import { ErrorState } from "@/components/platform/error-state";
import { OPEN_JOBS_EVENT } from "@/components/platform/events";
import { notify } from "@/components/platform/notify";
import { LifecycleChip } from "@/components/platform/status";
import { useT } from "@/components/i18n/i18n";

import { ConfirmDialog } from "../crud";
import { OverlaySheet, ResourceDrawer } from "../drawer";
import { RowsSkeleton } from "../ui";
import { consoleLink, groupJobs, isResumed, jobActions } from "./jobs-centre-model";
import { useNotificationLabels } from "./labels";
import { JobFileButton, JobProgress } from "./running-jobs";

/**
 * The jobs centre (V2 / V3): the member's own running and recent background work — imports,
 * exports, bulk sends, sample data — with progress, the file or page each one made, and "Try
 * again" where the server can carry a failed job on from its checkpoint (for a day), with
 * "Discard" beside it to delete what the job kept for that now (ACA-2467; confirmed in a
 * `ConfirmDialog`: the kept file is deleted for good). Mounted once in the shell
 * and opened through `openJobs()` (the bell, ⌘K, an import drawer, a "job already running"
 * toast). It reads the same jobs query as the bell; the live feed (`background_job`) refreshes it
 * the moment a job moves, and the poll stays as the fallback.
 */
export function JobsCentre() {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [focus, setFocus] = useState<string | null>(null);
  useEffect(() => {
    const onOpen = (e: Event) => {
      const id = (e as CustomEvent<{ jobId?: string | null } | null>).detail?.jobId ?? null;
      setFocus(id);
      setOpen(true);
    };
    window.addEventListener(OPEN_JOBS_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_JOBS_EVENT, onOpen);
  }, []);
  return (
    <OverlaySheet
      ariaLabel={t("console.jobs.title")}
      isOpen={open}
      size="md"
      onOpenChange={setOpen}
    >
      {open ? <JobsBody focus={focus} onClose={() => setOpen(false)} /> : null}
    </OverlaySheet>
  );
}

function JobsBody({ focus, onClose }: { focus: string | null; onClose: () => void }) {
  const t = useT();
  const q = useBackgroundJobs();
  const groups = groupJobs(q.data?.items ?? []);
  const empty = !groups.running.length && !groups.finished.length;
  return (
    <ResourceDrawer
      bodyClassName="space-y-6"
      cancelLabel={t("console.jobs.close")}
      subtitle={t("console.jobs.subtitle")}
      title={t("console.jobs.title")}
    >
      {q.isPending ? (
        <RowsSkeleton label={t("console.jobs.loading")} rows={4} />
      ) : q.isError ? (
        <ErrorState compact error={q.error} onRetry={() => void q.refetch()} />
      ) : empty ? (
        <EmptyState
          pictogram="report"
          title={t("console.jobs.emptyTitle")}
          why={t("console.jobs.emptyWhy")}
        />
      ) : (
        <>
          {groups.running.length ? (
            <JobSection
              focus={focus}
              jobs={groups.running}
              title={t("console.jobs.running", { count: groups.running.length })}
              onClose={onClose}
            />
          ) : null}
          {groups.finished.length ? (
            <JobSection
              focus={focus}
              jobs={groups.finished}
              title={t("console.jobs.recent")}
              onClose={onClose}
            />
          ) : null}
          <p className="type-caption text-muted">{t("console.jobs.keptNote")}</p>
        </>
      )}
    </ResourceDrawer>
  );
}

function JobSection({
  title,
  jobs,
  focus,
  onClose,
}: {
  title: string;
  jobs: readonly BackgroundJob[];
  focus: string | null;
  onClose: () => void;
}) {
  return (
    <section aria-label={title}>
      <h3 className="mb-2 type-caption font-semibold tracking-wide text-muted uppercase">
        {title}
      </h3>
      <ul className="divide-y divide-separator/60 rounded-surface border border-separator/60 bg-surface">
        {jobs.map((j) => (
          <li key={j.id}>
            <JobRow focused={j.id === focus} job={j} onClose={onClose} />
          </li>
        ))}
      </ul>
    </section>
  );
}

export function JobRow({
  job,
  focused,
  onClose,
}: {
  job: BackgroundJob;
  focused: boolean;
  onClose: () => void;
}) {
  const t = useT();
  const labels = useNotificationLabels();
  const navigate = useNavigate();
  const retry = useRetryBackgroundJob();
  const discard = useDiscardBackgroundJob();
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  // Brought to the front from a toast or a drawer: scroll to it and give it focus.
  useEffect(() => {
    if (!focused) return;
    ref.current?.scrollIntoView({ block: "nearest" });
    ref.current?.focus({ preventScroll: true });
  }, [focused]);
  const actions = jobActions(job);
  const link = consoleLink(job.link);
  const kind = t(`console.jobs.kind.${job.kind}`);
  const when =
    job.status === "running"
      ? t("console.jobs.startedAt", { when: labels.relative(job.startedAt) })
      : job.finishedAt
        ? t("console.jobs.finishedAt", { when: labels.relative(job.finishedAt) })
        : null;
  return (
    <div
      ref={ref}
      aria-current={focused ? "true" : undefined}
      className={clsx(
        "group space-y-2 px-4 py-3 outline-none focus-visible:ring-2 focus-visible:ring-focus",
        focused && "bg-surface-selected",
      )}
      data-testid="job-row"
      tabIndex={focused ? -1 : undefined}
    >
      {job.status === "running" ? (
        <JobProgress job={job} />
      ) : (
        <div className="flex items-start justify-between gap-3">
          <p className="type-small min-w-0 font-medium! [overflow-wrap:anywhere] group-aria-[current=true]:font-semibold!">
            {job.label}
          </p>
          <LifecycleChip
            label={
              job.status === "done"
                ? t("console.jobs.status.done")
                : t("console.jobs.status.failed")
            }
            status={job.status === "done" ? "active" : "failed"}
          />
        </div>
      )}
      <p className="type-caption text-muted group-aria-[current=true]:font-semibold">
        {kind}
        {when ? ` · ${when}` : ""}
      </p>
      {isResumed(job) ? (
        <p className="type-caption text-muted">{t("console.jobs.resumed")}</p>
      ) : null}
      {job.status === "failed" && job.error ? (
        <p className="type-small text-danger [overflow-wrap:anywhere]" role="note">
          {job.error}
        </p>
      ) : null}
      {actions.length ? (
        <div className="flex flex-wrap items-center gap-2">
          {actions.includes("download") ? <JobFileButton job={job} /> : null}
          {actions.includes("open") && link ? (
            <Button
              aria-label={t("console.jobs.openLabel", { label: job.label })}
              size="sm"
              variant="secondary"
              onPress={() => {
                onClose();
                void navigate(link);
              }}
            >
              <ArrowUpRightFromSquare aria-hidden className="size-4 rtl:-scale-x-100" />
              {job.kind === "import" ? t("console.jobs.openImported") : t("console.jobs.open")}
            </Button>
          ) : null}
          {actions.includes("retry") ? (
            <Button
              aria-label={t("console.jobs.retryLabel", { label: job.label })}
              isPending={retry.isPending}
              size="sm"
              variant="primary"
              onPress={() =>
                retry.mutate(
                  { id: job.id },
                  {
                    onSuccess: () => notify.info(t("console.jobs.retried", { label: job.label })),
                    onError: (e) => notify.apiError(e),
                  },
                )
              }
            >
              <ArrowRotateRight aria-hidden className="size-4 rtl:-scale-x-100" />
              {t("console.jobs.retry")}
            </Button>
          ) : null}
          {actions.includes("discard") ? (
            <Button
              aria-label={t("console.jobs.discardLabel", { label: job.label })}
              className="ms-auto"
              size="sm"
              variant="danger-soft"
              onPress={() => setConfirmDiscard(true)}
            >
              <TrashBin aria-hidden className="size-4" />
              {t("console.jobs.discard")}
            </Button>
          ) : null}
        </div>
      ) : null}
      <ConfirmDialog
        isOpen={confirmDiscard}
        spec={{
          title: t("console.jobs.discardTitle", { label: job.label }),
          body: t("console.jobs.discardBody"),
          confirmLabel: t("console.jobs.discardConfirm"),
          tone: "danger",
        }}
        onConfirm={() =>
          discard.mutateAsync({ id: job.id }).then(
            () => notify.info(t("console.jobs.discarded", { label: job.label })),
            (e: unknown) => notify.apiError(e),
          )
        }
        onOpenChange={setConfirmDiscard}
      />
    </div>
  );
}
