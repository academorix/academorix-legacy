import type { ThreadSummary } from "@academorix/api";
import { useMessageInbox } from "@academorix/api/react";
import { router, Stack } from "expo-router";
import { PressableFeedback } from "heroui-native";
import { Megaphone, MessagesSquare, ShieldCheck, SquarePen } from "lucide-react-native";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";

import { FilterChip } from "@/components/coach/filter-chip";
import { Empty } from "@/components/ui/empty";
import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { QueryState, Screen } from "@/components/ui/screen";
import { relativeFromNow } from "@/lib/format";
import { useSignedIn } from "@/lib/session";

/*
 * Messages inbox — every persona. Threads with the academy's staff (families, athletes) or
 * with families (staff). A guardian is always copied on a staff ↔ under-18 thread; the row
 * says so. Staff start threads and (head coaches) team broadcasts from the compose button.
 */
export default function MessagesInbox() {
  const [folder, setFolder] = useState<"all" | "unread">("all");
  const inbox = useMessageInbox({ folder });
  const canCompose = inbox.data?.canCompose ?? false;
  return (
    <>
      <Stack.Screen
        options={{
          headerRight: canCompose
            ? () => (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="New message"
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
        <View className="flex-row gap-2" accessibilityRole="tablist">
          <FilterChip label="All" selected={folder === "all"} onPress={() => setFolder("all")} />
          <FilterChip
            label={`Unread${inbox.data?.unread ? ` (${inbox.data.unread})` : ""}`}
            selected={folder === "unread"}
            onPress={() => setFolder("unread")}
          />
        </View>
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
                title={folder === "unread" ? "You're all caught up" : "No messages yet"}
                description={
                  d.canCompose
                    ? "Start a conversation with the compose button."
                    : "Messages from the academy will show up here."
                }
              />
            )
          }
        </QueryState>
        <View className="flex-row items-start gap-2 px-1">
          <Icon as={ShieldCheck} size={16} color="muted" />
          <Text className="flex-1 font-body text-xs text-muted">
            Messages are kept for safeguarding and can't be deleted by staff. A guardian is always
            copied when staff message an athlete under 18.
          </Text>
        </View>
      </Screen>
    </>
  );
}

function ThreadRow({ t, first }: { t: ThreadSummary; first: boolean }) {
  const { me } = useSignedIn();
  const others = t.members.filter((m) => m.userId !== me.user.id);
  const who =
    t.kind === "broadcast"
      ? (t.audience?.label ?? "Team")
      : others
          .map((m) => m.name)
          .slice(0, 3)
          .join(", ");
  return (
    <PressableFeedback
      accessibilityRole="button"
      accessibilityLabel={`${t.subject}. ${who}. ${t.unread ? `${t.unread} unread. ` : ""}${t.lastMessage ? `Last message from ${t.lastMessage.senderName}: ${t.lastMessage.preview}` : ""}`}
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
          <Text className="font-body-semibold">{t.lastMessage.senderName.split(" ")[0]}: </Text>
          {t.lastMessage.preview}
        </Text>
      ) : null}
      <View className="flex-row flex-wrap gap-1.5">
        {t.unread ? <Pill label={`${t.unread} new`} tone="accent" icon={null} /> : null}
        {t.members.some((m) => m.copied) ? (
          <Pill label="Guardian copied" tone="info" icon={ShieldCheck} />
        ) : null}
      </View>
    </PressableFeedback>
  );
}
