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
import * as Haptics from "@/lib/haptics";
import { toastFailure } from "@/components/commerce/feedback";
import { router, Stack } from "expo-router";
import { Segment } from "heroui-native-pro";
import { Archive, SearchX, Settings2 } from "lucide-react-native";
import { useMemo, useState, type ReactNode } from "react";
import { Platform, ScrollView, Text, View } from "react-native";

import { AiHint, useScreenHint } from "@/components/ai/ai-hint";
import { FilterChip } from "@/components/coach/filter-chip";
import { CATEGORY_SHORT } from "@/components/notifications/labels";
import { NotificationRow } from "@/components/notifications/notification-row";
import { PushPrimerCard } from "@/components/notifications/push-primer-card";
import { headerAction, headerTextAction } from "@/components/header-toolbar";
import { Empty } from "@/components/ui/empty";
import { Rise } from "@/components/ui/rise";
import { ToneGlow } from "@/components/ui/tone-glow";
import { ListScreen, QueryState } from "@/components/ui/screen";
import { useNotificationCategoryOffered } from "@/lib/modules";
import { useToast } from "@/lib/toast";
import { useI18n } from "@/lib/i18n";

const FOLDERS: { value: InboxFolder; labelKey: AcademorixMessageKey }[] = [
  { value: "all", labelKey: "mobile.notifications.inbox.folderAll" },
  { value: "unread", labelKey: "mobile.notifications.inbox.folderUnread" },
  { value: "read", labelKey: "mobile.notifications.inbox.folderRead" },
  { value: "archived", labelKey: "mobile.notifications.inbox.folderArchived" },
];

/** The inbox: folders, category filters, inline safe actions, deep links. */
/** Only the first screenful arrives in order: a row that mounts later, while scrolling, must not fade in. */
function ArrivesFirst({ i, children }: { i: number; children: ReactNode }) {
  return i < 8 ? <Rise index={Math.min(i, 6)}>{children}</Rise> : <>{children}</>;
}

