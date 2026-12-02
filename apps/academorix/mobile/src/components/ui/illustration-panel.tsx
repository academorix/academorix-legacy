/*
 * IllustrationPanel: the brand illustration for the current theme, a heading, one sentence and at
 * most one action (kit: the empty and first-run panels; apps/academorix/docs/src/internal/standards/ui.md "Illustrations" and
 * 5g.11 motion). It is what `Empty` draws when it is given an illustration name.
 *
 * The drawing is the brand's, in ink on paper and lime on night, mirrored in right-to-left layouts
 * (`Illustration`). By default it rises in once (a spring on opacity and transform; reduced motion
 * shows it settled). `calm` is the quiet variant for safeguarding, medical, incident, deletion and
 * security screens: no motion at all, a smaller drawing, a neutral secondary action.
 */
import { Button } from "heroui-native";
import { EmptyState } from "heroui-native-pro";
import type { ReactNode } from "react";
import { View } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";

import { Illustration, type SpotName } from "@/src/components/brand/illustration";
import { useReducedMotion } from "@/src/components/motion/motion";
import { SPRINGS } from "@/src/constants/motion-tokens.constant";

import { FallbackText } from "./fallback-text";

export interface IllustrationPanelProps {
  /** The brand illustration (`empty-week`, `team-pennant` ...). */
  illustration: SpotName;
  title: string;
  /** The catalogue key `title` came from: drawn marked when it falls back (ACA-3020, `FallbackText`). */
  titleKey?: string;
  /** One sentence (a node when part of it is marked in the approved English, ACA-3020). */
  description?: ReactNode;
  /** The single action; both parts are needed for it to show. */
  actionLabel?: string;
  onAction?: () => void;
  actionTestID?: string;
  /** What a screen reader says for the action when it needs more than its label (defaults to it). */
  actionAccessibilityLabel?: string;
  /** In a card or a section: no flex-1, tighter padding, a smaller drawing. */
  compact?: boolean;
  /** Quiet variant: no motion, smaller drawing, secondary action. */
  calm?: boolean;
  /** Maestro selector for the panel (spec 050 `state.*`). */
  testID?: string;
}

export function IllustrationPanel({
  illustration,
  title,
  titleKey,
  description,
  actionLabel,
  onAction,
  actionTestID,
  actionAccessibilityLabel,
  compact = false,
  calm = false,
  testID = "state.empty",
}: IllustrationPanelProps) {
  const reduced = useReducedMotion();
  const width = compact ? (calm ? 96 : 112) : calm ? 128 : 168;
  const rises = !calm && !reduced;
  const quietAction = compact || calm;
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
            <Animated.View
              entering={
                rises
                  ? FadeInDown.springify()
                      .damping(SPRINGS.arrive.damping)
                      .stiffness(SPRINGS.arrive.stiffness)
                      .mass(SPRINGS.arrive.mass)
                  : undefined
              }
              className="mb-2 items-center justify-center"
            >
              <Illustration name={illustration} width={width} />
            </Animated.View>
          </EmptyState.Media>
          <EmptyState.Title
            className={compact || calm ? "font-body-semibold text-base" : "font-heading-semibold"}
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
              variant={quietAction ? "secondary" : undefined}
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
