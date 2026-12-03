import { useMessageInbox, useMessageSearch } from "@academorix/api/react";
import { router, Stack } from "expo-router";
import { Button, Skeleton } from "heroui-native";
import { CloudOff, ShieldCheck, SquarePen } from "lucide-react-native";
import { useState } from "react";
import { Platform, Text, View } from "react-native";

import { headerAction } from "@/src/components/header-toolbar/header-toolbar";
import { InboxSummary } from "@/src/components/messages/inbox-summary";
import { useMessageMenu } from "@/src/components/messages/message-menu";
import { useThreadFlags } from "@/src/components/messages/thread-flags";
import { HitRow, ThreadRow } from "@/src/components/messages/thread-row";
import { Empty } from "@/src/components/ui/empty";
import { GlassFab } from "@/src/components/ui/glass-fab";
import { Icon } from "@/src/components/ui/icon";
import { Rise } from "@/src/components/ui/rise";
import { ListScreen, QueryState } from "@/src/components/ui/screen";
import { SegmentedControl } from "@/src/components/ui/segmented-control";
import { useI18n } from "@/src/components/i18n/i18n";
import { threadMatches } from "@/src/functions/thread-search.function";

/*
 * Messages inbox — every persona. Threads with the academy's staff (families, athletes) or
 * with families (staff). A guardian is always copied on a staff ↔ under-18 thread; the row
 * says so. Staff start threads, group and team conversations and (head coaches) team
 * announcements from the compose button. The first rows say when the other side is online.
 */

