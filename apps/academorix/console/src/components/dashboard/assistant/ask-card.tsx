import type { AskView } from "@academorix/api";
import { CircleQuestion } from "@gravity-ui/icons";
import {
  Button,
  Checkbox,
  CheckboxGroup,
  Description,
  FieldError,
  Label,
  Radio,
  RadioGroup,
  TextArea,
  TextField,
} from "@heroui/react";
import { useId, useState } from "react";

import { useT, useTn } from "@/components/i18n/i18n";

/*
 * The question picker (apps/academorix/docs/src/internal/standards/ui.md "Assistant answers"): the agent asks one question and
 * waits. Single → RadioGroup, multiple → CheckboxGroup, yes / no → two labelled buttons, text →
 * TextField with the free-text guard line (the server checks it too and refuses health or
 * safeguarding details — the refusal shows under the field and the question stays open). Options
 * that are records were built by the server from what the person can see; it re-checks the pick.
 * Answering is never an approval: writes have their own card.
 */

export interface AskAnswer {
  values?: readonly string[];
  text?: string;
  skip?: boolean;
}

export function AskCard({
  ask,
  onAnswer,
}: {
  ask: AskView;
  /** `label` is what the person sees in the trail once the answer is taken ("" = skipped). */
  onAnswer: (answer: AskAnswer, label: string) => void;
}) {
  const t = useT();
  const tn = useTn();
  const id = useId();
  const sending = ask.pending !== null;
  const [values, setValues] = useState<string[]>(() => [...ask.defaultValues]);
  const [text, setText] = useState("");
  const labelOf = (vs: readonly string[]) =>
    vs.map((v) => ask.options.find((o) => o.id === v)?.label ?? v).join(", ");
  const skip = () => onAnswer({ skip: true }, "");
  const send = () => {
    if (ask.mode === "text") {
      const v = text.trim();
      if (v) onAnswer({ text: v }, v);
    } else if (values.length) onAnswer({ values: [...values] }, labelOf(values));
  };
  const canSend = !sending && (ask.mode === "text" ? text.trim().length > 0 : values.length > 0);

  return (
    <section
      aria-busy={sending || undefined}
      aria-labelledby={`${id}-q`}
      className="flex flex-col gap-3 rounded-surface border border-separator bg-surface p-3"
      data-testid="assistant-ask"
    >
      <div className="flex items-start gap-2">
        <CircleQuestion aria-hidden className="mt-0.5 size-4 shrink-0 text-mark" />
        <div className="min-w-0">
          <p className="type-label m-0 text-muted">{t("console.assistant.ask.label")}</p>
          <h4 className="type-body m-0 font-semibold" id={`${id}-q`}>
            {ask.question}
          </h4>
        </div>
      </div>

      {ask.mode === "yes_no" ? (
        <div className="flex flex-wrap gap-2">
          {(["yes", "no"] as const).map((v) => {
            const label = t(v === "yes" ? "console.assistant.ask.yes" : "console.assistant.ask.no");
            return (
              <Button
                key={v}
                className="min-h-11 min-w-20 sm:min-h-9"
                isDisabled={sending}
                size="sm"
                variant={v === "yes" ? "primary" : "secondary"}
                onPress={() => onAnswer({ values: [v] }, label)}
              >
                {label}
              </Button>
            );
          })}
        </div>
      ) : ask.mode === "single" ? (
        <RadioGroup
          aria-labelledby={`${id}-q`}
          isDisabled={sending}
          isInvalid={!!ask.error}
          value={values[0] ?? null}
          onChange={(v) => setValues(v ? [v] : [])}
        >
          <Label className="type-small text-muted">{t("console.assistant.ask.chooseOne")}</Label>
          {ask.options.map((o) => (
            <Radio key={o.id} value={o.id}>
              <Radio.Content className="min-h-11 sm:min-h-8">
                <Radio.Control>
                  <Radio.Indicator />
                </Radio.Control>
                <Label>{o.label}</Label>
              </Radio.Content>
            </Radio>
          ))}
          {ask.error ? <FieldError>{ask.error}</FieldError> : null}
        </RadioGroup>
      ) : ask.mode === "multiple" ? (
        <CheckboxGroup
          aria-labelledby={`${id}-q`}
          isDisabled={sending}
          isInvalid={!!ask.error}
          value={values}
          onChange={setValues}
        >
          <Label className="type-small text-muted">{t("console.assistant.ask.chooseAny")}</Label>
          {ask.options.map((o) => (
            <Checkbox key={o.id} value={o.id}>
              <Checkbox.Content className="min-h-11 sm:min-h-8">
                <Checkbox.Control>
                  <Checkbox.Indicator />
                </Checkbox.Control>
                <Label>{o.label}</Label>
              </Checkbox.Content>
            </Checkbox>
          ))}
          {ask.error ? <FieldError>{ask.error}</FieldError> : null}
        </CheckboxGroup>
      ) : (
        <TextField
          className="w-full"
          isDisabled={sending}
          isInvalid={!!ask.error}
          maxLength={ask.maxLength ?? undefined}
          value={text}
          onChange={setText}
        >
          <Label>{t("console.assistant.ask.textLabel")}</Label>
          <TextArea
            rows={2}
            onKeyDown={(e) => {
              // ⌘↵ / Ctrl+↵ sends, as in the composer.
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                send();
              }
            }}
          />
          {/* Free text goes to the model: say what must stay out (the server refuses it too). */}
          <Description className="font-medium text-foreground">
            {tn("console.assistant.freeTextGuard")}
          </Description>
          {ask.error ? <FieldError>{ask.error}</FieldError> : null}
        </TextField>
      )}

      {ask.error && ask.mode === "yes_no" ? (
        <p className="type-small m-0 text-danger" role="alert">
          {ask.error}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        {ask.mode === "yes_no" ? null : (
          <Button
            className="min-h-11 sm:min-h-8"
            isDisabled={!canSend}
            isPending={sending}
            size="sm"
            onPress={send}
          >
            {t("console.assistant.ask.send")}
          </Button>
        )}
        <Button
          className="min-h-11 sm:min-h-8"
          isDisabled={sending}
          size="sm"
          variant="ghost"
          onPress={skip}
        >
          {t("console.assistant.ask.skip")}
        </Button>
      </div>
    </section>
  );
}
