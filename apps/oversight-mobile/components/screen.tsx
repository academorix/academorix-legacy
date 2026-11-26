import { Spinner } from "heroui-native";
import type { ReactNode } from "react";
import { RefreshControl, ScrollView, Text, View } from "react-native";

/*
 * The frame of a screen: a scroll view under the native large title (`contentInsetAdjustmentBehavior`
 * lets the title collapse as the list scrolls), pull to refresh when the screen can be asked again
 * (AGENTS.md rule 7), and the padding of the phone app.
 */
export function Screen({
  children,
  onRefresh,
  refreshing = false,
  padded = true,
}: {
  children: ReactNode;
  onRefresh?: () => void;
  refreshing?: boolean;
  padded?: boolean;
}) {
  return (
    <ScrollView
      className="flex-1 bg-background"
      contentContainerClassName={padded ? "gap-4 px-4 pb-10 pt-2" : "pb-10"}
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      refreshControl={
        onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} /> : undefined
      }
    >
      {children}
    </ScrollView>
  );
}

/** A section's label: a lime slash, then small upper-case words (the brand's section label). */
export function SectionLabel({ children }: { children: string }) {
  return (
    <View accessibilityRole="header" className="flex-row items-center gap-1.5 pt-2">
      <Text className="font-body-bold text-xs text-accent-soft-foreground">/</Text>
      <Text className="font-body-semibold text-xs uppercase text-muted">{children}</Text>
    </View>
  );
}

/** Waiting for the first answer: a spinner with its words for a screen reader. */
export function Loading({ label }: { label: string }) {
  return (
    <View
      accessibilityLabel={label}
      accessible
      className="flex-1 items-center justify-center py-16"
    >
      <Spinner />
    </View>
  );
}
