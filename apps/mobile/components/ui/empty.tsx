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
}) {
  return (
    <View className="flex-1 items-center justify-center px-8 py-16">
      <EmptyState>
        <EmptyState.Header>
          <EmptyState.Media>
            {illustration ? (
              <View className="mb-2 items-center justify-center">
                {typeof illustration === "string" ? (
                  <Illustration name={illustration as SpotName} width={220} />
                ) : (
                  illustration
                )}
              </View>
            ) : pictogram ? (
              <View className="size-16 items-center justify-center rounded-md bg-surface-secondary">
                <Pictogram name={pictogram} size={32} color="muted" />
              </View>
            ) : icon ? (
              <View className="size-16 items-center justify-center rounded-full bg-surface-secondary">
                <Icon as={icon} size={28} />
              </View>
            ) : null}
          </EmptyState.Media>
          <EmptyState.Title className="font-heading-semibold">{title}</EmptyState.Title>
          {description ? (
            <EmptyState.Description className="font-body">{description}</EmptyState.Description>
          ) : null}
        </EmptyState.Header>
        {actionLabel && onAction ? (
          <EmptyState.Content>
            <Button onPress={onAction}>
              <Button.Label className="font-body-semibold">{actionLabel}</Button.Label>
            </Button>
          </EmptyState.Content>
        ) : null}
      </EmptyState>
    </View>
  );
}
