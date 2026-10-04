import {
  useMarkNotifications,
  useNotificationPreferences,
  useNotifications,
} from "@academorix/api/react";
import {
  NOTIFICATION_CATEGORIES,
  type InboxFolder,
  type NotificationCategory,
} from "@academorix/domain";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import * as Haptics from "expo-haptics";
import { router, Stack } from "expo-router";
import { Segment } from "heroui-native-pro";
import { Archive, BellOff, Inbox, Settings2 } from "lucide-react-native";
import { useMemo, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";

import { FilterChip } from "@/components/coach/filter-chip";
import { CATEGORY_SHORT } from "@/components/notifications/labels";
import { NotificationRow } from "@/components/notifications/notification-row";
import { PushPrimerCard } from "@/components/notifications/push-primer-card";
import { Empty } from "@/components/ui/empty";
import { Icon } from "@/components/ui/icon";
import { QueryState, Screen } from "@/components/ui/screen";
import { useI18n } from "@/lib/i18n";

const FOLDERS: { value: InboxFolder; labelKey: AcademorixMessageKey }[] = [
  { value: "all", labelKey: "mobile.notifications.inbox.folderAll" },
  { value: "unread", labelKey: "mobile.notifications.inbox.folderUnread" },
  { value: "read", labelKey: "mobile.notifications.inbox.folderRead" },
  { value: "archived", labelKey: "mobile.notifications.inbox.folderArchived" },
];

/** The inbox: folders, category filters, inline safe actions, deep links. */
export default function NotificationsInbox() {
  const { t } = useI18n();
  const [folder, setFolder] = useState<InboxFolder>("all");
  const [category, setCategory] = useState<NotificationCategory | null>(null);
  const q = useNotifications({ folder, ...(category ? { category } : {}), limit: 100 });
  const prefs = useNotificationPreferences();
  const mark = useMarkNotifications();
  const counts = q.data?.counts;

  const childNames = useMemo(() => {
    const m = new Map<string, string>();
    for (const c of prefs.data?.children ?? []) m.set(c.athleteId, c.name.split(" ")[0] ?? c.name);
    return m;
  }, [prefs.data]);

  return (
    <>
      <Stack.Screen
        options={{
          title: t("mobile.header.notifications"),
          headerRight: () => (
            <View className="flex-row items-center gap-4">
              {counts && counts.unread > 0 ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t("mobile.notifications.inbox.markAllRead")}
                  hitSlop={8}
                  onPress={() => {
                    void Haptics.selectionAsync();
                    mark.mutate({ ids: "all", action: "read" });
                  }}
                >
                  <Text className="font-body-semibold text-sm text-link">
                    {t("mobile.notifications.inbox.readAll")}
                  </Text>
                </Pressable>
              ) : null}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("mobile.notifications.inbox.preferences")}
                hitSlop={8}
                onPress={() => router.push("/notifications/preferences")}
              >
                <Icon as={Settings2} size={22} />
              </Pressable>
            </View>
          ),
        }}
      />
      <Screen onRefresh={() => q.refetch()} contentClassName="gap-4">
        <PushPrimerCard />

        <Segment value={folder} onValueChange={(v: string) => setFolder(v as InboxFolder)}>
          <Segment.Group>
            <Segment.ScrollView>
              <Segment.Indicator />
              {FOLDERS.map((f) => (
                <Segment.Item key={f.value} value={f.value}>
                  <Segment.Label className="font-body-semibold">
                    {f.value === "unread" && counts?.unread
                      ? t("mobile.notifications.inbox.folderUnreadCount", { count: counts.unread })
                      : t(f.labelKey)}
                  </Segment.Label>
                </Segment.Item>
              ))}
            </Segment.ScrollView>
          </Segment.Group>
        </Segment>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerClassName="gap-2 pe-4"
        >
          <FilterChip
            label={t("mobile.notifications.inbox.everything")}
            selected={category === null}
            onPress={() => setCategory(null)}
          />
          {NOTIFICATION_CATEGORIES.map((c) => {
            const unread = counts?.unreadByCategory[c] ?? 0;
            return (
              <FilterChip
                key={c}
                label={
                  unread
                    ? t("mobile.notifications.inbox.chipCount", {
                        label: t(CATEGORY_SHORT[c]),
                        count: unread,
                      })
                    : t(CATEGORY_SHORT[c])
                }
                selected={category === c}
                onPress={() => setCategory(category === c ? null : c)}
              />
            );
          })}
        </ScrollView>

        <QueryState query={q}>
          {(page) =>
            page.items.length === 0 ? (
              <Empty
                icon={folder === "archived" ? Archive : folder === "unread" ? BellOff : Inbox}
                title={
                  folder === "unread"
                    ? t("mobile.notifications.inbox.emptyUnread")
                    : folder === "archived"
                      ? t("mobile.notifications.inbox.emptyArchived")
                      : t("mobile.notifications.inbox.emptyNone")
                }
                description={
                  category
                    ? t("mobile.notifications.inbox.emptyCategory", {
                        category: t(CATEGORY_SHORT[category]),
                      })
                    : t("mobile.notifications.inbox.emptyDefault")
                }
              />
            ) : (
              <View className="gap-3">
                {page.items.map((n) => (
                  <NotificationRow
                    key={n.id}
                    n={n}
                    childName={n.athleteId ? (childNames.get(n.athleteId) ?? null) : null}
                  />
                ))}
                <Text className="px-1 pt-1 font-body text-xs text-muted">
                  {t("mobile.notifications.inbox.longPress")}
                </Text>
              </View>
            )
          }
        </QueryState>
      </Screen>
    </>
  );
}
