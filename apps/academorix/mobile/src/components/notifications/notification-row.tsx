import { useActOnNotification, useMarkNotifications } from "@academorix/api/react";
import type { InlineActionKind, Notification } from "@academorix/domain";
import * as Haptics from "@/src/functions/haptics.function";
import { router, type Href } from "expo-router";
import { Button, Spinner } from "heroui-native";
import { SwipeableRow } from "heroui-native-pro";
import { Lock } from "lucide-react-native";
import { Text, View } from "react-native";

import { useToast } from "@/src/functions/toast.function";
import { toastFailure } from "@/src/components/commerce/feedback";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { Icon } from "@/src/components/ui/icon";
import { programmeTone } from "@/src/components/brand/programme-tone";
import { Pill } from "@/src/components/ui/pill";
import { StripeRow } from "@/src/components/ui/stripe-row";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { relativeFromNow } from "@/src/functions/format.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { memberText } from "@/src/functions/member-text.function";
import { programmeOf } from "@/src/functions/programme.function";
import type { AcademorixMessageKey } from "@/src/types/message.type";
import { staffNotificationKeys } from "@/src/functions/staff.function";

import { CATEGORY_ICON, CATEGORY_SHORT } from "./labels";
import { previewChildName } from "./preview-model";

const ACTED_LABEL: Record<InlineActionKind, AcademorixMessageKey> = {
  rsvp_going: "mobile.notifications.row.saidGoing",
  rsvp_not_going: "mobile.notifications.row.saidCantGo",
  pay: "mobile.notifications.row.paid",
  acknowledge: "mobile.notifications.row.acknowledged",
};

