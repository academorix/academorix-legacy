import { Pause, Play, Xmark } from "@gravity-ui/icons";
import { Button, FieldError, Input, TextField } from "@heroui/react";
import { useEffect, useRef, useState } from "react";

import { useChecklistWords } from "@/components/checklist/use-words";
import type { AnswerControlProps } from "@/components/checklist/types";
import { FieldLabel } from "@/components/field-label/field-label";
import { stopwatchText } from "@/functions/checklist-draft.function";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";

/** What the pack expects of a reading, in words: "Expected: from 1 to 4 coaches". */
function useRangeHint() {
  const { t } = useI18n();
  const { n } = useFmt();
  return (range: { min?: number; max?: number; unit: string } | undefined): string | undefined => {
    if (!range) return undefined;
    const measure = range.unit;
    if (range.min !== undefined && range.max !== undefined)
      return t("oversight.checklist.range.both", {
        min: n(range.min),
        max: n(range.max),
        measure,
      });
    if (range.min !== undefined)
      return t("oversight.checklist.range.min", { min: n(range.min), measure });
    if (range.max !== undefined)
      return t("oversight.checklist.range.max", { max: n(range.max), measure });
    return undefined;
  };
}

/** A running clock: elapsed milliseconds while it runs, kept by the browser's own monotonic clock. */
function useClock(initial: number) {
  const [elapsed, setElapsed] = useState(initial);
  const [running, setRunning] = useState(false);
  const since = useRef(0);
  const base = useRef(initial);
  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(
      () => setElapsed(base.current + (performance.now() - since.current)),
      100,
    );
    return () => window.clearInterval(id);
  }, [running]);
  return {
    elapsed,
    running,
    start() {
      since.current = performance.now();
      base.current = elapsed;
      setRunning(true);
    },
    stop(): number {
      const total = running ? base.current + (performance.now() - since.current) : elapsed;
      setRunning(false);
      setElapsed(total);
      return total;
    },
    reset() {
      setRunning(false);
      setElapsed(0);
      base.current = 0;
    },
    now: () => (running ? base.current + (performance.now() - since.current) : elapsed),
  };
}

function Stopwatch({ item, draft, onChange, problem, disabled }: AnswerControlProps) {
  const { t } = useI18n();
  const { n } = useFmt();
  const words = useChecklistWords();
  const clock = useClock(draft.ms);
  const limit = item.maxMs;
  return (
    <div className="space-y-2.5">
      <p className="text-sm font-medium">
        {t("oversight.field.answer.label", { item: words.itemName(item) })}
      </p>
      <p aria-live="off" className="type-figure text-3xl tabular-nums" dir="ltr">
        {stopwatchText(clock.elapsed)}
      </p>
      <div className="flex flex-wrap gap-2">
        {clock.running ? (
          <Button
            isDisabled={disabled}
            size="sm"
            variant="secondary"
            onPress={() => onChange({ ms: Math.round(clock.stop()) })}
          >
            <Pause aria-hidden className="size-4" />
            {t("oversight.checklist.stopwatch.stop")}
          </Button>
        ) : (
          <Button isDisabled={disabled} size="sm" variant="secondary" onPress={clock.start}>
            <Play aria-hidden className="size-4" />
            {t("oversight.checklist.stopwatch.start")}
          </Button>
        )}
        <Button
          isDisabled={disabled || !clock.running}
          size="sm"
          variant="ghost"
          onPress={() => onChange({ laps: [...draft.laps, Math.round(clock.now())] })}
        >
          {t("oversight.checklist.stopwatch.lap")}
        </Button>
        <Button
          isDisabled={disabled || (clock.elapsed === 0 && !clock.running)}
          size="sm"
          variant="ghost"
          onPress={() => {
            clock.reset();
            onChange({ ms: 0, laps: [] });
          }}
        >
          <Xmark aria-hidden className="size-4" />
          {t("oversight.checklist.stopwatch.reset")}
        </Button>
      </div>
      {draft.laps.length ? (
        <ol
          aria-label={t("oversight.checklist.stopwatch.laps")}
          className="space-y-0.5 text-sm text-muted"
        >
          {draft.laps.map((lap, i) => (
            <li key={`${i}-${lap}`} dir="ltr">
              {t("oversight.checklist.stopwatch.lapLine", {
                lap: n(i + 1),
                time: stopwatchText(lap),
              })}
            </li>
          ))}
        </ol>
      ) : null}
      {limit !== undefined ? (
        <p className="text-xs text-muted">
          {t("oversight.checklist.stopwatch.limit", { time: stopwatchText(limit) })}
        </p>
      ) : null}
      {problem?.field === "main" ? (
        <p className="text-sm text-danger" role="alert">
          {words.problem(problem)}
        </p>
      ) : null}
    </div>
  );
}

/** A number or a count, typed: a reading with its unit, or a whole number of adults or equipment. */
function Typed({ item, draft, onChange, problem, disabled }: AnswerControlProps) {
  const { t } = useI18n();
  const words = useChecklistWords();
  const hint = useRangeHint();
  const isCount = item.type === "count";
  const unit = item.range?.unit;
  const describe = [
    isCount && item.countOf ? t(`oversight.checklist.countOf.${item.countOf}`) : null,
    hint(item.range),
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <TextField
      fullWidth
      isRequired
      className="max-w-xs"
      isDisabled={disabled}
      isInvalid={problem?.field === "main"}
      value={draft.text}
      onChange={(text) => onChange({ text })}
    >
      <FieldLabel>{t("oversight.field.answer.label", { item: words.itemName(item) })}</FieldLabel>
      <div className="flex items-center gap-2">
        <Input
          className="w-full text-base sm:text-sm"
          dir="ltr"
          inputMode={isCount ? "numeric" : "decimal"}
        />
        {unit ? <span className="shrink-0 text-sm text-muted">{unit}</span> : null}
      </div>
      {describe ? <p className="text-xs text-muted">{describe}</p> : null}
      {problem?.field === "main" ? <FieldError>{words.problem(problem)}</FieldError> : null}
    </TextField>
  );
}

/** Numbers, counts and the stopwatch (family `measure`). A count is of adults or equipment, never of children. */
export function MeasureAnswer(props: AnswerControlProps) {
  return props.item.type === "stopwatch" ? <Stopwatch {...props} /> : <Typed {...props} />;
}
