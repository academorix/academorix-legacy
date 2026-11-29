import { useTrack } from "@academorix/analytics/react";
import type { Answers } from "@academorix/api";
import {
  useJourney,
  useMySecurity,
  useSaveJourneyPosition,
  type UseJourney,
} from "@academorix/api/react";
import {
  resumeStep,
  stepState,
  stepWriteKey,
  type JourneyId,
  type StepId,
} from "@academorix/domain";
import { Spinner } from "@heroui/react";
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router";

import { useConsoleSession } from "@/components/console-session/console-session";
import { useI18n } from "@/components/i18n/i18n";

import { markJourneyOpened } from "./journey-gate";
import { browserJourneyCache, journeyScope } from "./local-cache";
import { WizardFrame, WizardNavProvider, type WizardNav } from "./wizard-frame";

/*
 * Runs one journey on the console: resumes on the step the person last had on screen (else the
 * run's current step; the celebration when complete), records each step shown (`lastStep`, map
 * R10 / S16), marks the run as opened for the auto-open gate, moves Back / forward with direction-aware transitions, records Skip and Finish later,
 * shows the celebration when the run completes, and emits the onboarding analytics (catalogued
 * enums and labels only).
 */

/** The step last on screen, as the run carries it (null until one is recorded). */
const lastStepOf = (run: { lastStep: StepId | null } | null): StepId | null =>
  run?.lastStep ?? null;

export interface StepContext {
  stepId: StepId;
  runId: string | null;
  /** The step's draft or saved answers. */
  answers: Answers | null;
  /** Save the draft (device at once, server debounced). */
  setAnswers: (a: Answers) => void;
  /** Record the step done and move on. Owner writes happen before this. */
  complete: (a: Answers) => Promise<void>;
  /**
   * Record the step as skipped and move on: "Skip for now", and a step's own "I'll do it later"
   * (nothing that was not done is recorded as completed).
   */
  skip: () => Promise<void>;
  /** Idempotency key for one owner write of this step (retries replay, never duplicate). */
  writeKey: (record: string) => string;
  journey: UseJourney;
}

/** What the finish page needs from the runner. */
export interface FinishContext {
  /** The run completed in this session (the last Continue or Skip was pressed here). */
  fresh: boolean;
  /** Reopen a step inside the journey (the finish page's "Finish now"). */
  openStep: (id: StepId) => void;
}

export interface StepDefinition {
  id: StepId;
  name: string;
  render: (ctx: StepContext) => ReactNode;
}

const bucket = (ms: number | null) =>
  ms === null
    ? "unknown"
    : ms < 120_000
      ? "under_2m"
      : ms < 300_000
        ? "2_5m"
        : ms < 900_000
          ? "5_15m"
          : "over_15m";

