import { Stack } from "expo-router";
import type { LucideIcon } from "lucide-react-native";
import { Button } from "heroui-native";
import type { ReactNode } from "react";
import { Text, View } from "react-native";

import type { SpotName } from "@/components/brand/illustration";
import type { PictoName } from "@/components/brand/pictogram";
import { Empty } from "@/components/ui/empty";
import { Screen } from "@/components/ui/screen";

import {
  MESSAGE_NOTE_CLASS,
  MESSAGE_SECONDARY_CLASS,
  messageHasAction,
  messageHeaderTitle,
  messageSecondaryTestID,
  messageShell,
  messageShellClass,
  messageVisual,
  type MessageShell,
} from "./message-screen-model";

export type MessageAction = {
  label: string;
  onPress: () => void;
  /** Maestro selector of the button. */
  testID?: string;
};

export type MessageScreenProps = {
  /** The heading. In a `note` it is the one sentence. */
  title: string;
  /** One sentence under the title (not drawn in a `note`). */
  description?: string;
  /** A brand spot illustration (`primer-kiosk`, `payment`) or a custom node. Wins over the others. */
  illustration?: SpotName | ReactNode;
  /** A brand pictogram, used when there is no illustration. */
  pictogram?: PictoName;
  /** A line icon, used when there is neither. */
  icon?: LucideIcon;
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
   * `scroll` (default) a `Screen`; `plain` a flex-1 background view; `note` a centred muted
   * sentence with one quiet button and no drawing.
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
 * One whole-screen message: a centred drawing, a title, one sentence and at most one action, for the
 * "off", "no access", "not found" and "not open yet" screens. It is the shell around `Empty` (which
 * draws the message) and decides markup only: when it shows and what it says stay with the route.
 * `calm` passes through to `Empty`, so quiet routes stay quiet.
 */
export function MessageScreen({
  title,
  description,
  illustration,
  pictogram,
  icon,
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
        <Text className={MESSAGE_NOTE_CLASS}>{title}</Text>
        {main ? (
          <Button
            testID={main.testID}
            variant="secondary"
            onPress={main.onPress}
            accessibilityLabel={main.label}
          >
            <Button.Label className="font-body-semibold">{main.label}</Button.Label>
          </Button>
        ) : null}
        {children}
      </View>
    );

  const visual = messageVisual({ illustration, pictogram, icon });
  const body = (
    <>
      {bar}
      {header}
      <Empty
        title={title}
        {...(description !== undefined ? { description } : {})}
        {...(visual === "illustration" ? { illustration } : {})}
        {...(visual === "pictogram" && pictogram ? { pictogram } : {})}
        {...(visual === "icon" && icon ? { icon } : {})}
        {...(main ? { actionLabel: main.label, onAction: main.onPress } : {})}
        {...(main?.testID !== undefined ? { actionTestID: main.testID } : {})}
        {...(testID !== undefined ? { testID } : {})}
        calm={calm}
      />
      {second ? (
        <View className={MESSAGE_SECONDARY_CLASS}>
          <Button
            variant="ghost"
            testID={messageSecondaryTestID(testID ?? "state.empty", second.testID)}
            onPress={second.onPress}
            accessibilityLabel={second.label}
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
