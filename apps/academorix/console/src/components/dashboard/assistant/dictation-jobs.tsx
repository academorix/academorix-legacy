import { ArrowRotateRight, Xmark } from "@gravity-ui/icons";
import { Button, Label, ProgressBar } from "@heroui/react";
import { clsx } from "clsx";
import { useEffect, useState, useSyncExternalStore } from "react";

import { notify } from "@/components/platform/notify";
import { LifecycleChip, type Lifecycle } from "@/components/platform/status";
import { useI18n, useT } from "@/components/i18n/i18n";

import {
  dictationJobsRunning,
  dictationJobVisibility,
  dictationPercent,
  nextDictationJobChange,
  speechLanguageName,
  speechPacksEnv,
  SpeechPacks,
  type DictationJob,
  type DictationJobState,
} from "./composer-model";

/*
 * The on-device speech pack download as a background job (ACA, dictation pre-download): a
 * client-only entry on the console's jobs surfaces (Activity, Jobs tab; the bell's inbox in the
 * old shell). No server job and no API call: the entry is read from the page's one
 * `SpeechPacks`, the same model the microphone's ring and label read. "Preparing dictation ·
 * Arabic" while queued or downloading (a real percentage only when the browser reports one,
 * else an indeterminate bar), "Dictation ready · Arabic" that fades after a few seconds, failed
 * (a danger toast with Retry, and Retry on the entry) or not supported. Hiding an entry leaves
 * the download running.
 */

let shared: SpeechPacks | null = null;

/** The page's one `SpeechPacks`: the assistant, its microphone and the job entry share it. */
export function sharedSpeechPacks(): SpeechPacks {
  shared ??= new SpeechPacks(
    typeof window === "undefined"
      ? { packs: null, saveData: true }
      : speechPacksEnv(window, navigator),
  );
  return shared;
}

const NONE: readonly DictationJob[] = [];

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

/** The person asked for reduced motion; false on the server. */
function useReducedMotion(): boolean {
  return useSyncExternalStore(
    (change) => {
      const query = window.matchMedia(REDUCED_MOTION);
      query.addEventListener("change", change);
      return () => query.removeEventListener("change", change);
    },
    () => window.matchMedia(REDUCED_MOTION).matches,
    () => false,
  );
}

/**
 * The entries to show now, each with whether it is fading out; re-renders when a ready entry
 * starts to fade and when it goes (under reduced motion it goes at once, with no fade).
 */
export function useDictationJobs(): { job: DictationJob; fading: boolean }[] {
  const packs = sharedSpeechPacks();
  const jobs = useSyncExternalStore(
    packs.subscribe,
    () => packs.jobs(),
    () => NONE,
  );
  const reduced = useReducedMotion();
  const [now, setNow] = useState(() => Date.now());
  // One timer at a time, armed for the next fade or removal, re-armed after each.
  useEffect(() => {
    let timer: number | undefined;
    const arm = () => {
      const wait = nextDictationJobChange(jobs, Date.now(), reduced);
      if (wait === null) return;
      timer = window.setTimeout(() => {
        setNow(Date.now());
        arm();
      }, wait);
    };
    arm();
    return () => window.clearTimeout(timer);
  }, [jobs, reduced]);
  return jobs
    .map((job) => ({ job, visibility: dictationJobVisibility(job, now, reduced) }))
    .filter((e) => e.visibility !== "hidden")
    .map((e) => ({ job: e.job, fading: e.visibility === "fading" }));
}

/**
 * How many dictation downloads are still under way (a jobs tab's running count), hidden entries
 * included: hiding one leaves its download running.
 */
export function useDictationJobsRunning(): number {
  const packs = sharedSpeechPacks();
  return useSyncExternalStore(
    packs.subscribe,
    () => dictationJobsRunning(packs.jobs()),
    () => 0,
  );
}

const CHIP: Record<Exclude<DictationJobState, "downloading">, Lifecycle> = {
  queued: "pending",
  ready: "active",
  failed: "failed",
  unsupported: "inactive",
};

/**
 * The "On this device" group on a jobs surface: one entry per language being got ready. Nothing
 * when there is none.
 */
