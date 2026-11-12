import type { LucideIcon } from "lucide-react-native";
import { Button } from "heroui-native";
import { EmptyState } from "heroui-native-pro";
import type { ReactNode } from "react";
import { View } from "react-native";

import { Illustration, type SpotName } from "@/components/brand/illustration";
import { Pictogram, type PictoName } from "@/components/brand/pictogram";

import { Icon } from "./icon";

export function Empty({
  icon,
  pictogram,
  illustration,
  title,
  description,
  actionLabel,
  onAction,
  compact = false,
  testID = "state.empty",
  actionTestID,
}: {
  icon?: LucideIcon;
  /** A brand pictogram at 32px (preferred over `icon`). */
  pictogram?: PictoName;
  /** A brand spot illustration (`empty-week`, `team-pennant`) or custom node. */
  illustration?: SpotName | ReactNode;
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
  /**
   * In-card / in-section empty: no flex-1, tighter padding, smaller media and illustration.
   * The screen-level default fills the space it is given.
   */
  compact?: boolean;
  /** Maestro selector for the block (spec 050 `state.*`); defaults to `state.empty`. */
  testID?: string;
  actionTestID?: string;
}) {
  const media = compact ? "size-12" : "size-16";
  return (
    <View
      testID={testID}
      className={
        compact
          ? "items-center justify-center px-4 py-6"
          : "flex-1 items-center justify-center px-8 py-16"
      }
    >
      <EmptyState className={compact ? "gap-3 p-0" : undefined}>
        <EmptyState.Header>
          <EmptyState.Media>
            {illustration ? (
              <View className="mb-2 items-center justify-center">
                {typeof illustration === "string" ? (
                  <Illustration name={illustration as SpotName} width={compact ? 112 : 168} />
                ) : (
                  illustration
                )}
              </View>
            ) : pictogram ? (
              <View
                className={`${media} items-center justify-center rounded-md bg-surface-secondary`}
              >
                <Pictogram name={pictogram} size={compact ? 24 : 32} color="muted" />
              </View>
            ) : icon ? (
              <View
                className={`${media} items-center justify-center rounded-full bg-surface-secondary`}
              >
                <Icon as={icon} size={compact ? 22 : 28} />
              </View>
            ) : null}
          </EmptyState.Media>
          <EmptyState.Title
            className={compact ? "font-body-semibold text-base" : "font-heading-semibold"}
          >
            {title}
          </EmptyState.Title>
          {description ? (
            <EmptyState.Description className={compact ? "font-body text-sm" : "font-body"}>
              {description}
            </EmptyState.Description>
          ) : null}
        </EmptyState.Header>
        {actionLabel && onAction ? (
          <EmptyState.Content>
            <Button
              testID={actionTestID}
              size={compact ? "sm" : undefined}
              variant={compact ? "secondary" : undefined}
              onPress={onAction}
            >
              <Button.Label className="font-body-semibold">{actionLabel}</Button.Label>
            </Button>
          </EmptyState.Content>
        ) : null}
      </EmptyState>
    </View>
  );
}
