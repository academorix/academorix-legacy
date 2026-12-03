// Academorix file contract:
// Purpose: the failed analysis and its retry, and the run that is going again: what happened, the steps, try again or choose another video, the reference to quote, and Cancel this run.
// Boundary: follows the VideoFailedRetry board on standard console parts; the server decides what is allowed (only a failed match with its video kept, at most three runs; cancel only while processing); a failed run says the step and never an error text; nothing was shared.
// Runtime: browser
// Governing contract: apps/academorix/docs/src/internal/adr/0041-video-analysis-pipeline.md

import { VIDEO_STAGES } from "@academorix/domain";
import { isApiError, type VideoMatchView } from "@academorix/api";
import {
  useCancelMatchAnalysis,
  useDeleteVideoMatch,
  useRetryMatchAnalysis,
} from "@academorix/api/react";
import { CircleCheck, CircleExclamation, Clock, Copy } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useState } from "react";

import { notify } from "@/components/platform/notify";
import { useT } from "@/components/i18n/i18n";

import { ConfirmDialog } from "../crud/confirm-dialog";
import { formatDate } from "../format";
import { Panel } from "../ui";
import { failedChoice, footageParts } from "./failed-retry-model";

type Stage = (typeof VIDEO_STAGES)[number];

/** The seven steps, each done, stopped or not started, from the run's last step. */
function Steps({ match: m, running }: { match: VideoMatchView; running: boolean }) {
  const t = useT();
  const job = m.job;
  const reached = job ? VIDEO_STAGES.indexOf(job.stage as Stage) : -1;
  return (
    <ol className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
      {VIDEO_STAGES.map((s, i) => {
        const stopped = !running && job?.status === "failed" && i === reached;
        const done = job?.status === "succeeded" || (job ? i < reached : false);
        const going = running && i === reached;
        const Icon = stopped ? CircleExclamation : done ? CircleCheck : Clock;
        const word = stopped
          ? t("console.video.fail.step.stopped")
          : done
            ? t("console.video.fail.step.done")
            : going
              ? t("console.video.fail.step.going")
              : i > reached
                ? t("console.video.fail.step.notStarted")
                : t("console.video.fail.step.waiting");
        return (
          <li
            className="flex items-center gap-2 rounded-surface border border-border px-3 py-1.5"
            key={s}
          >
            <Icon aria-hidden className="size-4 shrink-0" />
            <span className="font-medium">{t(`console.video.stage.${s}`)}</span>
            <span className="type-small ms-auto text-muted">{word}</span>
          </li>
        );
      })}
    </ol>
  );
}

/** The reference a coach quotes to support (the run's id), with a Copy button. */
function Reference({ id }: { id: string }) {
  const t = useT();
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(id);
      notify.success(t("console.video.fail.copied"));
    } catch {
      notify.danger(t("console.video.fail.copyFailed"));
    }
  };
  return (
    <p className="type-small flex flex-wrap items-center gap-2 text-muted">
      <span>{t("console.video.fail.reference")}</span>
      <code dir="ltr">{id}</code>
      <Button
        aria-label={t("console.video.fail.copyLabel", { id })}
        size="sm"
        variant="tertiary"
        onPress={() => void copy()}
      >
        <Copy aria-hidden className="size-4" />
        {t("console.video.fail.copy")}
      </Button>
    </p>
  );
}

