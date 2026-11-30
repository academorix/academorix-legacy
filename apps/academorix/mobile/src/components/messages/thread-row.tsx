/*
 * The inbox's rows (map: MobileCommsMessages frames 1, 8 to 10, 12 to 14). A conversation is a
 * `StripeRow`: face or faces first, then the subject, who it is with, the newest message as the
 * server wrote its preview (never rebuilt here: no child's name or detail is added to it), and the
 * words that matter (new, online, group, muted, guardian copied). The count of new messages is a
 * filled badge with the number; the row also says it in words to a screen reader.
 *
 * A search hit (a message found inside a conversation) is a quieter `StripeRow` without the stripe.
 */
import type { MessageSearchResult, ThreadSummary } from "@academorix/api";
import { useThreadPresence } from "@academorix/api/react";
import { Archive, BellOff, CircleDot, Pin, ShieldCheck, Users } from "lucide-react-native";
import { Text, View } from "react-native";
import { router } from "expo-router";

import { ThreadFaces } from "@/src/components/messages/faces";
import type { MessageMenuOption } from "@/src/components/messages/message-menu";
import { Pill } from "@/src/components/ui/pill";
import { Rise } from "@/src/components/ui/rise";
import { StripeRow } from "@/src/components/ui/stripe-row";
import { relativeFromNow } from "@/src/functions/format.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { memberText } from "@/src/functions/member-text.function";
import { useSignedIn } from "@/src/components/session/session";

/** Rows that arrive in order on first paint: the first screenful, no more. */
const RISE_ROWS = 6;

/** The number of new messages: filled, with the figure itself (never colour alone). */
export function UnreadBadge({ count }: { count: number }) {
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      className="h-6 min-w-6 items-center justify-center rounded-full bg-accent px-2"
    >
      <Text
        className="font-body-bold text-xs text-accent-foreground"
        style={{ fontVariant: ["tabular-nums"] }}
        maxFontSizeMultiplier={1.2}
      >
        {String(count)}
      </Text>
    </View>
  );
}

export function ThreadRow({
  t,
  index,
  live,
  options = [],
  onMenu,
}: {
  t: ThreadSummary;
  index: number;
  /** Join the thread's presence room (the first screen of the list only). */
  live: boolean;
  /** Pin / archive for this row (the server's own flags decide which; none on an oversight read). */
  options?: readonly MessageMenuOption[];
  /** Long press: open the screen's menu for this row. */
  onMenu?: () => void;
}) {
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
    t.kind === "broadcast"
      ? tr("mobile.messages.teamAnnouncement")
      : t.kind === "group"
        ? tr("mobile.messages.groupBadge")
        : t.kind === "team"
          ? tr("mobile.messages.teamBadge")
          : null;
  const copied = t.members.some((m) => m.copied);
  const label = `${t.subject}. ${kindLabel ? `${kindLabel}. ` : ""}${who}. ${online ? `${tr("mobile.messages.online")}. ` : ""}${t.pinned ? `${tr("mobile.messages.pinned")}. ` : ""}${t.archived ? `${tr("mobile.messages.archivedBadge")}. ` : ""}${t.unread ? `${tr("mobile.messages.unreadAria", { count: t.unread })}. ` : ""}${t.lastMessage ? tr("mobile.messages.lastFrom", { name: t.lastMessage.senderName, preview: t.lastMessage.preview }) : ""}`;
  const row = (
    <StripeRow
      testID={`messages.row.${t.id}`}
      title={memberText(t.subject)}
      subtitle={who}
      leading={<ThreadFaces t={t} meId={me.user.id} />}
      trailing={
        <View className="items-end gap-1.5">
          {t.lastMessage ? (
            <Text className="font-body text-xs text-muted" maxFontSizeMultiplier={1.4}>
              {relativeFromNow(t.lastMessage.sentAt)}
            </Text>
          ) : null}
          {t.unread ? <UnreadBadge count={t.unread} /> : null}
        </View>
      }
      accessibilityLabel={label}
      accessibilityHint={tr("mobile.messages.rowHint")}
      onPress={() => router.push(`/messages/${t.id}`)}
      {...(onMenu && options.length
        ? {
            pressableProps: {
              onLongPress: onMenu,
              accessibilityActions: options.map((o) => ({ name: o.key, label: o.label })),
              onAccessibilityAction: (e) =>
                options.find((o) => o.key === e.nativeEvent.actionName)?.run(),
            },
          }
        : {})}
    >
      {t.lastMessage ? (
        <Text
          numberOfLines={2}
          className={`font-body text-sm ${t.unread ? "text-foreground" : "text-muted"}`}
        >
          <Text className="font-body-semibold">
            {tr("mobile.messages.senderPrefix", {
              name: t.lastMessage.senderName.split(" ")[0] ?? "",
            })}
          </Text>
          {memberText(t.lastMessage.preview)}
        </Text>
      ) : null}
      {online || kindLabel || t.muted || copied || t.pinned || t.archived ? (
        <View className="flex-row flex-wrap gap-1.5">
          {t.pinned ? (
            <Pill label={tr("mobile.messages.pinned")} tone="neutral" icon={Pin} rowHeight />
          ) : null}
          {t.archived ? (
            <Pill
              label={tr("mobile.messages.archivedBadge")}
              tone="neutral"
              icon={Archive}
              rowHeight
            />
          ) : null}
          {online ? (
            <Pill label={tr("mobile.messages.online")} tone="success" icon={CircleDot} rowHeight />
          ) : null}
          {kindLabel ? <Pill label={kindLabel} tone="neutral" icon={Users} rowHeight /> : null}
          {t.muted ? (
            <Pill
              label={tr("mobile.messages.mutedBadge")}
              tone="neutral"
              icon={BellOff}
              rowHeight
            />
          ) : null}
          {copied ? (
            <Pill
              label={tr("mobile.messages.guardianCopied")}
              tone="info"
              icon={ShieldCheck}
              rowHeight
            />
          ) : null}
        </View>
      ) : null}
    </StripeRow>
  );
  return index < RISE_ROWS ? <Rise index={index}>{row}</Rise> : row;
}

/** A message found by the search: its conversation, who wrote it, the snippet and when. */
export function HitRow({ hit }: { hit: MessageSearchResult }) {
  const { t: tr } = useI18n();
  return (
    <StripeRow
      testID={`messages.hit.${hit.messageId}`}
      stripe={false}
      title={hit.subject}
      subtitle={`${tr("mobile.messages.senderPrefix", { name: hit.senderName })}${memberText(hit.snippet)}`}
      subtitleLines={2}
      trailing={
        <Text className="font-body text-xs text-muted" maxFontSizeMultiplier={1.4}>
          {relativeFromNow(hit.sentAt)}
        </Text>
      }
      accessibilityLabel={tr("mobile.messages.searchHit", {
        sender: hit.senderName,
        snippet: hit.snippet,
      })}
      onPress={() => router.push(`/messages/${hit.threadId}`)}
    />
  );
}