/**
 * One inbox row (a `StripeRow`: programme stripe when it belongs to a session or a child, category
 * icon, title/body, time, unread dot, child and category line) with the safe inline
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
  const online = useIsOnline();
  const unread = n.readAt === null && n.archivedAt === null;
  const archived = n.archivedAt !== null;
  // Staff kinds are kind-only copy: read them in the app's language (row 15.12).
  const staffKeys = staffNotificationKeys(n);
  const title = staffKeys ? t(staffKeys.title) : n.title;
  const body = staffKeys ? t(staffKeys.body) : n.body;
  // Displayed text from the server may carry a member's words (a message preview): isolate its
  // direction; the staff kinds are our own copy. The spoken label below keeps the plain strings.
  const shownTitle = staffKeys ? title : memberText(title);
  const shownBody = staffKeys ? body : memberText(body);

  // A failed mark or archive says what did not happen (the request itself is unchanged).
  const update = (action: "read" | "unread" | "archive" | "unarchive") => {
    const label =
      action === "archive"
        ? t("mobile.notifications.state.archiveFailed")
        : t("mobile.notifications.state.updateFailed");
    mark.mutate(
      { ids: [n.id], action },
      {
        onError: (e) => toastFailure(toast, label, e, { fallback: t("mobile.feedback.wentWrong") }),
      },
    );
  };

  const open = () => {
    if (unread)
      mark.mutate(
        { ids: [n.id], action: "read" },
        {
          onError: (e) =>
            toastFailure(toast, t("mobile.notifications.state.updateFailed"), e, {
              fallback: t("mobile.feedback.wentWrong"),
            }),
        },
      );
    const target = n.deepLink?.mobile;
    if (target && target !== "/notifications") router.push(target as Href);
  };

  const run = async (kind: InlineActionKind) => {
    if (kind === "pay") {
      const invoiceId = n.data.invoiceId;
      if (typeof invoiceId === "string") router.push(`/pay/${invoiceId}` as Href);
      mark.mutate(
        { ids: [n.id], action: "read" },
        {
          onError: (e) =>
            toastFailure(toast, t("mobile.notifications.state.updateFailed"), e, {
              fallback: t("mobile.feedback.wentWrong"),
            }),
        },
      );
      return;
    }
    try {
      await act.mutateAsync({ notificationId: n.id, action: kind });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast.show({ variant: "success", label: t(ACTED_LABEL[kind]) });
    } catch (e) {
      toastFailure(toast, t("mobile.notifications.row.error"), e);
    }
  };

  const toggleArchive = () => {
    void Haptics.selectionAsync();
    update(archived ? "unarchive" : "archive");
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

  // A row about a session, a fixture or a child takes the programme stripe; the programme comes
  // from the sport the server names in the row's data, else the stripe is the academy's accent.
  const belongs =
    n.athleteId !== null ||
    typeof n.data.eventId === "string" ||
    typeof n.data.fixtureId === "string";
  const sportKey = typeof n.data.sportKey === "string" ? n.data.sportKey : null;
  const programme = sportKey ? programmeOf(sportKey) : undefined;
  const tone = programmeTone(sportKey);
  const showActions = n.actions.length > 0 && !archived;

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
              update("read");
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
        <StripeRow
          testID={`notifications.row.${n.id}`}
          stripe={belongs}
          programme={programme}
          title={shownTitle}
          subtitle={shownBody}
          subtitleLines={3}
          titleBold={unread}
          accessibilityLabel={a11y}
          accessibilityHint={n.deepLink ? t("mobile.notifications.row.opensDetails") : undefined}
          onPress={open}
          pressableProps={{
            onLongPress: toggleArchive,
            accessibilityActions: [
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
            ],
            onAccessibilityAction: (e) => {
              if (e.nativeEvent.actionName === "archive") toggleArchive();
              if (e.nativeEvent.actionName === "toggleRead") update(unread ? "read" : "unread");
            },
          }}
          leading={
            <View
              className={`size-10 items-center justify-center rounded-full ${belongs && sportKey ? tone.soft : "bg-surface-secondary"}`}
            >
              <Icon as={CATEGORY_ICON[n.category]} size={20} />
            </View>
          }
          trailing={
            <View className="items-end gap-1.5">
              <Text className="font-body-medium text-xs text-muted">
                {relativeFromNow(n.createdAt)}
              </Text>
              {unread ? (
                <View accessible={false} className="size-2.5 rounded-full bg-link" />
              ) : null}
            </View>
          }
          footer={
            <>
              <View className="flex-row flex-wrap items-center gap-2">
                <Text className="font-body-medium text-xs text-muted">
                  {t(CATEGORY_SHORT[n.category])}
                </Text>
                {childName ? <Pill label={childName} rowHeight /> : null}
                {n.mandatory ? (
                  <Pill
                    label={t("mobile.notifications.row.required")}
                    icon={Lock}
                    tone="info"
                    rowHeight
                  />
                ) : null}
              </View>
              {showActions ? (
                n.actedWith ? (
                  <View className="flex-row">
                    <Pill label={t(ACTED_LABEL[n.actedWith])} tone="success" rowHeight />
                  </View>
                ) : (
                  <View className="gap-2">
                    <View className="flex-row flex-wrap gap-2">
                      {n.actions.map((a, i) => (
                        <Button
                          key={a.kind}
                          testID={`notifications.action.${a.kind}.${n.id}`}
                          size="sm"
                          variant={i === 0 ? "primary" : "secondary"}
                          isDisabled={act.isPending || (!online && a.kind !== "pay")}
                          onPress={() => void run(a.kind)}
                          accessibilityLabel={`${a.label}: ${title}`}
                          className="min-h-11"
                        >
                          {act.isPending && act.variables?.action === a.kind ? (
                            i === 0 ? (
                              <ButtonSpinner />
                            ) : (
                              <Spinner size="sm" />
                            )
                          ) : null}
                          <Button.Label className="font-body-semibold">{a.label}</Button.Label>
                        </Button>
                      ))}
                    </View>
                    {!online && n.actions.some((a) => a.kind !== "pay") ? (
                      <Text
                        testID={`notifications.action.offline.${n.id}`}
                        className="font-body text-xs text-muted"
                        accessibilityLiveRegion="polite"
                      >
                        {t("mobile.offline.needsConnection")}
                      </Text>
                    ) : null}
                  </View>
                )
              ) : null}
            </>
          }
        />
      </SwipeableRow.Content>
    </SwipeableRow>
  );
}
