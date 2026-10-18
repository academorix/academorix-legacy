import { useTrack } from "@academorix/analytics/react";
import type { Answers } from "@academorix/api";
import { useJourney, type UseJourney } from "@academorix/api/react";
import { stepWriteKey, type JourneyId, type StepId } from "@academorix/domain";
import { Spinner } from "@heroui/react";
import {
  Fragment,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { useNavigate } from "react-router";

import { useConsoleSession } from "@/lib/console-session";
import { useI18n } from "@/lib/i18n";

import { browserJourneyCache, journeyScope } from "./local-cache";
import { WizardFrame, WizardNavProvider, type WizardNav } from "./wizard-frame";

/*
 * Runs one journey on the console: resumes at the run's current step (or the first one not
 * done), moves Back / forward with direction-aware transitions, records Skip and Finish later,
 * shows the celebration when the run completes, and emits the onboarding analytics (catalogued
 * enums and labels only).
 */

export interface StepContext {
  stepId: StepId;
  runId: string | null;
  /** The step's draft or saved answers. */
  answers: Answers | null;
  /** Save the draft (device at once, server debounced). */
  setAnswers: (a: Answers) => void;
  /** Record the step done and move on. Owner writes happen before this. */
  complete: (a: Answers) => Promise<void>;
  /** Idempotency key for one owner write of this step (retries replay, never duplicate). */
  writeKey: (record: string) => string;
  journey: UseJourney;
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
  frameStyle,
  assist,
}: {
  journey: JourneyId;
  docTitle: string;
  steps: readonly StepDefinition[];
  celebrate: (j: UseJourney) => ReactNode;
  /** Draft theme variables for the whole frame (the branding step's live preview). */
  frameStyle?: CSSProperties;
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
  const started = useRef(Date.now());
  /** Bumped when the guide applies answers: steps read their draft once, on mount. */
  const [revision, setRevision] = useState(0);
  const persona = me?.personas[0] ?? "staff";

  // Resume once the run is known: its current step, or the celebration when complete.
  useEffect(() => {
    if (view || !j.run) return;
    const at = j.run.status === "complete" ? "celebrate" : (j.run.currentStep ?? ids[0]!);
    setView({ step: ids.includes(at as StepId) || at === "celebrate" ? at : ids[0]!, dir: 1 });
  }, [j.run, view, ids]);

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
    const startedAt = run.status !== "not_started" ? started.current : null;
    track("onboarding_completed", {
      journey,
      steps_skipped: run.skipped.filter((s) => s !== from).length,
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

  const nav: WizardNav | null =
    view.step === "celebrate"
      ? null
      : {
          index,
          total: ids.length,
          names: steps.map((s) => s.name),
          direction: view.dir,
          offline: j.offline,
          back: index > 0 ? () => setView({ step: ids[index - 1]!, dir: -1 }) : null,
          skip: async () => {
            const s = view.step as StepId;
            await j.skip(s);
            outcome(s, "skipped");
            advance(s);
          },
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
        writeKey: (record) => stepWriteKey(run.runId ?? `local-${journey}`, def.id, record),
        journey: j,
      }
    : null;

  return (
    <WizardNavProvider value={nav}>
      <WizardFrame docTitle={docTitle} nav={nav} stepKey={String(view.step)} style={frameStyle}>
        {ctx && def ? (
          <>
            {assist?.(def.id, (patch) => {
              ctx.setAnswers({ ...ctx.answers, ...patch });
              setRevision((r) => r + 1);
            })}
            <Fragment key={revision}>{def.render(ctx)}</Fragment>
          </>
        ) : (
          celebrate(j)
        )}
      </WizardFrame>
    </WizardNavProvider>
  );
}
