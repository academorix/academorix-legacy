import type { ReactNode } from "react";
import { Pressable, Text, View } from "react-native";

import { Pictogram, type PictoName } from "@/components/brand/pictogram";
import { SpeedBar } from "@/components/brand/speed-bar";

import { Eyebrow, useEnergy } from "./typography";

/**
 * A titled group of content with an optional trailing action ("See all"). On energy-3 surfaces
 * (family, athlete) the slash leads the label as a section marker; a pictogram may lead it too.
 */
export function Section({
  title,
  pictogram,
  action,
  onAction,
  children,
  className = "",
}: {
  title: string;
  pictogram?: PictoName;
  action?: string;
  onAction?: () => void;
  children: ReactNode;
  className?: string;
}) {
  const energy = useEnergy();
  return (
    <View className={`gap-3 ${className}`}>
      <View className="flex-row items-center justify-between px-1">
        <View className="flex-row items-center gap-2">
          {energy === 3 ? <SpeedBar width={4} height={12} /> : null}
          {pictogram ? <Pictogram name={pictogram} size={16} color="muted" /> : null}
          <Eyebrow accessibilityRole="header">{title}</Eyebrow>
        </View>
        {action && onAction ? (
          <Pressable accessibilityRole="button" hitSlop={8} onPress={onAction}>
            <Text className="font-body-semibold text-sm text-link">{action}</Text>
          </Pressable>
        ) : null}
      </View>
      {children}
    </View>
  );
}

/** Rounded surface card used for grouped content. */
export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <View className={`rounded-md border border-border bg-surface p-4 ${className}`}>
      {children}
    </View>
  );
}
