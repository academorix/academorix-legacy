import type { MessageSearchResult, ThreadSummary } from "@academorix/api";
import { useMessageInbox, useMessageSearch, useThreadPresence } from "@academorix/api/react";
import { router, Stack } from "expo-router";
import { PressableFeedback } from "heroui-native";
import { Segment } from "heroui-native-pro";
import {
  BellOff,
  CircleDot,
  Megaphone,
  MessagesSquare,
  ShieldCheck,
  SquarePen,
  Users,
} from "lucide-react-native";
import { useState } from "react";
import { Platform, Text, View } from "react-native";

import { headerAction } from "@/components/header-toolbar";
import { GlassFab } from "@/components/ui/glass-fab";
import { Empty } from "@/components/ui/empty";
import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { ListScreen, QueryState } from "@/components/ui/screen";
import { relativeFromNow } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { threadMatches } from "@/lib/thread-search";
import { useSignedIn } from "@/lib/session";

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
  const [folder, setFolder] = useState<"all" | "unread">("all");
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
  ] as const;
  // iOS: the folder filter lives in the bottom toolbar (row 4.23); Android keeps the Pro Segment.
  const bottomToolbar = Platform.OS === "ios";
  const q = query.trim().toLowerCase();
  const threads = q ? inbox.data?.threads.filter((t) => threadMatches(t, q)) : inbox.data?.threads;
  return (
    <>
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
            <Stack.Toolbar.Label>
              {folder === "unread" ? unreadLabel : tr("mobile.messages.all")}
            </Stack.Toolbar.Label>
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
        grouped
        keyExtractor={(t) => t.id}
        renderItem={(t, i) => <ThreadRow t={t} first={i === 0} live={i < PRESENCE_ROWS} />}
        onRefresh={() => inbox.refetch()}
        pending={<QueryState query={inbox}>{() => null}</QueryState>}
        header={
          bottomToolbar ? undefined : (
            <Segment value={folder} onValueChange={(v: string) => setFolder(v as "all" | "unread")}>
              <Segment.Group>
                <Segment.Indicator />
                {folders.map((f) => (
                  <Segment.Item key={f.value} value={f.value}>
                    <Segment.Label className="font-body-semibold">{f.label}</Segment.Label>
                  </Segment.Item>
                ))}
              </Segment.Group>
            </Segment>
          )
        }
        empty={
          <Empty
            icon={MessagesSquare}
            title={
              folder === "unread"
                ? tr("mobile.messages.caughtUp")
                : tr("mobile.messages.emptyTitle")
            }
            description={
              canCompose ? tr("mobile.messages.emptyCompose") : tr("mobile.messages.emptyReadOnly")
            }
          />
        }
        footer={
          <View className="gap-4">
            {query.trim().length >= 2 && search.data?.items.length ? (
              <View className="gap-2">
                <Text className="px-1 font-body-semibold text-sm text-muted">
                  {tr("mobile.messages.inMessages")}
                </Text>
                <View className="overflow-hidden rounded-md border border-border bg-surface">
                  {search.data.items.map((hit, i) => (
                    <HitRow key={`${hit.threadId}-${hit.messageId}`} hit={hit} first={i === 0} />
                  ))}
                </View>
              </View>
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

function ThreadRow({ t, first, live }: { t: ThreadSummary; first: boolean; live: boolean }) {
  const { t: tr } = useI18n();
  const { me } = useSignedIn();
  // An announcement has no "other side" to be online: its replies go privately.
  const presence = useThreadPresence(t.id, live && t.kind !== "broadcast");
  const online = presence.online.length > 0;
  const others = t.members.filter((m) => m.userId !== me.user.id);
  const who =
    t.kind === "broadcast" || t.kind === "team"
      ? (t.audience?.label ?? tr("mobile.messages.teamFallback"))
      : others
          .map((m) => m.name)
          .slice(0, 3)
          .join(", ");
  const kindLabel =
    t.kind === "group"
      ? tr("mobile.messages.groupBadge")
      : t.kind === "team"
        ? tr("mobile.messages.teamBadge")
        : null;
  return (
    <PressableFeedback
      accessibilityRole="button"
      accessibilityLabel={`${t.subject}. ${kindLabel ? `${kindLabel}. ` : ""}${who}. ${online ? `${tr("mobile.messages.online")}. ` : ""}${t.unread ? `${tr("mobile.messages.unreadAria", { count: t.unread })}. ` : ""}${t.lastMessage ? tr("mobile.messages.lastFrom", { name: t.lastMessage.senderName, preview: t.lastMessage.preview }) : ""}`}
      onPress={() => router.push(`/messages/${t.id}`)}
      className={`gap-1 px-4 py-3 ${first ? "" : "border-t border-border"}`}
    >
      <View className="flex-row items-center gap-2">
        {t.kind === "broadcast" ? <Icon as={Megaphone} size={14} color="muted" /> : null}
        {kindLabel ? <Icon as={Users} size={14} color="muted" /> : null}
        <Text
          numberOfLines={1}
          className={`flex-1 text-base text-foreground ${t.unread ? "font-body-bold" : "font-body-semibold"}`}
        >
          {t.subject}
        </Text>
        {t.lastMessage ? (
          <Text className="font-body text-xs text-muted">
            {relativeFromNow(t.lastMessage.sentAt)}
          </Text>
        ) : null}
      </View>
      <Text numberOfLines={1} className="font-body text-sm text-muted">
        {who}
      </Text>
      {t.lastMessage ? (
        <Text numberOfLines={2} className="font-body text-sm text-foreground">
          <Text className="font-body-semibold">
            {tr("mobile.messages.senderPrefix", {
              name: t.lastMessage.senderName.split(" ")[0] ?? "",
            })}
          </Text>
          {t.lastMessage.preview}
        </Text>
      ) : null}
      <View className="flex-row flex-wrap gap-1.5">
        {t.unread ? (
          <Pill
            label={tr("mobile.messages.newCount", { count: t.unread })}
            tone="accent"
            icon={null}
          />
        ) : null}
        {online ? (
          <Pill label={tr("mobile.messages.online")} tone="success" icon={CircleDot} />
        ) : null}
        {kindLabel ? <Pill label={kindLabel} tone="neutral" icon={Users} /> : null}
        {t.muted ? (
          <Pill label={tr("mobile.messages.mutedBadge")} tone="neutral" icon={BellOff} />
        ) : null}
        {t.members.some((m) => m.copied) ? (
          <Pill label={tr("mobile.messages.guardianCopied")} tone="info" icon={ShieldCheck} />
        ) : null}
      </View>
    </PressableFeedback>
  );
}

function HitRow({ hit, first }: { hit: MessageSearchResult; first: boolean }) {
  const { t: tr } = useI18n();
  return (
    <PressableFeedback
      accessibilityRole="button"
      accessibilityLabel={tr("mobile.messages.searchHit", {
        sender: hit.senderName,
        snippet: hit.snippet,
      })}
      onPress={() => router.push(`/messages/${hit.threadId}`)}
      className={`gap-1 px-4 py-3 ${first ? "" : "border-t border-border"}`}
    >
      <Text numberOfLines={1} className="font-body-semibold text-sm text-foreground">
        {hit.subject}
      </Text>
      <Text numberOfLines={1} className="font-body text-xs text-muted">
        {tr("mobile.messages.senderPrefix", { name: hit.senderName })}
        {hit.snippet}
      </Text>
      <Text className="font-body text-xs text-muted">{relativeFromNow(hit.sentAt)}</Text>
    </PressableFeedback>
  );
}