export function DictationJobsSection({ className }: { className?: string }) {
  const t = useT();
  const entries = useDictationJobs();
  if (entries.length === 0) return null;
  const title = t("console.assistant.dictation.job.section");
  return (
    <section aria-label={title} className={className} data-testid="dictation-jobs">
      <h3 className="mb-2 type-caption font-semibold tracking-wide text-muted uppercase">
        {title}
      </h3>
      <ul className="divide-y divide-separator/60 rounded-surface border border-separator/60 bg-surface">
        {entries.map(({ job, fading }) => (
          <li key={job.tag}>
            <DictationJobRow fading={fading} job={job} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function DictationJobRow({ job, fading }: { job: DictationJob; fading: boolean }) {
  const t = useT();
  const { formatLocale } = useI18n();
  const packs = sharedSpeechPacks();
  const language = speechLanguageName(job.tag, formatLocale);
  const title =
    job.state === "ready"
      ? t("console.assistant.dictation.job.readyTitle", { language })
      : t("console.assistant.dictation.job.title", { language });
  const percent = dictationPercent(job);
  const detail: Record<DictationJobState, string> = {
    queued: t("console.assistant.dictation.job.queued"),
    downloading: t("console.assistant.dictation.job.downloading"),
    ready: t("console.assistant.dictation.ready", { language }),
    failed: t("console.assistant.dictation.job.failed"),
    unsupported: t("console.assistant.dictation.language", { language }),
  };
  const word: Record<Exclude<DictationJobState, "downloading">, string> = {
    queued: t("console.assistant.dictation.job.state.queued"),
    ready: t("console.assistant.dictation.job.state.ready"),
    failed: t("console.assistant.dictation.job.state.failed"),
    unsupported: t("console.assistant.dictation.job.state.unsupported"),
  };
  return (
    <div
      className={clsx(
        "space-y-2 px-4 py-3 transition-opacity duration-(--motion-snap) ease-burst",
        fading && "opacity-0",
      )}
      data-state={job.state}
      data-testid="dictation-job"
    >
      {job.state === "downloading" ? (
        <ProgressBar
          aria-label={title}
          isIndeterminate={percent === null}
          maxValue={100}
          minValue={0}
          size="sm"
          value={percent ?? 0}
          valueLabel={
            percent === null
              ? t("console.assistant.dictation.job.working")
              : t("console.assistant.dictation.job.percent", { percent })
          }
        >
          <div className="flex items-center justify-between gap-3 type-small">
            <Label className="min-w-0 truncate font-medium">{title}</Label>
            <ProgressBar.Output className="shrink-0 type-data text-muted tabular-nums" />
          </div>
          <ProgressBar.Track>
            <ProgressBar.Fill />
          </ProgressBar.Track>
        </ProgressBar>
      ) : (
        <div className="flex items-start justify-between gap-3">
          <p className="type-small min-w-0 font-medium [overflow-wrap:anywhere]">{title}</p>
          <LifecycleChip label={word[job.state]} status={CHIP[job.state]} />
        </div>
      )}
      <p className="type-caption text-muted" role="status">
        {detail[job.state]}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {job.state === "failed" ? (
          <Button
            aria-label={t("console.assistant.dictation.job.retryLabel", { language })}
            size="sm"
            variant="secondary"
            onPress={() => void packs.retry(job.tag)}
          >
            <ArrowRotateRight aria-hidden className="size-4 rtl:-scale-x-100" />
            {t("console.assistant.dictation.job.retry")}
          </Button>
        ) : null}
        <Button
          aria-label={t("console.assistant.dictation.job.hideLabel", { title })}
          className="ms-auto"
          size="sm"
          variant="ghost"
          onPress={() => packs.dismiss(job.tag)}
        >
          <Xmark aria-hidden className="size-4" />
          {t("console.assistant.dictation.job.hide")}
        </Button>
      </div>
    </div>
  );
}

/**
 * The failure toast, mounted once with the assistant's provider (both shells), so a download
 * that fails after the assistant closed still says so: danger (it stays), one action, Retry,
 * which runs the fetch again (the press is the gesture the browser may want).
 */
export function DictationJobToasts(): null {
  const t = useT();
  const { formatLocale } = useI18n();
  useEffect(() => {
    const packs = sharedSpeechPacks();
    return packs.onFailure((tag) => {
      const language = speechLanguageName(tag, formatLocale);
      notify.danger(t("console.assistant.dictation.job.failedToast", { language }), {
        action: {
          label: t("console.assistant.dictation.job.retry"),
          ariaLabel: t("console.assistant.dictation.job.retryLabel", { language }),
          onPress: () => void packs.retry(tag),
        },
      });
    });
  }, [t, formatLocale]);
  return null;
}
