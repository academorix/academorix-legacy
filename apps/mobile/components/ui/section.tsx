import { Card as HeroCard } from "heroui-native";
import type { ReactNode } from "react";
import { Text, View } from "react-native";

import { Pictogram, type PictoName } from "@/components/brand/pictogram";
import { SpeedBar } from "@/components/brand/speed-bar";

import { PressableScale } from "./press";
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
  actionTestID,
  children,
  className = "",
}: {
  actionTestID?: string;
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
          <PressableScale
            testID={actionTestID ?? `section.action.${title}`}
            accessibilityRole="button"
            accessibilityLabel={action}
            hitSlop={8}
            onPress={onAction}
            className="min-h-11 justify-center"
          >
            <Text className="font-body-semibold text-sm text-link">{action}</Text>
          </PressableScale>
        ) : null}
      </View>
      {children}
    </View>
  );
}

/**
 * Rounded surface card used for grouped content. Rendered by HeroUI Native's `Card` (a Surface);
 * the brand keeps the hairline border, the `rounded-md` radius and no shadow, so those override
 * the Surface defaults (`rounded-3xl`, `shadow-surface`). Call-site classes still win (`p-0`, …).
 */
export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <HeroCard
      variant="default"
      background={null}
      className={`rounded-md border border-border bg-surface p-4 shadow-none ${className}`}
    >
      {children}
    </HeroCard>
  );
}
