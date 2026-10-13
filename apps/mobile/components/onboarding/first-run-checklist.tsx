import { useNotificationPreferences, useOnboardingSummary } from "@academorix/api/react";
import type { Href } from "expo-router";
import { router } from "expo-router";
import { ListGroup } from "heroui-native";
import { Check, Circle } from "lucide-react-native";
import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";

import { Icon } from "@/components/ui/icon";
import { checklistItems, type ChecklistItemId } from "@/lib/first-run";
import { setFirstRunFlag, useFirstRunFlag } from "@/lib/first-run-store";
import { useI18n } from "@/lib/i18n";
import type { AcademorixMessageKey } from "@/lib/message";
import { push } from "@/lib/push";
import { useSession } from "@/lib/session";

const ITEM: Record<ChecklistItemId, { label: AcademorixMessageKey; href: Href }> = {
  verifyEmail: { label: "mobile.checklist.verifyEmail", href: "/verify-email" },
  setup: { label: "mobile.checklist.setup", href: "/onboarding" },
  arrival: {
    label: "mobile.arrival.checklist",
    href: { pathname: "/onboarding", params: { journey: "arrival" } },
  },
  notifications: { label: "mobile.checklist.notifications", href: "/notifications/push" },
  invite: { label: "mobile.checklist.invite", href: "/share-academy" },
};

/**
 * The first-run checklist on the home tabs (TASKLIST 5.8; spec 045 journeys): verify the email,
 * finish the personal setup, turn on notifications and, for console staff, invite people.
 * Every row is a real screen. Done items are ticked from the server's answers; the whole card
 * hides once everything is done, or when the person taps Hide.
 */
export function FirstRunChecklist() {
  const { t } = useI18n();
  const { me } = useSession();
  const userId = me?.user.id;
  const summary = useOnboardingSummary();
  const prefs = useNotificationPreferences();
  const hidden = useFirstRunFlag("checklistHidden", userId);
  const invited = useFirstRunFlag("invited", userId);
  const [granted, setGranted] = useState<boolean | undefined>(undefined);
  useEffect(() => {
    void push.getPermission().then((p) => setGranted(p === "granted"));
  }, []);

  if (!me || hidden !== null) return null;
  const items = checklistItems({
    emailVerified: me.user.emailVerified,
    setupComplete: summary.data ? summary.data.personal.status === "complete" : undefined,
    arrivalComplete: summary.data?.arrival ? summary.data.arrival.status === "complete" : undefined,
    notificationsOn:
      granted === undefined || !prefs.data ? undefined : granted || prefs.data.pushDevices > 0,
    canInvite: !!me.consoleRole,
    invited: invited !== null && invited !== undefined,
  });
  const done = items.filter((i) => i.done).length;
  if (!items.length || done === items.length) return null;

  return (
    <View className="gap-3" testID="first-run.checklist">
      <View className="flex-row items-center justify-between px-1">
        <View className="flex-1">
          <Text
            accessibilityRole="header"
            className="font-heading-semibold text-lg text-foreground"
          >
            {t("mobile.checklist.title")}
          </Text>
          <Text className="font-body text-xs text-muted">
            {t("mobile.checklist.progress", { done, total: items.length })}
          </Text>
        </View>
        <Pressable
          testID="first-run.hide"
          accessibilityRole="button"
          accessibilityLabel={t("mobile.checklist.hide")}
          accessibilityHint={t("mobile.checklist.hideHint")}
          hitSlop={8}
          className="min-h-11 justify-center px-2"
          onPress={() => userId && void setFirstRunFlag("checklistHidden", userId)}
        >
          <Text className="font-body-semibold text-sm text-link">{t("mobile.checklist.hide")}</Text>
        </Pressable>
      </View>
      <ListGroup className="rounded-md">
        {items.map((i) => {
          const label = t(ITEM[i.id].label);
          return (
            <ListGroup.Item
              key={i.id}
              testID={`first-run.item.${i.id}`}
              accessibilityRole="button"
              accessibilityLabel={t(
                i.done ? "mobile.checklist.itemDone" : "mobile.checklist.itemTodo",
                {
                  item: label,
                },
              )}
              disabled={i.done}
              onPress={() => router.push(ITEM[i.id].href)}
            >
              <ListGroup.ItemPrefix>
                {/* Tick vs empty circle: the state is a shape, not only a colour. */}
                <Icon as={i.done ? Check : Circle} size={20} color={i.done ? "success" : "muted"} />
              </ListGroup.ItemPrefix>
              <ListGroup.ItemContent>
                <ListGroup.ItemTitle
                  className={`font-body-semibold ${i.done ? "text-muted line-through" : ""}`}
                >
                  {label}
                </ListGroup.ItemTitle>
              </ListGroup.ItemContent>
              {i.done ? null : <ListGroup.ItemSuffix />}
            </ListGroup.Item>
          );
        })}
      </ListGroup>
    </View>
  );
}
