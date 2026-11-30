import type { ChecklistAnswer } from "@academorix/oversight-api";
import { useDrawSample, useIntentKey } from "@academorix/oversight-api/react";
import { ArrowsRotateRight } from "@gravity-ui/icons";
import { Button } from "@heroui/react";

import { useChecklistWords } from "@/components/checklist/use-words";
import type { AnswerControlProps } from "@/components/checklist/types";
import { Segment } from "@/components/field-kit/field-kit";
import { Notice } from "@/components/notice/notice";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { useOutbox } from "@/components/inspector-outbox/inspector-outbox";
import { writeFailureOf } from "@/functions/write-failure.function";

const CHECKS: readonly ChecklistAnswer[] = ["met", "not_met", "not_seen", "not_applicable"];

/**
 * A sample (family `sample`): the SERVER picks which adults' files (or equipment checks) to look at, so the
 * sample cannot be chosen to look good. The inspector asks for the draw (it needs a connection: a draw is the
 * server's, never queued), then gives each file its own outcome. A file is a masked reference, never a name.
 */
export function SampleAnswer({
  item,
  draft,
  onChange,
  problem,
  disabled,
  inspectionId,
}: AnswerControlProps) {
  const { t } = useI18n();
  const { n } = useFmt();
  const words = useChecklistWords();
  const draw = useDrawSample();
  const intent = useIntentKey();
  const outbox = useOutbox();
  const offline = outbox.ready && !outbox.online;
  const refused = draw.error ? writeFailureOf(draw.error) : null;

  return (
    <div className="space-y-3">
      <p className="text-sm font-medium">
        {t("oversight.field.answer.label", { item: words.itemName(item) })}
      </p>
      {item.sample ? (
        <p className="text-xs text-muted">
          {t("oversight.checklist.sample.rule", {
            size: n(item.sample.size),
            source: t(`oversight.checklist.sampleSource.${item.sample.source}`),
          })}
        </p>
      ) : null}
      {draft.refs.length === 0 ? (
        <div className="space-y-2">
          <Button
            isDisabled={disabled || offline}
            isPending={draw.isPending}
            size="sm"
            variant="secondary"
            onPress={() =>
              draw.mutate(
                { inspectionId, itemKey: item.key },
                {
                  intentKey: intent,
                  onSuccess: (sample) => {
                    intent.renew();
                    onChange({
                      sampleId: sample.sampleId,
                      refs: [...sample.refs],
                      checks: Object.fromEntries(sample.refs.map((r) => [r, null])),
                    });
                  },
                },
              )
            }
          >
            <ArrowsRotateRight aria-hidden className="size-4" />
            {t("oversight.checklist.sample.draw")}
          </Button>
          {offline ? (
            <p className="text-xs text-muted">{t("oversight.checklist.sample.offline")}</p>
          ) : null}
          {refused && refused.kind !== "step_up" ? (
            <Notice kind="danger" role="alert" title={t("oversight.checklist.sample.failed")} />
          ) : null}
        </div>
      ) : (
        <>
          <p className="text-xs text-muted">{t("oversight.checklist.sample.picked")}</p>
          <ul className="divide-y divide-separator rounded-surface border border-separator">
            {draft.refs.map((ref, i) => (
              <li key={ref} className="flex flex-wrap items-center justify-between gap-2 p-2.5">
                <span className="text-sm font-medium">
                  {t("oversight.checklist.sample.file", { number: n(i + 1) })}{" "}
                  <span className="font-mono text-xs text-muted" dir="ltr">
                    {ref}
                  </span>
                </span>
                <Segment
                  aria-label={t("oversight.checklist.sample.outcomeOf", { number: n(i + 1) })}
                  isDisabled={disabled}
                  selectedKey={draft.checks[ref] ?? null}
                  size="sm"
                  onSelectionChange={(key: unknown) => {
                    const next = CHECKS.find((c) => c === key);
                    if (next) onChange({ checks: { ...draft.checks, [ref]: next } });
                  }}
                >
                  {CHECKS.map((c) => (
                    <Segment.Item key={c} aria-label={words.answer(c)} id={c}>
                      {c === "not_applicable"
                        ? t("oversight.field.answer.short.not_applicable")
                        : words.answer(c)}
                    </Segment.Item>
                  ))}
                </Segment>
              </li>
            ))}
          </ul>
        </>
      )}
      {problem && problem.field === "main" ? (
        <p className="text-sm text-danger" role="alert">
          {words.problem(problem)}
        </p>
      ) : null}
    </div>
  );
}
