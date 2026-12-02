import type { ReactNode } from "react";
import { Text, View } from "react-native";

import { GlassSurface } from "./glass";

/*
 * Title bar for a `formSheet` route that draws its own content (row 4.23). Glass on iOS 26+,
 * a plain surface with a hairline elsewhere.
 */
export function SheetHeader({
  title,
  subtitle,
}: {
  /** A string, or a legal title marked in the approved English (`useTn`, ACA-3020). */
  title: ReactNode;
  subtitle?: string;
}) {
  return (
    <GlassSurface className="gap-1 px-4 py-3" style={{ borderRadius: 16 }}>
      <View accessibilityRole="header">
        <Text className="font-heading-semibold text-xl text-foreground">{title}</Text>
      </View>
      {subtitle ? <Text className="font-body text-sm text-muted">{subtitle}</Text> : null}
    </GlassSurface>
  );
}
