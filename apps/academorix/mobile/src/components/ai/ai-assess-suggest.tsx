import type { AttributeSuggestion } from "@academorix/api";
import * as Haptics from "@/src/functions/haptics.function";
import { Button } from "heroui-native";
import { Check } from "lucide-react-native";
import { useCallback, useState } from "react";
import { Text, View } from "react-native";

import { AiAction } from "@/src/components/ui/ai-action";
import { AiMark } from "@/src/components/ui/ai-mark";
import { Icon } from "@/src/components/ui/icon";
import { useI18n, useTn } from "@/src/components/i18n/i18n";
import { FormField } from "@/src/components/ui/form-field";

import { AiResult } from "./ai-result";
import { useAssistant } from "./assistant";
import { useAiRun } from "./use-ai-run";

/**
 * Academorix AI inside the assessment sheet (a native modal, so it runs in place): the coach
 * types what they saw, the engine suggests attribute values (validated against the sport's
 * attribute set on the server), and each suggestion is applied to the editor only when the
 * coach taps it. Nothing is saved until the coach saves the assessment.
 */
export function AiAssessSuggest({
  athleteId,
  enrollmentId,
  onApply,
}: {
  athleteId: string;
  enrollmentId: string;
  onApply: (s: AttributeSuggestion) => void;
}) {
  const { t } = useI18n();
  const tn = useTn();
  const { available } = useAssistant();
  const [note, setNote] = useState("");
  const [suggestions, setSuggestions] = useState<readonly AttributeSuggestion[]>([]);
  const [applied, setApplied] = useState<ReadonlySet<string>>(new Set());
  const ai = useAiRun(
    useCallback((r: { suggestions: readonly AttributeSuggestion[] }) => {
      setSuggestions(r.suggestions);
      setApplied(new Set());
    }, []),
  );
  if (!available) return null;
  return (
    <View className="gap-3 rounded-md border border-border bg-surface px-4 py-3">
      <View className="flex-row items-center gap-2">
        <AiMark size={16} />
        <Text className="flex-1 font-body-semibold text-base text-foreground">
          {t("mobile.coach.assess.suggestTitle")}
        </Text>
      </View>
      <Text className="font-body text-sm text-muted">{t("mobile.coach.assess.suggestBody")}</Text>
      <FormField
        label={t("mobile.coach.assess.suggestNoteLabel")}
        hideLabel
        multiline
        rows={3}
        value={note}
        onChangeText={setNote}
        placeholder={t("mobile.coach.assess.suggestPlaceholder")}
        inputClassName="font-body"
      />
      {/* The note goes to the model as typed: say what must stay out (DPIA). */}
      <Text className="font-body text-xs text-muted">{tn("mobile.ai.freeTextGuard")}</Text>
      {/* An AiAction (the AI edge, never a filled button): the sheet's Save stays the one Volt action. */}
      <AiAction
        action={t("mobile.coach.assess.suggestRun")}
        isDisabled={ai.state.status === "running"}
        working={ai.state.status === "running"}
        used={ai.state.status === "done"}
        testID="ai-assess-suggest-run"
        onPress={() =>
          ai.start({
            capability: "coach.assessment-wording",
            subjectId: athleteId,
            enrollmentId,
            text: note.trim() || null,
          })
        }
      />
      <AiResult state={ai.state} onRetry={ai.retry} />
      {ai.state.status === "done" && suggestions.length ? (
        <View className="gap-2">
          {suggestions.map((s) => {
            const done = applied.has(s.key);
            return (
              <Button
                key={s.key}
                size="sm"
                variant="secondary"
                className="min-h-11 self-start"
                accessibilityLabel={t("mobile.coach.assess.applyLabel", {
                  attribute: s.label,
                  value: String(s.value),
                })}
                accessibilityState={{ selected: done }}
                onPress={() => {
                  void Haptics.selectionAsync();
                  onApply(s);
                  setApplied((prev) => new Set(prev).add(s.key));
                }}
              >
                {done ? <Icon as={Check} size={14} /> : null}
                <Button.Label className="font-body-semibold">
                  {t("mobile.coach.assess.apply", { attribute: s.label, value: String(s.value) })}
                </Button.Label>
              </Button>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}
