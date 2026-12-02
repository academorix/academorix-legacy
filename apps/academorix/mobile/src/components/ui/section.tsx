import { Card as HeroCard, LinkButton } from "heroui-native";
import type { ReactNode } from "react";
import { View } from "react-native";

import { Pictogram, type PictoName } from "@/src/components/brand/pictogram";
import { SpeedBar } from "@/src/components/brand/speed-bar";
import { FallbackText } from "@/src/components/ui/fallback-text";

import { Eyebrow, useEnergy } from "./typography";

/**
 * A titled group of content with an optional trailing action ("See all"). On energy-3 surfaces
 * (family, athlete) the slash leads the label as a section marker; a pictogram may lead it too.
 */
export function Section({
  title,
  titleKey,
  pictogram,
  action,
  onAction,
  actionTestID,
  children,
  className = "",
}: {
  actionTestID?: string;
  title: string;
  /** The catalogue key `title` came from: drawn marked when it shows the approved English (ACA-3020). */
  titleKey?: string;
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
          <Eyebrow accessibilityRole="header">
            {titleKey ? <FallbackText k={titleKey} text={title} /> : title}
          </Eyebrow>
        </View>
        {action && onAction ? (
          <LinkButton
            size="sm"
            testID={actionTestID ?? `section.action.${title}`}
            accessibilityLabel={action}
            hitSlop={8}
            onPress={onAction}
            className="h-auto min-h-11 px-0"
          >
            <LinkButton.Label className="font-body-semibold text-sm text-link">
              {action}
            </LinkButton.Label>
          </LinkButton>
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
