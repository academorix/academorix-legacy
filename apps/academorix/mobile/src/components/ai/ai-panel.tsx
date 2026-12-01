/*
 * AiPanel: the surface an Academorix AI answer, question or approval sits on in the assistant. A
 * card with the brand's slanted lime bar on the start edge (the `mark` token: grass-volt on Paper,
 * Volt on Night), the way a session row carries its programme stripe: it says "this came from
 * Academorix AI" without a sparkle, a glow or a gradient. The bar is decorative; the words and the
 * AI mark inside say it in text. Mirrors right to left (`leanSkew`).
 */
import type { ReactNode } from "react";
import { View, type ViewProps } from "react-native";

import { leanSkew } from "@/src/components/ui/lean";

export function AiPanel({
  children,
  className = "",
  testID,
  accessibilityState,
}: {
  children: ReactNode;
  className?: string;
  testID?: string;
  accessibilityState?: ViewProps["accessibilityState"];
}) {
  return (
    <View
      testID={testID}
      accessibilityState={accessibilityState}
      className={`overflow-hidden rounded-lg border border-border bg-surface ${className}`}
    >
      <View
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        className="absolute inset-y-0 start-1.5 w-1.5 bg-mark"
        style={{ transform: [{ skewX: leanSkew() }] }}
      />
      <View className="gap-3 py-3 pe-4 ps-6">{children}</View>
    </View>
  );
}
