import { Flame } from "lucide-react-native";
import { Text, View } from "react-native";

import { Icon } from "@/src/components/ui/icon";
import { useI18n } from "@/src/components/i18n/i18n";

import { streakTone, type TrainingStreakCounts } from "./training-streak-model";

/**
 * The athlete's training streak on Home (FA-12d, ACA-702): sessions attended in a row, and the
 * best run when the current one is shorter. The numbers are the server's (`myTrainingStreak`),
 * never worked out on the phone. The flame is decoration: the words carry the meaning.
 */
export function TrainingStreakCard({ streak }: { streak: TrainingStreakCounts }) {
  const { t } = useI18n();
  const tone = streakTone(streak);
  if (tone === "none") return null;
  const title =
    tone === "running"
      ? t("mobile.athlete.streak.current", { count: streak.current })
      : t("mobile.athlete.streak.reset");
  const showBest = streak.best > streak.current;
  const best = showBest ? t("mobile.athlete.streak.best", { count: streak.best }) : null;
  return (
    <View
      testID="athlete.home.streak"
      accessible
      accessibilityRole="summary"
      accessibilityLabel={best ? `${title}. ${best}` : title}
      className="flex-row items-center gap-3 rounded-md bg-surface p-4"
      style={{ borderCurve: "continuous" }}
    >
      <View
        className={`size-11 items-center justify-center rounded-full ${
          tone === "running" ? "bg-warning-soft" : "bg-surface-secondary"
        }`}
      >
        <Icon
          as={Flame}
          color={tone === "running" ? "warning-soft-foreground" : "muted"}
          size={22}
        />
      </View>
      <View className="flex-1 gap-0.5">
        <Text
          className="font-heading-semibold text-base text-foreground"
          maxFontSizeMultiplier={1.6}
        >
          {title}
        </Text>
        {best ? (
          <Text className="font-body text-sm text-muted" maxFontSizeMultiplier={1.6}>
            {best}
          </Text>
        ) : null}
      </View>
    </View>
  );
}