/** Rows that join their thread's presence room: the first screen of the list, no more. */
const PRESENCE_ROWS = 8;
export default function MessagesInbox() {
  const { t: tr } = useI18n();
  const [folder, setFolder] = useState<"all" | "unread" | "pinned" | "archived">("all");
  const flags = useThreadFlags();
  const menu = useMessageMenu();
  const [query, setQuery] = useState("");
  const inbox = useMessageInbox({ folder });
  // The header search filters loaded threads by subject / member, and (2+ letters) finds messages.
  const search = useMessageSearch(query, { enabled: query.trim().length >= 2 });
  const canCompose = inbox.data?.canCompose ?? false;
  const unreadLabel = inbox.data?.unread
    ? tr("mobile.messages.unreadCount", { count: inbox.data.unread })
    : tr("mobile.messages.unread");
  const folders = [
    { value: "all", label: tr("mobile.messages.all") },
    { value: "unread", label: unreadLabel },
    { value: "pinned", label: tr("mobile.messages.pinnedFolder") },
    { value: "archived", label: tr("mobile.messages.archivedFolder") },
  ] as const;
  const folderLabel = folders.find((f) => f.value === folder)?.label ?? tr("mobile.messages.all");
  // iOS: the folder filter lives in the bottom toolbar (row 4.23); Android keeps the segment.
  const bottomToolbar = Platform.OS === "ios";
  const q = query.trim().toLowerCase();
  const threads = q ? inbox.data?.threads.filter((t) => threadMatches(t, q)) : inbox.data?.threads;
  // The summary line only where there is something to sum up: not while loading, searching or empty.
  const searching = query.trim().length >= 2;
  // The previous query's hits (placeholder data) are never shown under a new query.
  const hits = searching && !search.isPlaceholderData ? (search.data?.items ?? []) : [];
  // A search with no answer yet is not "no matches": show it loading, or failed with a retry
  // (offline, the paused request has no answer either).
  const searchFailed =
    searching &&
    (search.isError ||
      (search.fetchStatus === "paused" && (!search.data || search.isPlaceholderData)));
  const searchPending =
    searching && !searchFailed && (search.isPlaceholderData || search.data === undefined);
  const showSummary = !q && (inbox.data?.threads.length ?? 0) > 0;
  return (
    <>
      {menu.element}
      {/* Native header search (row 4.23); filters the loaded threads by subject or member name. */}
      <Stack.SearchBar
        placeholder={tr("mobile.messages.searchPlaceholder")}
        onChangeText={(e) => setQuery(e.nativeEvent.text)}
        onCancelButtonPress={() => setQuery("")}
      />
      <Stack.Toolbar placement="right">
        {headerAction({
          sf: "square.and.pencil",
          icon: SquarePen,
          label: tr("mobile.messages.new"),
          hidden: !canCompose,
          onPress: () => router.push("/messages/new"),
        })}
      </Stack.Toolbar>
      {bottomToolbar ? (
        <Stack.Toolbar placement="bottom">
          <Stack.Toolbar.Menu
            icon="tray"
            title={tr("mobile.messages.folder")}
            accessibilityLabel={tr("mobile.messages.folder")}
          >
            <Stack.Toolbar.Label>{folderLabel}</Stack.Toolbar.Label>
            {folders.map((f) => (
              <Stack.Toolbar.MenuAction
                key={f.value}
                isOn={folder === f.value}
                onPress={() => setFolder(f.value)}
              >
                {f.label}
              </Stack.Toolbar.MenuAction>
            ))}
          </Stack.Toolbar.Menu>
        </Stack.Toolbar>
      ) : null}
      {/* Android: no bottom accessory, so compose floats on glass (iOS has the tab accessory). */}
      {canCompose && Platform.OS === "android" ? (
        <GlassFab
          icon={SquarePen}
          label={tr("mobile.messages.new")}
          testID="messages-compose-fab"
          onPress={() => router.push("/messages/new")}
        />
      ) : null}
      <ListScreen
        data={threads}
        testID="messages.list"
        keyExtractor={(t) => t.id}
        renderItem={(t, i) => (
          <ThreadRow
            t={t}
            index={i}
            live={i < PRESENCE_ROWS}
            options={flags.options(t)}
            onMenu={() => menu.open(t.subject, flags.options(t))}
          />
        )}
        onRefresh={() => inbox.refetch()}
        pending={
          <QueryState query={inbox} title={tr("mobile.queryState.title.messages")}>
            {() => null}
          </QueryState>
        }
        header={
          showSummary || !bottomToolbar ? (
            <>
              {showSummary ? <InboxSummary unread={inbox.data?.unread ?? 0} /> : null}
              {bottomToolbar ? null : (
                <SegmentedControl
                  testID="messages.folder"
                  label={tr("mobile.messages.folder")}
                  items={folders.map((f) => ({ id: f.value, label: f.label }))}
                  selectedKey={folder}
                  onSelectionChange={setFolder}
                />
              )}
            </>
          ) : undefined
        }
        empty={
          q && (hits.length || searchPending || searchFailed) ? null : q ? (
            <Empty
              illustration="empty-inbox"
              title={tr("mobile.messages.noMatches")}
              description={tr("mobile.messages.noMatchesBody")}
              compact
            />
          ) : (
            <Empty
              illustration="empty-inbox"
              title={
                folder === "unread"
                  ? tr("mobile.messages.caughtUp")
                  : folder === "pinned"
                    ? tr("mobile.messages.nonePinned")
                    : folder === "archived"
                      ? tr("mobile.messages.noneArchived")
                      : tr("mobile.messages.emptyTitle")
              }
              description={
                folder === "pinned"
                  ? tr("mobile.messages.nonePinnedBody")
                  : folder === "archived"
                    ? tr("mobile.messages.noneArchivedBody")
                    : canCompose
                      ? tr("mobile.messages.emptyCompose")
                      : tr("mobile.messages.emptyReadOnly")
              }
              {...(canCompose && folder !== "pinned" && folder !== "archived"
                ? {
                    actionLabel: tr("mobile.messages.new"),
                    onAction: () => router.push("/messages/new"),
                    actionTestID: "messages.empty.compose",
                  }
                : {})}
            />
          )
        }
        footer={
          <View className="gap-4">
            {searchPending ? (
              <View
                testID="messages.search.loading"
                accessible
                accessibilityLabel={tr("mobile.messages.state.searching")}
                className="px-1"
              >
                <Skeleton className="h-5 w-48 rounded-md" />
              </View>
            ) : null}
            {searchFailed ? (
              <View
                testID="messages.search.error"
                accessibilityRole="alert"
                className="flex-row items-center gap-2 px-1"
              >
                <Icon as={CloudOff} size={16} color="muted" />
                <Text className="flex-1 font-body text-sm text-muted">
                  {tr("mobile.messages.state.searchFailed")}
                </Text>
                <Button
                  size="sm"
                  variant="secondary"
                  className="min-h-11"
                  testID="messages.search.retry"
                  accessibilityLabel={tr("mobile.queryState.retry")}
                  onPress={() => void search.refetch()}
                >
                  <Button.Label className="font-body-semibold">
                    {tr("mobile.queryState.retry")}
                  </Button.Label>
                </Button>
              </View>
            ) : null}
            {hits.length ? (
              <Rise index={1} className="gap-2">
                <Text
                  accessibilityRole="header"
                  className="px-1 font-body-semibold text-sm text-muted"
                >
                  {tr("mobile.messages.inMessages")}
                </Text>
                <View className="gap-3">
                  {hits.map((hit) => (
                    <HitRow key={`${hit.threadId}-${hit.messageId}`} hit={hit} />
                  ))}
                </View>
              </Rise>
            ) : null}
            <View className="flex-row items-start gap-2 px-1">
              <Icon as={ShieldCheck} size={16} color="muted" />
              <Text className="flex-1 font-body text-xs text-muted">
                {tr("mobile.messages.safeguardingNote")}
              </Text>
            </View>
          </View>
        }
      />
    </>
  );
}
