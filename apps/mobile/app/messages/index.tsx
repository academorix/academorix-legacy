import type { MessageSearchResult, ThreadSummary } from "@academorix/api";
import { useMessageInbox, useMessageSearch } from "@academorix/api/react";
import { router, Stack } from "expo-router";
import { Input, PressableFeedback, TextField } from "heroui-native";
import { Megaphone, MessagesSquare, Search, ShieldCheck, SquarePen } from "lucide-react-native";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";

import { FilterChip } from "@/components/coach/filter-chip";
import { Empty } from "@/components/ui/empty";
import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { QueryState, Screen } from "@/components/ui/screen";
import { relativeFromNow } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useSignedIn } from "@/lib/session";

/*
 * Messages inbox — every persona. Threads with the academy's staff (families, athletes) or
 * with families (staff). A guardian is always copied on a staff ↔ under-18 thread; the row
 * says so. Staff start threads and (head coaches) team broadcasts from the compose button.
 */
export default function MessagesInbox() {
  const { t: tr } = useI18n();
  const [folder, setFolder] = useState<"all" | "unread">("all");
  const [q, setQ] = useState("");
  const inbox = useMessageInbox({ folder, enabled: q.trim().length < 2 });
  const search = useMessageSearch(q, { enabled: q.trim().length >= 2 });
  const canCompose = inbox.data?.canCompose ?? false;
  const showSearch = q.trim().length >= 2 && !search.isLoading;
  return (
    <>
      <Stack.Screen
        options={{
          headerRight: canCompose
            ? () => (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={tr("mobile.messages.new")}
                  hitSlop={10}
                  onPress={() => router.push("/messages/new")}
                >
                  <Icon as={SquarePen} size={22} />
                </Pressable>
              )
            : undefined,
        }}
      />
      <Screen onRefresh={() => inbox.refetch()}>
        <TextField>
          <Input
            value={q}
            onChangeText={setQ}
            placeholder={tr("mobile.messages.searchPlaceholder")}
            accessibilityLabel={tr("mobile.messages.searchLabel")}
            className="font-body"
          />
        </TextField>
        <View className="flex-row gap-2" accessibilityRole="tablist">
          <FilterChip
            label={tr("mobile.messages.all")}
            selected={folder === "all"}
            onPress={() => setFolder("all")}
          />
          <FilterChip
            label={
              inbox.data?.unread
                ? tr("mobile.messages.unreadCount", { count: inbox.data.unread })
                : tr("mobile.messages.unread")
            }
            selected={folder === "unread"}
            onPress={() => setFolder("unread")}
          />
        </View>
        {/* Search results */}
        {showSearch && search.data?.items.length ? (
          <View className="overflow-hidden rounded-md border border-border bg-surface">
            {search.data.items.map((hit, i) => (
              <HitRow key={`${hit.threadId}-${hit.messageId}`} hit={hit} first={i === 0} />
            ))}
          </View>
        ) : null}
        {showSearch && search.data?.items.length === 0 ? (
          <Empty
            icon={Search}
            title={tr("mobile.messages.noResults")}
            description={tr("mobile.messages.noResultsHint")}
          />
        ) : null}
        {/* Inbox threads (when not searching) */}
        {!showSearch ? (
          <QueryState query={inbox}>
            {(d) =>
              d.threads.length ? (
                <View className="overflow-hidden rounded-md border border-border bg-surface">
                  {d.threads.map((t, i) => (
                    <ThreadRow key={t.id} t={t} first={i === 0} />
                  ))}
                </View>
              ) : (
                <Empty
                  icon={MessagesSquare}
                  title={
                    folder === "unread"
                      ? tr("mobile.messages.caughtUp")
                      : tr("mobile.messages.emptyTitle")
                  }
                  description={
                    d.canCompose
                      ? tr("mobile.messages.emptyCompose")
                      : tr("mobile.messages.emptyReadOnly")
                  }
                />
              )
            }
          </QueryState>
        ) : null}
        <View className="flex-row items-start gap-2 px-1">
          <Icon as={ShieldCheck} size={16} color="muted" />
          <Text className="flex-1 font-body text-xs text-muted">
            {tr("mobile.messages.safeguardingNote")}
          </Text>
        </View>
      </Screen>
    </>
  );
}

function ThreadRow({ t, first }: { t: ThreadSummary; first: boolean }) {
  const { t: tr } = useI18n();
  const { me } = useSignedIn();
  const others = t.members.filter((m) => m.userId !== me.user.id);
  const who =
    t.kind === "broadcast"
      ? (t.audience?.label ?? tr("mobile.messages.teamFallback"))
      : others
          .map((m) => m.name)
          .slice(0, 3)
          .join(", ");
  return (
    <PressableFeedback
      accessibilityRole="button"
      accessibilityLabel={`${t.subject}. ${who}. ${t.unread ? `${tr("mobile.messages.unreadAria", { count: t.unread })}. ` : ""}${t.lastMessage ? tr("mobile.messages.lastFrom", { name: t.lastMessage.senderName, preview: t.lastMessage.preview }) : ""}`}
      onPress={() => router.push(`/messages/${t.id}`)}
      className={`gap-1 px-4 py-3 ${first ? "" : "border-t border-border"}`}
    >
      <View className="flex-row items-center gap-2">
        {t.kind === "broadcast" ? <Icon as={Megaphone} size={14} color="muted" /> : null}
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