/** A match whose last run failed. */
export function FailedRetryPanel({ match: m }: { match: VideoMatchView }) {
  const t = useT();
  const retry = useRetryMatchAnalysis();
  const remove = useDeleteVideoMatch();
  const [asking, setAsking] = useState(false);
  const choice = failedChoice(m.tries, m.videoState);
  const parts = footageParts(m.durationS);
  const hold = parts
    ? parts.hours && parts.minutes
      ? t("console.video.fail.footage.hoursMinutes", { h: parts.hours, m: parts.minutes })
      : parts.hours
        ? t("console.video.fail.footage.hours", { h: parts.hours })
        : t("console.video.fail.footage.minutes", { m: parts.minutes })
    : null;
  const deleteIt = async () => {
    try {
      await remove.mutateAsync({ id: m.id });
      setAsking(false);
      notify.success(t("console.video.retry.deleted"));
    } catch (e) {
      notify.danger(isApiError(e) ? e.message : t("console.video.retry.deleteFailed"));
    }
  };
  const again = async () => {
    try {
      await retry.mutateAsync({ id: m.id });
      notify.success(t("console.video.retry.started"));
    } catch (e) {
      notify.danger(isApiError(e) ? e.message : t("console.video.retry.failed"));
    }
  };
  const stage = m.job ? t(`console.video.stage.${m.job.stage as Stage}`) : "";
  const tryButton = (primary: boolean) =>
    choice.canRetry ? (
      <Button
        isPending={retry.isPending}
        variant={primary ? "primary" : "secondary"}
        onPress={() => void again()}
      >
        {t(
          choice.variant === "again" ? "console.video.fail.tryOnce" : "console.video.retry.action",
        )}
      </Button>
    ) : null;
  const another = (primary: boolean) => (
    <Button variant={primary ? "primary" : "secondary"} onPress={() => setAsking(true)}>
      {t("console.video.fail.another")}
    </Button>
  );
  return (
    <Panel
      description={t(
        choice.variant === "again"
          ? "console.video.fail.happenedAgain"
          : "console.video.fail.happened",
        { stage },
      )}
      title={t(
        choice.variant === "again" ? "console.video.fail.titleAgain" : "console.video.retry.title",
      )}
    >
      <div className="space-y-4">
        <Steps match={m} running={false} />
        {!choice.videoKept ? (
          <p className="type-small text-muted">{t("console.video.retry.gone")}</p>
        ) : choice.variant === "again" ? (
          <div className="space-y-1">
            <p className="font-medium">{t("console.video.fail.whatYouCanDo")}</p>
            <p className="type-small text-muted">{t("console.video.fail.unlikely")}</p>
          </div>
        ) : (
          <p className="type-small text-muted">
            {t("console.video.fail.newRun")}{" "}
            {hold ? t("console.video.fail.willHold", { time: hold }) : ""}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          {choice.primary === "retry" ? tryButton(true) : another(true)}
          {choice.primary === "retry" ? another(false) : tryButton(false)}
          <Button variant="tertiary" onPress={() => setAsking(true)}>
            {t("console.video.retry.delete")}
          </Button>
        </div>
        {choice.videoKept && !choice.canRetry ? (
          <p className="type-small text-muted">{t("console.video.fail.limit")}</p>
        ) : null}
        <p className="type-small text-muted">
          {t("console.video.fail.tried", { count: m.tries })}
          {m.lastTryAt
            ? ` ${t("console.video.fail.lastTry", { date: formatDate(m.lastTryAt) })}`
            : ""}
        </p>
        {m.job ? <Reference id={m.job.id} /> : null}
      </div>
      <ConfirmDialog
        isOpen={asking}
        spec={{
          title: t("console.video.retry.confirmTitle"),
          body: t("console.video.retry.confirmBody"),
          confirmLabel: t("console.video.retry.delete"),
        }}
        onConfirm={() => deleteIt()}
        onOpenChange={setAsking}
      />
    </Panel>
  );
}

/**
 * A run that is going (the first, or a try again): the steps, "you can leave this page", Cancel this run.
 * A run queued with no video worker yet (ACA-3996, the server's `waitingForCapacity`) says "Waiting for
 * processing capacity" instead: no step is going, never an error and never an ETA.
 */
export function AnalysingPanel({ match: m }: { match: VideoMatchView }) {
  const t = useT();
  const cancel = useCancelMatchAnalysis();
  const [asking, setAsking] = useState(false);
  const again = m.tries > 1;
  const waiting = m.waitingForCapacity === true;
  const stop = async () => {
    try {
      await cancel.mutateAsync({ id: m.id });
      setAsking(false);
      notify.success(t("console.video.fail.cancelled"));
    } catch (e) {
      notify.danger(isApiError(e) ? e.message : t("console.video.fail.cancelFailed"));
    }
  };
  return (
    <Panel
      description={t(waiting ? "console.video.waiting.body" : "console.video.fail.leaveNote")}
      title={t(
        waiting
          ? "console.video.waiting.title"
          : again
            ? "console.video.fail.analysingAgain"
            : "console.video.fail.analysing",
      )}
    >
      <div className="space-y-4" aria-live="polite">
        <Steps match={m} running={!waiting} />
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" onPress={() => setAsking(true)}>
            {t("console.video.fail.cancelRun")}
          </Button>
        </div>
        <p className="type-small text-muted">
          {t("console.video.fail.tried", { count: m.tries })}
          {m.lastTryAt
            ? ` ${t("console.video.fail.thisRunStarted", { date: formatDate(m.lastTryAt) })}`
            : ""}
        </p>
        {m.job ? <Reference id={m.job.id} /> : null}
      </div>
      <ConfirmDialog
        isOpen={asking}
        spec={{
          title: t("console.video.fail.cancelTitle"),
          body: t("console.video.fail.cancelBody"),
          confirmLabel: t("console.video.fail.cancelRun"),
        }}
        onConfirm={() => stop()}
        onOpenChange={setAsking}
      />
    </Panel>
  );
}
