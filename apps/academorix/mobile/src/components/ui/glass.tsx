import { GlassView, isGlassEffectAPIAvailable } from "expo-glass-effect";
import type { ReactNode } from "react";
import { Platform, View, type StyleProp, type ViewStyle } from "react-native";

/*
 * Glass for floating chrome (row 4.23): the bars that sit over content (the keyboard formatting
 * bar, sheet headers). iOS 26+ draws the real liquid-glass `GlassView`; Android and older iOS get
 * the same shape as a plain `bg-surface` card with a hairline, so nothing depends on the effect
 * being there. Content is the same on both.
 */

/** True where the real liquid-glass effect draws (iOS 26+). */
export const glassAvailable = () => {
  if (Platform.OS !== "ios") return false;
  try {
    return isGlassEffectAPIAvailable();
  } catch {
    return false;
  }
};

export function GlassSurface({
  children,
  className = "",
  style,
  interactive = false,
}: {
  children: ReactNode;
  className?: string;
  style?: StyleProp<ViewStyle>;
  /** Touch-reactive glass, for a surface that is itself a control. */
  interactive?: boolean;
}) {
  if (glassAvailable())
    return (
      <GlassView glassEffectStyle="regular" isInteractive={interactive} style={style}>
        <View className={className}>{children}</View>
      </GlassView>
    );
  return (
    <View style={style} className={`border border-border bg-surface ${className}`}>
      {children}
    </View>
  );
}
