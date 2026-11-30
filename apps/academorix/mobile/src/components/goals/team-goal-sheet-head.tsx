import type { ReactNode } from "react";
import { Text, View } from "react-native";

import { ToneGlow } from "@/src/components/ui/tone-glow";

/**
 * The head of a goal sheet (add a goal, check in, decline, extend): a tone pool behind the top
 * (the goal's programme, or the academy's accent when the sheet does not know one), the title,
 * what it is about under it and, where the sheet has one, a trailing control (a close target).
 * The pool is decorative and plays no motion.
 */
export function TeamGoalSheetHead({
  title,
  subtitle,
  programme,
  trailing,
}: {
  title: string;
  subtitle?: string | undefined;
  programme?: string | null | undefined;
  trailing?: ReactNode;
}) {
  return (
    <View className="min-h-24 overflow-hidden">
      <ToneGlow testID="goals.sheet.glow" programme={programme} height={96} />
      <View className="flex-row items-start gap-3 pb-3">
        <View className="min-w-0 flex-1 gap-1">
          <Text
            accessibilityRole="header"
            maxFontSizeMultiplier={1.6}
            className="font-heading-semibold text-xl text-foreground"
          >
            {title}
          </Text>
          {subtitle ? (
            <Text numberOfLines={2} className="font-body text-sm text-muted">
              {subtitle}
            </Text>
          ) : null}
        </View>
        {trailing}
      </View>
    </View>
  );
}
