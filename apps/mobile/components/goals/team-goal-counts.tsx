import { Text, View } from "react-native";

import { CountUp } from "@/components/ui/count-up";
import { Card } from "@/components/ui/section";

export interface TeamGoalCount {
  key: string;
  label: string;
  value: number;
}

/**
 * The four counts on the team Goals screen (proposed, active, behind, due soon) as figures that
 * count up once. Each is one element for assistive tech, "label: value", so the figure is never
 * read as a stray number.
 */
export function TeamGoalCounts({ counts }: { counts: readonly TeamGoalCount[] }) {
  return (
    <Card className="flex-row justify-between gap-2">
      {counts.map((c) => (
        <View
          key={c.key}
          accessible
          accessibilityLabel={`${c.label}: ${c.value}`}
          className="flex-1 items-center gap-0.5"
        >
          <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <CountUp value={c.value} className="text-3xl" />
          </View>
          <Text numberOfLines={1} className="font-body text-xs text-muted">
            {c.label}
          </Text>
        </View>
      ))}
    </Card>
  );
}
