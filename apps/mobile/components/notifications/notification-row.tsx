import { isApiError } from "@academorix/api";
import { useActOnNotification, useMarkNotifications } from "@academorix/api/react";
import type { InlineActionKind, Notification } from "@academorix/domain";
import * as Haptics from "expo-haptics";
import { router, type Href } from "expo-router";
import { Button, useToast } from "heroui-native";
import { Lock } from "lucide-react-native";
import { Pressable, Text, View } from "react-native";

import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { relativeFromNow } from "@/lib/format";

import { CATEGORY_ICON, CATEGORY_SHORT } from "./labels";

const ACTED_LABEL: Record<InlineActionKind, string> = {
  rsvp_going: "You said: Going",
  rsvp_not_going: "You said: Can't go",
  pay: "Paid",
  acknowledge: "Acknowledged",
};

/**
 * One inbox row: category icon, title/body, child + time, unread dot, and the safe inline
 * actions (Going / Can't go / Acknowledge write through the API; Pay opens the pay sheet —
 * money is never taken from the inbox). Tapping opens the deep link and marks it read.
 */
export function NotificationRow({ n, childName }: { n: Notification; childName?: string | null }) {
  const act = useActOnNotification();
  const mark = useMarkNotifications();
  const { toast } = useToast();
  const unread = n.readAt === null && n.archivedAt === null;
  const archived = n.archivedAt !== null;

  const open = () => {
    if (unread) mark.mutate({ ids: [n.id], action: "read" });
    const target = n.deepLink?.mobile;
    if (target && target !== "/notifications") router.push(target as Href);
  };

  const run = async (kind: InlineActionKind) => {
    if (kind === "pay") {
      const invoiceId = n.data.invoiceId;
      if (typeof invoiceId === "string") router.push(`/pay/${invoiceId}` as Href);
      mark.mutate({ ids: [n.id], action: "read" });
      return;
    }
    try {
      await act.mutateAsync({ notificationId: n.id, action: kind });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast.show({ variant: "success", label: ACTED_LABEL[kind] });
    } catch (e) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      toast.show({
        variant: "danger",
        label: isApiError(e) ? e.message : "Something went wrong. Try again.",
      });
    }
  };

  const toggleArchive = () => {
    void Haptics.selectionAsync();
    mark.mutate({ ids: [n.id], action: archived ? "unarchive" : "archive" });
  };

  const a11y = [
    unread ? "Unread." : null,
    CATEGORY_SHORT[n.category],
    n.title,
    n.body,
    childName ? `About ${childName}` : null,
    relativeFromNow(n.createdAt),
  ]
    .filter(Boolean)
    .join(". ");

  return (
    <View
      className={`gap-3 rounded-md border p-4 ${unread ? "border-foreground/20 bg-surface" : "border-border bg-surface"}`}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={a11y}
        accessibilityHint={n.deepLink ? "Opens the details" : undefined}
        accessibilityActions={[
          { name: "archive", label: archived ? "Move to inbox" : "Archive" },
          { name: "toggleRead", label: unread ? "Mark as read" : "Mark as unread" },
        ]}
        onAccessibilityAction={(e) => {
          if (e.nativeEvent.actionName === "archive") toggleArchive();
          if (e.nativeEvent.actionName === "toggleRead")
            mark.mutate({ ids: [n.id], action: unread ? "read" : "unread" });
        }}
        onLongPress={toggleArchive}
        onPress={open}
        className="flex-row gap-3"
      >
        <View className="size-10 items-center justify-center rounded-full bg-surface-secondary">
          <Icon as={CATEGORY_ICON[n.category]} size={20} />
        </View>
        <View className="flex-1 gap-1">
          <View className="flex-row items-center gap-2">
            <Text
              numberOfLines={2}
              className={`flex-1 text-base text-foreground ${unread ? "font-body-bold" : "font-body-semibold"}`}
            >
              {n.title}
            </Text>
            {unread ? <View accessible={false} className="size-2.5 rounded-full bg-link" /> : null}
          </View>
          <Text numberOfLines={3} className="font-body text-sm text-muted">
            {n.body}
          </Text>
          <View className="mt-1 flex-row flex-wrap items-center gap-2">
            <Text className="font-body-medium text-xs text-muted">
              {CATEGORY_SHORT[n.category]} · {relativeFromNow(n.createdAt)}
            </Text>
            {childName ? <Pill label={childName} /> : null}
            {n.mandatory ? <Pill label="Required" icon={Lock} tone="info" /> : null}
          </View>
        </View>
      </Pressable>

      {n.actions.length > 0 && !archived ? (
        n.actedWith ? (
          <Pill label={ACTED_LABEL[n.actedWith]} tone="success" />
        ) : (
          <View className="flex-row gap-2 pl-13">
            {n.actions.map((a, i) => (
              <Button
                key={a.kind}
                size="sm"
                variant={i === 0 ? "primary" : "secondary"}
                isDisabled={act.isPending}
                onPress={() => void run(a.kind)}
                accessibilityLabel={`${a.label}: ${n.title}`}
              >
                <Button.Label className="font-body-semibold">{a.label}</Button.Label>
              </Button>
            ))}
          </View>
        )
      ) : null}
    </View>
  );
}
