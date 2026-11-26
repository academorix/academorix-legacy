import { isApiError } from "@academorix/api";
import { useActOnNotification, useMarkNotifications } from "@academorix/api/react";
import type { InlineActionKind, Notification } from "@academorix/domain";
import * as Haptics from "@/lib/haptics";
import { router, type Href } from "expo-router";
import { Button } from "heroui-native";
import { SwipeableRow } from "heroui-native-pro";
import { Lock } from "lucide-react-native";
import { Pressable, Text, View } from "react-native";

import { useToast } from "@/lib/toast";
import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { relativeFromNow } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import type { AcademorixMessageKey } from "@/lib/message";
import { staffNotificationKeys } from "@/lib/staff";

import { CATEGORY_ICON, CATEGORY_SHORT } from "./labels";
import { previewChildName } from "./preview-model";

const ACTED_LABEL: Record<InlineActionKind, AcademorixMessageKey> = {
  rsvp_going: "mobile.notifications.row.saidGoing",
  rsvp_not_going: "mobile.notifications.row.saidCantGo",
  pay: "mobile.notifications.row.paid",
  acknowledge: "mobile.notifications.row.acknowledged",
};

/**
 * One inbox row: category icon, title/body, child + time, unread dot, and the safe inline
 * actions (Going / Can't go / Acknowledge write through the API; Pay opens the pay sheet —
 * money is never taken from the inbox). Tapping opens the deep link and marks it read.
 */
export function NotificationRow({
  n,
  childName: childNameProp,
}: {
  n: Notification;
  childName?: string | null;
}) {
  const { t } = useI18n();
  // Never a child's name next to a safeguarding notice (F44, preview-model.ts).
  const childName = previewChildName(n.category, childNameProp);
  const act = useActOnNotification();
  const mark = useMarkNotifications();
  const { toast } = useToast();
  const unread = n.readAt === null && n.archivedAt === null;
  const archived = n.archivedAt !== null;
  // Staff kinds are kind-only copy: read them in the app's language (row 15.12).
  const staffKeys = staffNotificationKeys(n);
  const title = staffKeys ? t(staffKeys.title) : n.title;
  const body = staffKeys ? t(staffKeys.body) : n.body;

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
      toast.show({ variant: "success", label: t(ACTED_LABEL[kind]) });
    } catch (e) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      toast.show({
        variant: "danger",
        label: isApiError(e) ? e.message : t("mobile.notifications.row.error"),
      });
    }
  };

  const toggleArchive = () => {
    void Haptics.selectionAsync();
    mark.mutate({ ids: [n.id], action: archived ? "unarchive" : "archive" });
  };

  const a11y = [
    unread ? t("mobile.notifications.row.unread") : null,
    t(CATEGORY_SHORT[n.category]),
    title,
    body,
    childName ? t("mobile.notifications.row.about", { name: childName }) : null,
    relativeFromNow(n.createdAt),
  ]
    .filter(Boolean)
    .join(". ");

  return (
    <SwipeableRow
      variant="standalone"
      accessibilityOpenStartActionsLabel={t("mobile.notifications.swipe.openStart")}
      accessibilityOpenEndActionsLabel={t("mobile.notifications.swipe.openEnd")}
      accessibilityCloseActionsLabel={t("mobile.notifications.swipe.close")}
    >
      {unread ? (
        <SwipeableRow.Actions side="start">
          <SwipeableRow.Action
            variant="accent"
            onPress={() => {
              void Haptics.selectionAsync();
              mark.mutate({ ids: [n.id], action: "read" });
            }}
          >
            {t("mobile.notifications.row.markRead")}
          </SwipeableRow.Action>
        </SwipeableRow.Actions>
      ) : null}

      <SwipeableRow.Actions side="end">
        <SwipeableRow.Action variant="default" onPress={toggleArchive}>
          {archived
            ? t("mobile.notifications.row.moveToInbox")
            : t("mobile.notifications.row.archive")}
        </SwipeableRow.Action>
      </SwipeableRow.Actions>

      <SwipeableRow.Content>
        <View
          className={`gap-3 rounded-md border p-4 ${unread ? "border-foreground/20 bg-surface" : "border-border bg-surface"}`}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={a11y}
            accessibilityHint={n.deepLink ? t("mobile.notifications.row.opensDetails") : undefined}
            accessibilityActions={[
              {
                name: "archive",
                label: archived
                  ? t("mobile.notifications.row.moveToInbox")
                  : t("mobile.notifications.row.archive"),
              },
              {
                name: "toggleRead",
                label: unread
                  ? t("mobile.notifications.row.markRead")
                  : t("mobile.notifications.row.markUnread"),
              },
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
                  {title}
                </Text>
                {unread ? (
                  <View accessible={false} className="size-2.5 rounded-full bg-link" />
                ) : null}
              </View>
              <Text numberOfLines={3} className="font-body text-sm text-muted">
                {body}
              </Text>
              <View className="mt-1 flex-row flex-wrap items-center gap-2">
                <Text className="font-body-medium text-xs text-muted">
                  {t(CATEGORY_SHORT[n.category])} · {relativeFromNow(n.createdAt)}
                </Text>
                {childName ? <Pill label={childName} /> : null}
                {n.mandatory ? (
                  <Pill label={t("mobile.notifications.row.required")} icon={Lock} tone="info" />
                ) : null}
              </View>
            </View>
          </Pressable>

          {n.actions.length > 0 && !archived ? (
            n.actedWith ? (
              <Pill label={t(ACTED_LABEL[n.actedWith])} tone="success" />
            ) : (
              <View className="flex-row gap-2 ps-13">
                {n.actions.map((a, i) => (
                  <Button
                    key={a.kind}
                    size="sm"
                    variant={i === 0 ? "primary" : "secondary"}
                    isDisabled={act.isPending}
                    onPress={() => void run(a.kind)}
                    accessibilityLabel={`${a.label}: ${title}`}
                  >
                    <Button.Label className="font-body-semibold">{a.label}</Button.Label>
                  </Button>
                ))}
              </View>
            )
          ) : null}
        </View>
      </SwipeableRow.Content>
    </SwipeableRow>
  );
}