export function JourneyRunner({
  journey,
  docTitle,
  steps,
  celebrate,
  headerChip,
  assist,
}: {
  journey: JourneyId;
  docTitle: string;
  steps: readonly StepDefinition[];
  celebrate: (j: UseJourney, finish: FinishContext) => ReactNode;
  /** A small chip beside the Academorix wordmark (the academy being set up). */
  headerChip?: ReactNode;
  /**
   * Optional helper beside the step (the AI guide, row 20.20). `apply` merges accepted answers
   * into the draft and remounts the step so its form shows them.
   */
  assist?: (stepId: StepId, apply: (patch: Answers) => void) => ReactNode;
}) {
  const { t } = useI18n();
  const { me } = useConsoleSession();
  const navigate = useNavigate();
  const track = useTrack();
  const scope = journeyScope(me?.activeTenantId, me?.user.id);
  const j = useJourney(journey, { surface: "console", cache: browserJourneyCache, scope });
  const ids = useMemo(() => steps.map((s) => s.id), [steps]);
  const [view, setView] = useState<{ step: StepId | "celebrate"; dir: 1 | -1 } | null>(null);
  // When the journey opened, read once in the state initialiser (never while rendering).
  const [started] = useState(() => Date.now());
  /** Bumped when the guide applies answers: steps read their draft once, on mount. */
  const [revision, setRevision] = useState(0);
  /** True only when the run completed in this session, so the finish page celebrates once. */
  const [fresh, setFresh] = useState(false);
  const persona = me?.personas[0] ?? "staff";
  // Live truths for the step states: security counts once a passkey or two-step exists now.
  const security = useMySecurity().data;
  const securityEnrolled = (security?.passkeys ?? 0) > 0 || security?.totp === true;

  // Resume once the run is known: the step last on screen, else the run's current step; the
  // celebration when the run is complete. A guarded set while rendering (no step on screen yet
  // and the run known), so it runs once, and on the first render when the run is cached.
  if (!view && j.run) {
    const at = resumeStep(j.run, lastStepOf(j.run));
    const target = at === "finish" ? "celebrate" : at;
    setView({
      step: target === "celebrate" || (target && ids.includes(target)) ? target! : ids[0]!,
      dir: 1,
    });
  }

  // The journey route is the gate's "opened": nothing bounces a person who leaves on purpose.
  const runId = j.run?.runId ?? null;
  useEffect(() => {
    if (runId) markJourneyOpened(runId);
  }, [runId]);

  // Record the step on screen (cache at once, server debounced by the hook's own write).
  const { mutate: savePosition } = useSaveJourneyPosition();
  const recorded = useRef<StepId | null>(null);
  const known = lastStepOf(j.run);
  useEffect(() => {
    if (!runId || !view || view.step === "celebrate" || j.run?.status === "complete") return;
    if (recorded.current === view.step || (recorded.current === null && known === view.step)) {
      recorded.current = view.step;
      return;
    }
    recorded.current = view.step;
    savePosition({ journey, runId, step: view.step });
  }, [runId, view, known, journey, savePosition, j.run?.status]);

  const step = view?.step ?? null;
  useEffect(() => {
    if (!step || step === "celebrate") return;
    track("onboarding_step", {
      journey,
      step_id: step,
      outcome: "shown",
      surface: "console",
      persona: persona as "coach" | "family" | "athlete" | "staff",
    });
  }, [step, journey, persona, track]);

  if (!view || !j.run) {
    return (
      <div
        aria-busy="true"
        className="grid min-h-dvh place-items-center bg-background"
        role="status"
      >
        <Spinner aria-label={t("console.onb.loading")} />
      </div>
    );
  }

  const index = view.step === "celebrate" ? ids.length : ids.indexOf(view.step);
  const run = j.run;

  function advance(from: StepId) {
    const done = new Set<StepId>([...run.completed, ...run.skipped, from]);
    const i = ids.indexOf(from);
    const next = ids.slice(i + 1).find((s) => !done.has(s)) ?? ids.find((s) => !done.has(s));
    if (next) {
      setView({ step: next, dir: 1 });
      return;
    }
    // A finish page reopened for a step ("Finish now") on an already complete run does not count
    // again and does not celebrate again.
    if (run.status === "complete") {
      setView({ step: "celebrate", dir: 1 });
      return;
    }
    setFresh(true);
    const startedAt = run.status !== "not_started" ? started : null;
    track("onboarding_completed", {
      journey,
      steps_skipped: run.skipped.filter((s) => s !== from).length,
      // oxlint-disable-next-line react/purity -- advance() runs from a step's completion handler, never while rendering
      duration_bucket: bucket(startedAt === null ? null : Date.now() - startedAt),
    });
    setView({ step: "celebrate", dir: 1 });
  }

  const outcome = (s: StepId, o: "completed" | "skipped") =>
    track("onboarding_step", {
      journey,
      step_id: s,
      outcome: o,
      surface: "console",
      persona: persona as "coach" | "family" | "athlete" | "staff",
    });

  async function skipStep(s: StepId) {
    await j.skip(s);
    outcome(s, "skipped");
    advance(s);
  }

  const nav: WizardNav | null =
    view.step === "celebrate"
      ? null
      : {
          index,
          total: ids.length,
          names: steps.map((s) => s.name),
          states: ids.map((id) =>
            stepState(run, id, { securityEnrolled }, id === view.step ? id : null),
          ),
          direction: view.dir,
          offline: j.offline,
          back: index > 0 ? () => setView({ step: ids[index - 1]!, dir: -1 }) : null,
          skip: () => skipStep(view.step as StepId),
          finishLater: async () => {
            await j.finishLater();
            void navigate("/", { replace: true });
          },
        };

  const def = steps.find((s) => s.id === view.step);
  const ctx: StepContext | null = def
    ? {
        stepId: def.id,
        runId: run.runId,
        answers: j.answersFor(def.id),
        setAnswers: (a) => j.setAnswer(def.id, a),
        complete: async (a) => {
          await j.complete(def.id, a);
          outcome(def.id, "completed");
          advance(def.id);
        },
        skip: () => skipStep(def.id),
        writeKey: (record) => stepWriteKey(run.runId ?? `local-${journey}`, def.id, record),
        journey: j,
      }
    : null;

  return (
    <WizardNavProvider value={nav}>
      <WizardFrame docTitle={docTitle} nav={nav} stepKey={String(view.step)} chip={headerChip}>
        {ctx && def ? (
          <>
            {assist?.(def.id, (patch) => {
              ctx.setAnswers({ ...ctx.answers, ...patch });
              setRevision((r) => r + 1);
            })}
            <Fragment key={revision}>{def.render(ctx)}</Fragment>
          </>
        ) : (
          celebrate(j, {
            fresh,
            openStep: (id) => {
              setFresh(false);
              setView({ step: id, dir: -1 });
            },
          })
        )}
      </WizardFrame>
    </WizardNavProvider>
  );
}
