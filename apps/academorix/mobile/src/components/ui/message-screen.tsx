import { Stack } from "expo-router";
import { Button } from "heroui-native";
import type { ReactNode } from "react";
import { Text, View } from "react-native";

import { Illustration, type SpotName } from "@/src/components/brand/illustration";
import { Empty } from "@/src/components/ui/empty";
import { Screen } from "@/src/components/ui/screen";

import {
  MESSAGE_NOTE_CLASS,
  MESSAGE_SECONDARY_CLASS,
  messageHasAction,
  messageHeaderTitle,
  messageSecondaryTestID,
  messageShell,
  messageShellClass,
  type MessageShell,
} from "./message-screen-model";

export type MessageAction = {
  label: string;
  onPress: () => void;
  /** Maestro selector of the button. */
  testID?: string;
  /** What a screen reader says when it needs more than the label ("Update Academorix"). */
  accessibilityLabel?: string;
};

export type MessageScreenProps = {
  /** The heading. In a `note` it is the one sentence. */
  title: string;
  /** One sentence under the title (not drawn in a `note`); a node when part of it is marked (ACA-3020). */
  description?: ReactNode;
  /**
   * The brand illustration (`primer-kiosk`, `payment`), always: a whole-screen message is a full-page
   * state (apps/academorix/docs/src/internal/standards/ui.md, "Full-page states always carry a brand illustration"; the
   * nearest-drawing table when the set has no subject of its own).
   */
  illustration: SpotName;
  /** The one main action; it shows only with both its label and its handler. */
  action?: MessageAction;
  /** A quiet second action under the message. */
  secondaryAction?: MessageAction;
  /** The native header title (a `Stack.Screen`). Left out, the header is the route's own. */
  headerTitle?: string;
  /** The quiet variant (no motion): safeguarding, medical, incident, security. Passed to `Empty`. */
  calm?: boolean;
  /** Maestro selector of the message block (spec 050 `state.*`); defaults to `state.empty`. */
  testID?: string;
  /** Maestro selector of the outer shell, when the screen gives it one. */
  rootTestID?: string;
  /**
   * `scroll` (default) a `Screen`; `plain` a flex-1 background view; `note` a small drawing over a
   * centred muted sentence with one quiet button.
   */
  shell?: MessageShell;
  /** Pull to refresh (a `scroll` shell only). */
  onRefresh?: () => Promise<unknown>;
  /** Drawn above the message (for example a product lockup). */
  header?: ReactNode;
  /** Extra classes on the shell (on the content container of a `scroll` shell). */
  className?: string;
  /** Drawn under the message and its second action (for example a line explaining why). */
  children?: ReactNode;
};

/**
 * One whole-screen message: a centred brand drawing, a title, one sentence and at most one action, for
 * the "off", "no access", "not found" and "not open yet" screens. It is the shell around `Empty` (which
 * draws the message) and decides markup only: when it shows and what it says stay with the route.
 * `calm` passes through to `Empty`, so quiet routes stay quiet.
 */
export function MessageScreen({
  title,
  description,
  illustration,
  action,
  secondaryAction,
  headerTitle,
  calm = false,
  testID,
  rootTestID,
  shell,
  onRefresh,
  header,
  className,
  children,
}: MessageScreenProps) {
  const kind = messageShell(shell);
  const heading = messageHeaderTitle(headerTitle);
  const main = messageHasAction(action) ? action : undefined;
  const second = messageHasAction(secondaryAction) ? secondaryAction : undefined;
  const bar = heading ? <Stack.Screen options={{ title: heading }} /> : null;

  if (kind === "note")
    return (
      <View testID={rootTestID} className={messageShellClass("note", className)}>
        {bar}
        {header}
        <Illustration name={illustration} width={112} />
        <Text className={MESSAGE_NOTE_CLASS}>{title}</Text>
        {main ? (
          <Button
            testID={main.testID}
            variant="secondary"
            onPress={main.onPress}
            accessibilityLabel={main.accessibilityLabel ?? main.label}
          >
            <Button.Label className="font-body-semibold">{main.label}</Button.Label>
          </Button>
        ) : null}
        {children}
      </View>
    );

  const body = (
    <>
      {bar}
      {header}
      <Empty
        title={title}
        {...(description !== undefined ? { description } : {})}
        illustration={illustration}
        {...(main ? { actionLabel: main.label, onAction: main.onPress } : {})}
        {...(main?.testID !== undefined ? { actionTestID: main.testID } : {})}
        {...(main?.accessibilityLabel !== undefined
          ? { actionAccessibilityLabel: main.accessibilityLabel }
          : {})}
        {...(testID !== undefined ? { testID } : {})}
        calm={calm}
      />
      {second ? (
        <View className={MESSAGE_SECONDARY_CLASS}>
          <Button
            variant="ghost"
            testID={messageSecondaryTestID(testID ?? "state.empty", second.testID)}
            onPress={second.onPress}
            accessibilityLabel={second.accessibilityLabel ?? second.label}
          >
            <Button.Label className="font-body-semibold">{second.label}</Button.Label>
          </Button>
        </View>
      ) : null}
      {children}
    </>
  );

  if (kind === "plain")
    return (
      <View testID={rootTestID} className={messageShellClass("plain", className)}>
        {body}
      </View>
    );
  const content = messageShellClass("scroll", className);
  return (
    <Screen
      {...(rootTestID !== undefined ? { testID: rootTestID } : {})}
      {...(onRefresh ? { onRefresh } : {})}
      {...(content ? { contentClassName: content } : {})}
    >
      {body}
    </Screen>
  );
}
