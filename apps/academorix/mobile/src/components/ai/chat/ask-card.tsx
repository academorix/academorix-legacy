import type { AskView } from "@academorix/api";
import { Button, Checkbox, ControlField, Label, RadioGroup } from "heroui-native";
import { useState } from "react";
import { Text, View } from "react-native";

import { AiPanel } from "@/src/components/ai/ai-panel";
import { AiMark } from "@/src/components/ui/ai-mark";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { FormField } from "@/src/components/ui/form-field";

/*
 * The question picker on mobile (apps/academorix/docs/src/internal/standards/ui.md "Assistant answers"): the agent asks one
 * question and waits. Single → RadioGroup, multiple → Checkbox rows, yes / no → two labelled
 * buttons, text → TextField with the free-text guard line (the server checks it too and refuses
 * health or safeguarding details — the refusal shows under the field and the question stays
 * open). Options that are records were built by the server from what the person can see; it
 * re-checks the pick. Answering is never an approval: writes have their own card.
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
  const { t } = useI18n();
  const sending = ask.pending !== null;
  const [values, setValues] = useState<string[]>(() => [...ask.defaultValues]);
  const [text, setText] = useState("");
  const labelOf = (vs: readonly string[]) =>
    vs.map((v) => ask.options.find((o) => o.id === v)?.label ?? v).join(", ");
  const answer = (a: AskAnswer, label: string) => {
    void Haptics.selectionAsync();
    onAnswer(a, label);
  };
  const send = () => {
    if (ask.mode === "text") {
      const v = text.trim();
      if (v) answer({ text: v }, v);
    } else if (values.length) answer({ values: [...values] }, labelOf(values));
  };
  const canSend = !sending && (ask.mode === "text" ? text.trim().length > 0 : values.length > 0);
  const toggle = (id: string, on: boolean) =>
    setValues((vs) => (on ? [...vs.filter((v) => v !== id), id] : vs.filter((v) => v !== id)));

  return (
    <AiPanel testID="ai-ask" accessibilityState={{ busy: sending }}>
      <View className="flex-row items-start gap-2">
        <View className="pt-0.5">
          <AiMark size={16} />
        </View>
        <View className="flex-1 gap-0.5">
          <Text className="font-body-semibold text-xs text-muted">{t("mobile.ai.ask.label")}</Text>
          <Text accessibilityRole="header" className="font-body-semibold text-base text-foreground">
            {ask.question}
          </Text>
        </View>
      </View>

      {ask.mode === "yes_no" ? (
        <View className="flex-row flex-wrap gap-2">
          {(["yes", "no"] as const).map((v) => {
            const label = t(v === "yes" ? "mobile.ai.ask.yes" : "mobile.ai.ask.no");
            return (
              <Button
                key={v}
                size="md"
                variant={v === "yes" ? "primary" : "secondary"}
                isDisabled={sending}
                accessibilityLabel={label}
                testID={`ai-ask-${v}`}
                className="min-h-11 min-w-24"
                onPress={() => answer({ values: [v] }, label)}
              >
                <Button.Label className="font-body-semibold">{label}</Button.Label>
              </Button>
            );
          })}
        </View>
      ) : ask.mode === "single" ? (
        <View className="gap-2">
          <Text className="font-body text-xs text-muted">{t("mobile.ai.ask.chooseOne")}</Text>
          <RadioGroup
            value={values[0]}
            onValueChange={(v) => setValues([v])}
            isDisabled={sending}
            isInvalid={!!ask.error}
            className="gap-1"
          >
            {ask.options.map((o) => (
              <RadioGroup.Item
                key={o.id}
                value={o.id}
                accessibilityLabel={o.label}
                className="min-h-11"
              >
                {o.label}
              </RadioGroup.Item>
            ))}
          </RadioGroup>
        </View>
      ) : ask.mode === "multiple" ? (
        <View className="gap-1">
          <Text className="font-body text-xs text-muted">{t("mobile.ai.ask.chooseAny")}</Text>
          {ask.options.map((o) => {
            const on = values.includes(o.id);
            return (
              <ControlField
                key={o.id}
                isSelected={on}
                onSelectedChange={(next) => toggle(o.id, next)}
                isDisabled={sending}
                isInvalid={!!ask.error}
                accessibilityRole="checkbox"
                accessibilityLabel={o.label}
                accessibilityState={{ checked: on, disabled: sending }}
                className="min-h-11 flex-row items-center gap-3"
              >
                <ControlField.Indicator>
                  <Checkbox />
                </ControlField.Indicator>
                <Label className="flex-1">{o.label}</Label>
              </ControlField>
            );
          })}
        </View>
      ) : (
        <FormField
          label={t("mobile.ai.ask.textLabel")}
          disabled={sending}
          multiline
          rows={3}
          error={ask.error}
          description={t("mobile.ai.freeTextGuard")}
          descriptionKey="mobile.ai.freeTextGuard"
          descriptionClassName="font-body-medium text-foreground"
          value={text}
          onChangeText={setText}
          accessibilityLabel={t("mobile.ai.ask.textLabel")}
          inputClassName="font-body"
          inputProps={{
            maxLength: ask.maxLength ?? undefined,
            accessibilityHint: t("mobile.ai.freeTextGuard"),
          }}
        />
      )}

      {ask.error && ask.mode !== "text" ? (
        <Text accessibilityLiveRegion="assertive" className="font-body text-sm text-danger">
          {ask.error}
        </Text>
      ) : null}

      <View className="flex-row flex-wrap items-center gap-2">
        {ask.mode === "yes_no" ? null : (
          <Button
            size="sm"
            className="min-h-11"
            isDisabled={!canSend}
            accessibilityLabel={t("mobile.ai.ask.send")}
            testID="ai-ask-send"
            onPress={send}
          >
            {sending ? <ButtonSpinner /> : null}
            <Button.Label className="font-body-semibold">{t("mobile.ai.ask.send")}</Button.Label>
          </Button>
        )}
        <Button
          size="sm"
          variant="ghost"
          className="min-h-11"
          isDisabled={sending}
          accessibilityLabel={t("mobile.ai.ask.skip")}
          testID="ai-ask-skip"
          onPress={() => answer({ skip: true }, "")}
        >
          <Button.Label className="font-body-semibold">{t("mobile.ai.ask.skip")}</Button.Label>
        </Button>
      </View>
    </AiPanel>
  );
}
