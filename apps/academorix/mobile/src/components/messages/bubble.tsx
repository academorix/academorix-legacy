/*
 * A conversation's bubbles (row 2.70; apps/academorix/help/src/internal/standards/ui.md "Message bubbles"). Mine sit on the end
 * side on the secondary surface, theirs on the start side on a bordered surface with the sender's
 * face beside the first of a run. My messages end with ticks and the word (one tick Sent, two
 * Delivered, two in the link colour Read); a message I reported carries a flag and the word. A
 * message typed on this phone and not yet on the server is `QueuedBubble`: a clock and "Waiting to
 * send", or a danger icon, the reason, Discard and Try again.
 *
 * A reply carries the quote the server sent (`replyTo`: who and a short preview) above its words; a
 * message the sender changed says "Edited" in words next to the time (the server keeps the original
 * for safeguarding, so the marker is never hidden); reactions sit under the bubble as small chips
 * with counts (`ReactionRow`).
 *
 * Long press (or the accessibility action) opens the actions the server allowed on that message:
 * react, reply, edit (`canEdit`), "Hide for me" (`canHide`: families only, staff cannot delete) and
 * "Report to the safeguarding lead" (`canReport`). Nothing here decides who may do what.
 */
import type { MessageView, ThreadMemberView } from "@academorix/api";
import { Button } from "heroui-native";
import {
  Check,
  CheckCheck,
  CircleAlert,
  Clock,
  CornerUpLeft,
  Flag,
  Pencil,
} from "lucide-react-native";
import { Pressable, Text, View } from "react-native";

import { MemberFace } from "@/src/components/messages/faces";
import { LinkCard, MessageAttachments } from "@/src/components/messages/attachments";
import { ReactionRow } from "@/src/components/messages/reactions";
import { Icon } from "@/src/components/ui/icon";
import { dayLabel, time } from "@/src/functions/format.function";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { memberText } from "@/src/functions/member-text.function";
import type { AudioModule } from "@/src/functions/voice.function";

const DELIVERY_LABEL = {
  sent: "mobile.messages.delivery.sent",
  delivered: "mobile.messages.delivery.delivered",
  read: "mobile.messages.delivery.read",
} as const;

/** The width kept for a face beside theirs, so a run lines up whether or not a face is drawn. */
const FACE_SLOT = "w-6";

/** "Today", "Yesterday" or the date, between messages of different days. */
export function DayDivider({ sentAt }: { sentAt: string }) {
  return (
    <View className="items-center py-1">
      <Text
        accessibilityRole="header"
        className="rounded-full bg-surface-secondary px-3 py-1 font-body-semibold text-xs text-muted"
        maxFontSizeMultiplier={1.4}
      >
        {dayLabel(sentAt)}
      </Text>
    </View>
  );
}

/** True when two ISO times fall on different calendar days (device time, as the labels are). */
export function isNewDay(prevIso: string | undefined, iso: string): boolean {
  if (!prevIso) return true;
  const a = new Date(prevIso);
  const b = new Date(iso);
  return (
    a.getFullYear() !== b.getFullYear() ||
    a.getMonth() !== b.getMonth() ||
    a.getDate() !== b.getDate()
  );
}

