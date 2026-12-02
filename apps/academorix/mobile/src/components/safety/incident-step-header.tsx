/*
 * The header of one step in a calm, step-by-step form (incident report, concern): a row of short
 * bars (done and current are solid, the rest hairline), "Step 2 of 4" and the step's heading. No
 * motion: the bars simply change (safeguarding and incident screens are calm). Colour is never the
 * only signal: the step number is text and the group reads as one progress value.
 */
import { Text, View } from "react-native";

import { Eyebrow, Heading } from "@/src/components/ui/typography";
import { useI18n } from "@/src/components/i18n/i18n";

export function StepHeader({
  step,
  total,
  title,
  hint,
  testID,
}: {
  /** 1-based. */
  step: number;
  total: number;
  title: string;
  hint?: string;
  testID: string;
}) {
  const { t } = useI18n();
  const label = t("mobile.safety.step.of", { step, total });
  return (
    <View testID={testID} className="gap-3">
      <View
        accessible
        accessibilityRole="progressbar"
        accessibilityLabel={label}
        accessibilityValue={{ min: 1, max: total, now: step }}
        className="flex-row gap-1.5"
      >
        {Array.from({ length: total }, (_, i) => (
          <View
            // The position is the segment's identity.
            // eslint-disable-next-line react/no-array-index-key
            key={i}
            className={`h-1 flex-1 rounded-full ${i < step ? "bg-foreground" : "bg-border"}`}
          />
        ))}
      </View>
      <View className="gap-1">
        <Eyebrow>{label}</Eyebrow>
        <Heading className="text-xl">{title}</Heading>
        {hint ? <Text className="font-body text-sm text-muted">{hint}</Text> : null}
      </View>
    </View>
  );
}