export default function NotificationsInbox() {
  const { t } = useI18n();
  const offered = useNotificationCategoryOffered();
  const [folder, setFolder] = useState<InboxFolder>("all");
  const [category, setCategory] = useState<NotificationCategory | null>(null);
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();
  const q = useNotifications({ folder, ...(category ? { category } : {}), limit: 100 });
  const prefs = useNotificationPreferences();
  const mark = useMarkNotifications();
  const { toast } = useToast();
  const counts = q.data?.counts;
  const folderLabel = (f: (typeof FOLDERS)[number]) =>
    f.value === "unread" && counts?.unread
      ? t("mobile.notifications.inbox.folderUnreadCount", { count: counts.unread })
      : t(f.labelKey);
  const categoryLabel = (c: NotificationCategory) => {
    const unread = counts?.unreadByCategory[c] ?? 0;
    return unread
      ? t("mobile.notifications.inbox.chipCount", { label: t(CATEGORY_SHORT[c]), count: unread })
      : t(CATEGORY_SHORT[c]);
  };
  // iOS: folder + category filters live in the bottom toolbar (row 4.23); Android keeps them inline.
  const bottomToolbar = Platform.OS === "ios";
  const currentFolder = FOLDERS.find((f) => f.value === folder) ?? FOLDERS[0]!;

  const childNames = useMemo(() => {
    const m = new Map<string, string>();
    for (const c of prefs.data?.children ?? []) m.set(c.athleteId, c.name.split(" ")[0] ?? c.name);
    return m;
  }, [prefs.data]);

  // Search filters the loaded page on title and body (already fetched, so no request).
  const items = useMemo(
    () =>
      needle
        ? q.data?.items.filter((n) => `${n.title} ${n.body}`.toLowerCase().includes(needle))
        : q.data?.items,
    [q.data, needle],
  );
  // "Let AI draft this" (plan ai-full-scope §5): at most one row of the inbox shows its hint.
  const hinted = useScreenHint(items ?? []);

  return (
    <>
      <Stack.Screen
        options={{
          title: t("mobile.header.notifications"),
        }}
      />
      {/* Native header search under the large title (row 4.24). */}
      <Stack.SearchBar
        placeholder={t("mobile.notifications.inbox.search")}
        onChangeText={(e) => setQuery(e.nativeEvent.text)}
        onCancelButtonPress={() => setQuery("")}
      />
      <Stack.Toolbar placement="right">
        {headerTextAction({
          text: t("mobile.notifications.inbox.readAll"),
          label: t("mobile.notifications.inbox.markAllRead"),
          hidden: !counts || counts.unread === 0,
          onPress: () => {
            void Haptics.selectionAsync();
            const label = t("mobile.notifications.state.markAllFailed");
            // A failure says what did not happen (the request itself is unchanged).
            mark.mutate(
              { ids: "all", action: "read" },
              {
                onError: (e) =>
                  toastFailure(toast, label, e, { fallback: t("mobile.feedback.wentWrong") }),
              },
            );
          },
        })}
        {headerAction({
          sf: "slider.horizontal.3",
          icon: Settings2,
          label: t("mobile.notifications.inbox.preferences"),
          onPress: () => router.push("/notifications/preferences"),
        })}
      </Stack.Toolbar>
      {bottomToolbar ? (
        <Stack.Toolbar placement="bottom">
          <Stack.Toolbar.Menu
            icon="tray"
            title={t("mobile.notifications.inbox.folder")}
            accessibilityLabel={t("mobile.notifications.inbox.folder")}
          >
            <Stack.Toolbar.Label>{folderLabel(currentFolder)}</Stack.Toolbar.Label>
            {FOLDERS.map((f) => (
              <Stack.Toolbar.MenuAction
                key={f.value}
                isOn={folder === f.value}
                onPress={() => setFolder(f.value)}
              >
                {folderLabel(f)}
              </Stack.Toolbar.MenuAction>
            ))}
          </Stack.Toolbar.Menu>
          <Stack.Toolbar.Spacer />
          <Stack.Toolbar.Menu
            icon="line.3.horizontal.decrease.circle"
            title={t("mobile.notifications.inbox.category")}
            accessibilityLabel={t("mobile.notifications.inbox.category")}
          >
            <Stack.Toolbar.Label>
              {category ? t(CATEGORY_SHORT[category]) : t("mobile.notifications.inbox.everything")}
            </Stack.Toolbar.Label>
            <Stack.Toolbar.MenuAction isOn={category === null} onPress={() => setCategory(null)}>
              {t("mobile.notifications.inbox.everything")}
            </Stack.Toolbar.MenuAction>
            {NOTIFICATION_CATEGORIES.filter(offered).map((c) => (
              <Stack.Toolbar.MenuAction
                key={c}
                isOn={category === c}
                onPress={() => setCategory(c)}
              >
                {categoryLabel(c)}
              </Stack.Toolbar.MenuAction>
            ))}
          </Stack.Toolbar.Menu>
        </Stack.Toolbar>
      ) : null}
      <ListScreen
        data={items}
        keyExtractor={(n) => n.id}
        renderItem={(n, i) => (
          // Rows arrive in order once; a recycled row is already settled (Rise plays on mount only).
          <ArrivesFirst i={i}>
            <NotificationRow
              n={n}
              childName={n.athleteId ? (childNames.get(n.athleteId) ?? null) : null}
            />
            {hinted?.id === n.id && n.ai ? (
              <View className="px-4 pb-3">
                <AiHint hint={n.ai} place="inbox" />
              </View>
            ) : null}
          </ArrivesFirst>
        )}
        onRefresh={() => q.refetch()}
        pending={
          <QueryState query={q} title={t("mobile.queryState.title.notifications")}>
            {() => null}
          </QueryState>
        }
        empty={
          needle ? (
            <Empty compact icon={SearchX} title={t("mobile.notifications.inbox.noMatch")} />
          ) : (
            <Empty
              {...(folder === "archived" ? { icon: Archive } : { illustration: "empty-inbox" })}
              testID="notifications.empty"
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
                  : folder === "unread"
                    ? t("mobile.notifications.state.emptyUnreadBody")
                    : folder === "archived"
                      ? t("mobile.notifications.state.emptyArchivedBody")
                      : t("mobile.notifications.inbox.emptyDefault")
              }
            />
          )
        }
        footer={
          items?.length ? (
            <Text className="px-1 font-body text-xs text-muted">
              {t("mobile.notifications.inbox.longPress")}
            </Text>
          ) : null
        }
        header={
          <View className="gap-4">
            {/* The tone pool behind the top of the body (academy-wide, so the accent). */}
            <View pointerEvents="none" className="absolute -inset-x-4 -top-2">
              <ToneGlow testID="notifications.glow" height={240} />
            </View>
            <PushPrimerCard />
            {bottomToolbar ? null : (
              <>
                <Segment value={folder} onValueChange={(v: string) => setFolder(v as InboxFolder)}>
                  <Segment.Group>
                    <Segment.ScrollView>
                      <Segment.Indicator />
                      {FOLDERS.map((f) => (
                        <Segment.Item key={f.value} value={f.value}>
                          <Segment.Label className="font-body-semibold">
                            {folderLabel(f)}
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
                  {NOTIFICATION_CATEGORIES.filter(offered).map((c) => (
                    <FilterChip
                      key={c}
                      label={categoryLabel(c)}
                      selected={category === c}
                      onPress={() => setCategory(category === c ? null : c)}
                    />
                  ))}
                </ScrollView>
              </>
            )}
          </View>
        }
      />
    </>
  );
}
