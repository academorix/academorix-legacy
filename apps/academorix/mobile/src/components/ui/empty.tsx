import type { LucideIcon } from "lucide-react-native";
import { Button } from "heroui-native";
import { EmptyState } from "heroui-native-pro";
import type { ReactNode } from "react";
import { View } from "react-native";

import type { SpotName } from "@/src/components/brand/illustration";
import { Pictogram, type PictoName } from "@/src/components/brand/pictogram";

import { FallbackText } from "./fallback-text";
import { Icon } from "./icon";
import { IllustrationPanel } from "./illustration-panel";

// A string illustration is always a brand name (a text node is not an illustration).
const isSpotName = (value: unknown): value is SpotName => typeof value === "string";

export function Empty({
  icon,
  pictogram,
  illustration,
  title,
  titleKey,
  description,
  actionLabel,
  onAction,
  compact = false,
  calm = false,
  testID = "state.empty",
  actionTestID,
  actionAccessibilityLabel,
}: {
  icon?: LucideIcon;
  /** A brand pictogram at 32px (preferred over `icon`). */
  pictogram?: PictoName;
  /** A brand spot illustration (`empty-week`, `team-pennant`) or custom node. */
  illustration?: SpotName | ReactNode;
  title: string;
  /**
   * The catalogue key `title` came from (ACA-3020): drawn marked (`FallbackText`) when it shows the
   * approved English a catalogue leaves out; `title` stays the plain words.
   */
  titleKey?: string;
  /** A node when part of it is marked in the approved English (ACA-3020). */
  description?: ReactNode;
  actionLabel?: string;
  onAction?: () => void;
  /**
   * In-card / in-section empty: no flex-1, tighter padding, smaller media and illustration.
   * The screen-level default fills the space it is given.
   */
  compact?: boolean;
  /** Quiet variant of the illustration panel (no motion): safeguarding, medical, incident, security. */
  calm?: boolean;
  /** Maestro selector for the block (spec 050 `state.*`); defaults to `state.empty`. */
  testID?: string;
  actionTestID?: string;
  /** What a screen reader says for the action when it needs more than its label (defaults to it). */
  actionAccessibilityLabel?: string;
}) {
  // A named brand illustration is drawn by the panel (rises in once; `calm` for quiet screens).
  if (isSpotName(illustration))
    return (
      <IllustrationPanel
        illustration={illustration as SpotName}
        title={title}
        {...(titleKey !== undefined ? { titleKey } : {})}
        {...(description !== undefined ? { description } : {})}
        {...(actionLabel !== undefined ? { actionLabel } : {})}
        {...(onAction !== undefined ? { onAction } : {})}
        {...(actionTestID !== undefined ? { actionTestID } : {})}
        {...(actionAccessibilityLabel !== undefined ? { actionAccessibilityLabel } : {})}
        compact={compact}
        calm={calm}
        testID={testID}
      />
    );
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
              <View className="mb-2 items-center justify-center">{illustration}</View>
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
            {titleKey ? <FallbackText k={titleKey} text={title} /> : title}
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
              accessibilityLabel={actionAccessibilityLabel ?? actionLabel}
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