export function Bubble({
  m,
  member,
  showFace,
  audio,
  onLongPress,
  actionable,
  onToggleReaction,
  reactionsDisabled = false,
  reactionsDisabledReason,
}: {
  m: MessageView;
  /** The sender as the thread lists them (for their drawn character); absent = a default one. */
  member: ThreadMemberView | undefined;
  /** First message of a run from this sender: their face stands beside it. */
  showFace: boolean;
  audio: AudioModule | null | undefined;
  onLongPress: () => void;
  /** The menu has at least one action for this message (the screen builds it from the server's flags). */
  actionable: boolean;
  /** Flip the caller's reaction of an emoji; absent where the caller can't react (oversight reading). */
  onToggleReaction?: ((emoji: string, on: boolean) => void) | undefined;
  reactionsDisabled?: boolean;
  reactionsDisabledReason?: string | undefined;
}) {
  const { t: tr } = useI18n();
  const delivery = m.delivery ?? "sent";
  const receipt = m.receiptSummary ?? tr(DELIVERY_LABEL[delivery]);
  const hint = actionable ? tr("mobile.messages.longPressHint") : undefined;
  const sender: ThreadMemberView = member ?? {
    userId: m.sender.userId,
    name: m.sender.name,
    kind: m.sender.kind,
    copied: false,
    detail: "",
  };
  return (
    <View className={`flex-row items-end gap-2 ${m.mine ? "justify-end" : "justify-start"}`}>
      {!m.mine ? (
        <View
          className={FACE_SLOT}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          {showFace ? <MemberFace m={sender} size="xs" /> : null}
        </View>
      ) : null}
      <View className={`max-w-[80%] gap-1.5 ${m.mine ? "items-end" : "items-start"}`}>
        {/* Not one accessible element: the picture, voice and link controls inside stay reachable. */}
        <Pressable
          testID={`messages.bubble.${m.id}`}
          onLongPress={onLongPress}
          delayLongPress={350}
          accessible={false}
          accessibilityRole="none"
          accessibilityLabel={hint}
          className={`gap-1.5 rounded-lg px-3.5 py-2.5 ${m.mine ? "bg-accent-soft" : "border border-border bg-surface"}`}
        >
          <View
            accessible
            accessibilityRole="text"
            accessibilityHint={hint}
            accessibilityLabel={`${m.replyTo ? `${tr("mobile.messages.replyQuoteLabel", { name: m.replyTo.senderName, preview: m.replyTo.preview })}. ` : ""}${tr("mobile.messages.bubbleLabel", { sender: m.mine ? tr("mobile.messages.you") : m.sender.name, time: time(m.sentAt), body: m.body })}${m.attachments.length ? `. ${tr("mobile.messages.attachments", { count: m.attachments.length })}` : ""}${m.edited ? `. ${tr("mobile.messages.edited")}` : ""}${m.mine ? `. ${receipt}` : ""}${m.reportedByMe ? `. ${tr("mobile.messages.reported")}` : ""}`}
            accessibilityActions={hint ? [{ name: "longpress", label: hint }] : undefined}
            onAccessibilityAction={(e) => {
              if (e.nativeEvent.actionName === "longpress") onLongPress();
            }}
            className="gap-1"
          >
            {m.replyTo ? (
              <View
                testID={`messages.quote.${m.id}`}
                className="mb-0.5 flex-row items-start gap-1.5 rounded-md border-s-2 border-accent bg-surface/60 px-2 py-1.5"
              >
                <Icon as={CornerUpLeft} mirror size={12} color="muted" />
                <View className="min-w-0 shrink gap-0.5">
                  <Text numberOfLines={1} className="font-body-semibold text-xs text-muted">
                    {m.replyTo.senderName}
                  </Text>
                  <Text numberOfLines={2} className="font-body text-xs text-muted">
                    {memberText(m.replyTo.preview)}
                  </Text>
                </View>
              </View>
            ) : null}
            {!m.mine ? (
              <Text className="font-body-semibold text-xs text-muted">{m.sender.name}</Text>
            ) : null}
            {m.body ? (
              <Text className="font-body text-base text-foreground">{memberText(m.body)}</Text>
            ) : null}
          </View>
          <MessageAttachments files={m.attachments} audio={audio} />
          {m.links.map((l) => (
            <LinkCard key={l.url} link={l} />
          ))}
          {/* Spoken with the text above; hidden here so it isn't read twice. */}
          <View
            className="flex-row items-center justify-end gap-1"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          >
            {m.reportedByMe ? (
              <>
                <Icon as={Flag} size={12} color="muted" />
                <Text className="font-body text-[11px] text-muted">
                  {tr("mobile.messages.reported")}
                </Text>
              </>
            ) : null}
            {m.edited ? (
              <>
                <Icon as={Pencil} size={11} color="muted" />
                <Text className="font-body text-[11px] text-muted">
                  {tr("mobile.messages.edited")}
                </Text>
              </>
            ) : null}
            <Text className="font-body text-[11px] text-muted">{time(m.sentAt)}</Text>
            {m.mine ? (
              <>
                {/* Sent: one tick. Delivered: two. Read: two, in the link colour, and the word. */}
                <Icon
                  as={delivery === "sent" ? Check : CheckCheck}
                  size={13}
                  color={delivery === "read" ? "link" : "muted"}
                />
                <Text className="font-body text-[11px] text-muted">{receipt}</Text>
              </>
            ) : null}
          </View>
        </Pressable>
        {onToggleReaction ? (
          <ReactionRow
            messageId={m.id}
            reactions={m.reactions}
            onToggle={onToggleReaction}
            disabled={reactionsDisabled}
            disabledReason={reactionsDisabledReason}
          />
        ) : null}
      </View>
    </View>
  );
}

/** A message typed on this phone that the server doesn't have yet. */
export function QueuedBubble({
  id,
  body,
  failed,
  reason,
  onRetry,
  onDiscard,
}: {
  /** The queue entry's key: names this bubble's controls. */
  id: string;
  body: string;
  failed: boolean;
  reason: string | null;
  onRetry: () => void;
  onDiscard: () => void;
}) {
  const { t: tr } = useI18n();
  const state = failed ? tr("mobile.messages.notSent") : tr("mobile.messages.waitingToSend");
  return (
    <View
      testID={`messages.queued.${id}`}
      className="max-w-[80%] gap-1.5 self-end rounded-lg border border-dashed border-border bg-surface-secondary px-3.5 py-2.5"
    >
      <View
        accessible
        accessibilityRole="text"
        accessibilityLabel={`${tr("mobile.messages.you")}: ${body}. ${state}${failed && reason ? `. ${reason}` : ""}`}
        className="gap-1"
      >
        <Text className="font-body text-base text-foreground">{memberText(body)}</Text>
        <View className="flex-row items-center justify-end gap-1">
          <Icon as={failed ? CircleAlert : Clock} size={13} color={failed ? "danger" : "muted"} />
          <Text className={`font-body text-[11px] ${failed ? "text-danger" : "text-muted"}`}>
            {state}
          </Text>
        </View>
        {failed && reason ? <Text className="font-body text-xs text-muted">{reason}</Text> : null}
      </View>
      {failed ? (
        <View className="flex-row justify-end gap-2">
          <Button
            size="sm"
            variant="secondary"
            className="min-h-11"
            testID={`messages.queued.discard.${id}`}
            onPress={() => {
              void Haptics.selectionAsync();
              onDiscard();
            }}
            accessibilityLabel={tr("mobile.messages.discardUnsent")}
          >
            <Button.Label className="font-body-semibold">
              {tr("mobile.messages.discard")}
            </Button.Label>
          </Button>
          <Button
            size="sm"
            variant="secondary"
            className="min-h-11"
            testID={`messages.queued.retry.${id}`}
            onPress={() => {
              void Haptics.selectionAsync();
              onRetry();
            }}
            accessibilityLabel={tr("mobile.messages.tryAgainUnsent")}
          >
            <Button.Label className="font-body-semibold">
              {tr("mobile.messages.tryAgain")}
            </Button.Label>
          </Button>
        </View>
      ) : null}
    </View>
  );
}
