import type { MessageView, ThreadDetail, ThreadMemberView } from "@academorix/api";
import {
  useHideMessage,
  useMessageThread,
  useMuteThread,
  useReplyPrivately,
  useReportMessage,
  useSendMessage,
  useThreadPresence,
  useThreadTyping,
} from "@academorix/api/react";
import {
  formatDuration,
  isVoiceNote,
  MAX_MESSAGE_LENGTH,
  type FileDraft,
  type Id,
} from "@academorix/domain";
import * as Haptics from "@/lib/haptics";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { Button, TextArea, TextField } from "heroui-native";
import {
  Bell,
  BellOff,
  Check,
  CheckCheck,
  CircleAlert,
  CircleDot,
  Clock,
  Flag,
  Mic,
  Paperclip,
  Send,
  ShieldCheck,
} from "lucide-react-native";
import { useRef, useState } from "react";

import { useToast } from "@/lib/toast";
import { useI18n } from "@/lib/i18n";
import { activeMention, applyMention, collectMentions } from "@/lib/mentions";
import { ActionSheetIOS, Alert, Platform, Pressable, ScrollView, Text, View } from "react-native";
import { KeyboardStickyView, useKeyboardState } from "react-native-keyboard-controller";

import { ThreadAiActions } from "@/components/ai/thread-ai-actions";
import { pickFile } from "@/components/care/pick-file";
import { headerAction } from "@/components/header-toolbar";
import { FormatBar, useTextFormat } from "@/components/keyboard-format-bar";
import { LinkCard, MessageAttachments } from "@/components/messages/attachments";
import { VoiceRecorder } from "@/components/messages/voice";
import { errorText } from "@/components/safety/labels";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { Icon } from "@/components/ui/icon";
import { QueryState } from "@/components/ui/screen";
import { time } from "@/lib/format";
import { useQueue, useQueuedMessages } from "@/lib/queue-runtime";
import { useSession } from "@/lib/session";
import { verticalScrollProps } from "@/lib/scroll";
import { discardRecording, useAudio, type AudioModule } from "@/lib/voice";

/*
 * A conversation. Bubbles (mine on the end side) with sent / delivered / read on my messages,
 * pictures, voice messages and link previews, and a long-press menu: "Hide for me" (families
 * only — staff can't delete) and "Report to the safeguarding lead" (raises a concern, you get
 * a receipt). Broadcasts show "Reply privately" instead of a composer; a group or team
 * conversation is written to like any other (every member sees every reply).
 *
 * A text message goes through the offline queue (row 2.70): it shows at once as "Waiting to
 * send", is sent with one Idempotency-Key however many times it is retried, and turns into
 * "Not sent" with the reason when the server refuses it. Attachments, voice messages and
 * private replies need a connection.
 */

const DELIVERY_LABEL = {
  sent: "mobile.messages.delivery.sent",
  delivered: "mobile.messages.delivery.delivered",
  read: "mobile.messages.delivery.read",
} as const;

/** The server's own bound on mentions per message. */
const MAX_MENTIONS = 20;
export default function ThreadScreen() {
  const { id } = useLocalSearchParams<{ id: Id<"thread"> }>();
  const { t: tr } = useI18n();
  const thread = useMessageThread(id);
  const muteMenu = useMuteMenu(thread.data);
  return (
    <>
      <Stack.Screen options={{ title: thread.data?.subject ?? "" }} />
      <Stack.Toolbar placement="right">
        {headerAction({
          sf: thread.data?.muted ? "bell.slash" : "bell",
          icon: thread.data?.muted ? BellOff : Bell,
          label: tr(thread.data?.muted ? "mobile.messages.unmute" : "mobile.messages.mute"),
          hidden: !thread.data?.canMute,
          onPress: muteMenu,
        })}
      </Stack.Toolbar>
      <QueryState query={thread}>{(t) => <Conversation t={t} />}</QueryState>
    </>
  );
}

/** Header bell: mute push for 8 h / a week / until turned back on, or unmute. */
function useMuteMenu(t: ThreadDetail | undefined) {
  const { t: tr } = useI18n();
  const { toast } = useToast();
  const mute = useMuteThread();
  return () => {
    if (!t) return;
    const run = (until: "8h" | "1w" | "forever" | "off") =>
      void mute
        .mutateAsync({ threadId: t.id, until })
        .then((r) => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          toast.show(
            r.muted
              ? {
                  label: tr("mobile.messages.muted"),
                  description: tr("mobile.messages.mutedDescription"),
                }
              : { label: tr("mobile.messages.unmuted") },
          );
        })
        .catch((e: unknown) => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
          toast.show({
            variant: "danger",
            label: tr("mobile.messages.muteFailed"),
            description: errorText(tr, e),
          });
        });
    if (t.muted) return run("off");
    const options = [
      { until: "8h" as const, label: tr("mobile.messages.mute8h") },
      { until: "1w" as const, label: tr("mobile.messages.mute1w") },
      { until: "forever" as const, label: tr("mobile.messages.muteForever") },
    ];
    if (Platform.OS === "ios")
      ActionSheetIOS.showActionSheetWithOptions(
        {
          title: tr("mobile.messages.mute"),
          options: [...options.map((o) => o.label), tr("mobile.messages.cancel")],
          cancelButtonIndex: options.length,
        },
        (i) => (i < options.length ? run(options[i]!.until) : undefined),
      );
    else
      Alert.alert(tr("mobile.messages.mute"), undefined, [
        ...options.map((o) => ({ text: o.label, onPress: () => run(o.until) })),
        { text: tr("mobile.messages.cancel"), style: "cancel" as const },
      ]);
  };
}

function Conversation({ t }: { t: ThreadDetail }) {
  const { t: tr } = useI18n();
  const { toast } = useToast();
  const { persona } = useSession();
  const send = useSendMessage();
  const reply = useReplyPrivately();
  const hide = useHideMessage();
  const report = useReportMessage();
  const [body, setBody] = useState("");
  const [files, setFiles] = useState<FileDraft[]>([]);
  const [reporting, setReporting] = useState<MessageView | null>(null);
  const [note, setNote] = useState("");
  const [cursor, setCursor] = useState(0);
  const keyboardUp = useKeyboardState((s) => s.isVisible);
  const { ref: inputRef, apply: applyFormat, inputProps } = useTextFormat(body, setBody, setCursor);
  const [recording, setRecording] = useState(false);
  const [queueing, setQueueing] = useState(false);
  const queue = useQueue();
  const queued = useQueuedMessages(t.id);
  const audio = useAudio();
  const presence = useThreadPresence(t.id);
  const privateReply = t.canReplyPrivately;
  const canWrite = t.postBlocked === null || privateReply;
  const pending = send.isPending || reply.isPending || queueing;
  const onlineNames = t.members
    .filter((m) => presence.online.includes(m.userId))
    .map((m) => m.name);

  // Typing indicator
  const { typingNames, setTyping } = useThreadTyping(t.id);
  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  /** A text message: saved on this phone first, then sent (now, or when the connection is back). */
  const sendQueued = async (text: string, mentions: Id<"user">[]) => {
    await queue.enqueue({ kind: "message.send", threadId: t.id, body: text, mentions });
    setBody("");
    setTyping(false);
    await queue.flush();
    // A flush already under way took its list before this message was added: run one more.
    if (queue.queue?.pending("message.send").some((e) => e.attempts === 0)) await queue.flush();
    const mine = (queue.queue?.entries() ?? []).filter(
      (e) => e.payload.kind === "message.send" && e.payload.threadId === t.id,
    );
    if (mine.some((e) => e.state === "conflict"))
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    else if (mine.length) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      toast.show({
        label: tr("mobile.sync.savedOffline"),
        description: tr("mobile.messages.sendsWhenOnline"),
      });
    } else void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  };

  const submit = async () => {
    const text = body.trim();
    if (!text && files.length === 0) return;
    if (text.length > MAX_MESSAGE_LENGTH) {
      toast.show({
        variant: "warning",
        label: tr("mobile.messages.notSent"),
        description: tr("mobile.messages.tooLong", { max: MAX_MESSAGE_LENGTH }),
      });
      return;
    }
    try {
      // Collect @mentions from body
      const mentions = collectMentions(body, t.members).slice(0, MAX_MENTIONS) as Id<"user">[];
      if (privateReply) {
        const r = await reply.mutateAsync({ threadId: t.id, body });
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        router.replace(`/messages/${r.id}`);
      } else if (files.length > 0) {
        await send.mutateAsync({ threadId: t.id, body, attachments: files, mentions });
        // A sent voice message leaves this phone; the academy's copy is the record.
        for (const f of files) if (isVoiceNote(f)) discardRecording(f.url);
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      } else {
        setQueueing(true);
        await sendQueued(text, mentions);
        return;
      }
      setBody("");
      setFiles([]);
      setTyping(false);
    } catch (e) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      toast.show({
        variant: "danger",
        label: tr("mobile.messages.notSent"),
        description: errorText(tr, e),
      });
    } finally {
      setQueueing(false);
    }
  };

  /** A finished recording is sent at once; if that fails it stays in the composer to retry. */
  const sendVoice = async (draft: FileDraft) => {
    setRecording(false);
    try {
      await send.mutateAsync({ threadId: t.id, body: "", attachments: [draft] });
      discardRecording(draft.url);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (e) {
      setFiles((xs) => [...xs, draft]);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      toast.show({
        variant: "danger",
        label: tr("mobile.messages.notSent"),
        description: errorText(tr, e),
      });
    }
  };

  const startRecording = () => {
    // Still loading the audio module: the button does nothing for that instant.
    if (audio === undefined) return;
    if (audio === null) {
      toast.show({
        variant: "warning",
        label: tr("mobile.messages.voice.cantRecord"),
        description: tr("mobile.messages.voice.unavailable"),
      });
      return;
    }
    setRecording(true);
  };

  const removeFile = (index: number) =>
    setFiles((xs) => {
      const f = xs[index];
      if (f && isVoiceNote(f)) discardRecording(f.url);
      return xs.filter((_, j) => j !== index);
    });

  const attach = async () => {
    try {
      const f = await pickFile();
      if (f) setFiles((xs) => [...xs, f]);
    } catch (e) {
      toast.show({
        variant: "warning",
        label: tr("mobile.messages.cantAttach"),
        description: errorText(tr, e),
      });
    }
  };

  const handleBodyChange = (text: string) => {
    setBody(text);
    // Throttle typing indicator: 2s
    if (!typingTimerRef.current) {
      setTyping(true);
      typingTimerRef.current = setTimeout(() => {
        typingTimerRef.current = null;
      }, 2000);
    }
  };

  const handleBlur = () => {
    setTyping(false);
    if (typingTimerRef.current) {
      clearTimeout(typingTimerRef.current);
      typingTimerRef.current = null;
    }
  };

  const handleMention = (member: ThreadMemberView) => {
    const result = applyMention(body, cursor, member);
    setBody(result.text);
    setCursor(result.cursor);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    inputRef.current?.focus();
  };

  // Active mention suggestion
  const active = activeMention(body, cursor);
  const mentionMembers = active
    ? t.members.filter((m) => m.name.toLowerCase().includes(active.token.toLowerCase()))
    : [];
  const showMentions = mentionMembers.length > 0 && canWrite && !privateReply;

  const menu = (m: MessageView) => {
    const options: { kind: "hide" | "report"; label: string }[] = [
      ...(m.canHide ? [{ kind: "hide" as const, label: tr("mobile.messages.hideForMe") }] : []),
      ...(m.canReport && !m.reportedByMe
        ? [{ kind: "report" as const, label: tr("mobile.messages.reportToLead") }]
        : []),
    ];
    if (!options.length) return;
    const pick = (kind: "hide" | "report") => {
      if (kind === "hide")
        void hide
          .mutateAsync({ messageId: m.id })
          .then(() => {
            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            toast.show({
              label: tr("mobile.messages.hidden"),
              description: tr("mobile.messages.hiddenDescription"),
            });
          })
          .catch((e: unknown) => {
            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
            toast.show({
              variant: "danger",
              label: tr("mobile.messages.hideFailed"),
              description: errorText(tr, e),
            });
          });
      else setReporting(m);
    };
    if (Platform.OS === "ios")
      ActionSheetIOS.showActionSheetWithOptions(
        {
          options: [...options.map((o) => o.label), tr("mobile.messages.cancel")],
          cancelButtonIndex: options.length,
          destructiveButtonIndex: options.findIndex((o) => o.kind === "report"),
        },
        (i) => (i < options.length ? pick(options[i]!.kind) : undefined),
      );
    else
      Alert.alert(tr("mobile.messages.message"), undefined, [
        ...options.map((o) => ({ text: o.label, onPress: () => pick(o.kind) })),
        { text: tr("mobile.messages.cancel"), style: "cancel" as const },
      ]);
  };

  const submitReport = async () => {
    if (!reporting) return;
    try {
      const r = await report.mutateAsync({ messageId: reporting.id, note });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast.show({ label: tr("mobile.messages.reported"), description: r.message });
      setReporting(null);
      setNote("");
    } catch (e) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      toast.show({
        variant: "danger",
        label: tr("mobile.messages.notReported"),
        description: errorText(tr, e),
      });
    }
  };

  return (
    <View className="flex-1 bg-background">
      <ScrollView
        {...verticalScrollProps()}
        automaticallyAdjustKeyboardInsets
        contentInsetAdjustmentBehavior="automatic"
        contentContainerClassName="gap-3 px-4 pb-6 pt-2"
      >
        <Text className="px-1 font-body text-sm text-muted">
          {t.members.map((m) => m.name).join(" · ")}
        </Text>
        {/* Who has the conversation open right now (the thread's presence room): in words. */}
        {onlineNames.length ? (
          <View className="flex-row items-center gap-1.5 px-1" accessibilityLiveRegion="polite">
            <Icon as={CircleDot} size={12} color="success" />
            <Text className="flex-1 font-body text-xs text-muted">
              {tr("mobile.messages.onlineNow", { names: onlineNames.join(", ") })}
            </Text>
          </View>
        ) : null}
        {t.notice ? (
          <View className="flex-row items-start gap-2 rounded-md bg-surface-secondary p-3">
            <Icon as={ShieldCheck} size={16} color="muted" />
            <Text className="flex-1 font-body text-sm text-foreground">{t.notice}</Text>
          </View>
        ) : null}
        {/* Academorix AI, family only: summarise / translate open the sheet. */}
        {persona === "family" && t.messages.length ? (
          <ThreadAiActions threadId={t.id} subject={t.subject} />
        ) : null}
        {t.messages.map((m) => (
          <Bubble key={m.id} m={m} audio={audio} onLongPress={() => menu(m)} />
        ))}
        {/* Typed here and not on the server yet: waiting to send, or refused. */}
        {queued.map((e) =>
          e.payload.kind === "message.send" ? (
            <QueuedBubble
              key={e.key}
              body={e.payload.body}
              failed={e.state === "conflict"}
              reason={e.conflict?.message ?? null}
              onRetry={() => void queue.retry(e.key).then(() => queue.flush())}
              onDiscard={() => void queue.discard(e.key)}
            />
          ) : null,
        )}
      </ScrollView>

      {reporting ? (
        <View className="gap-3 border-t border-border bg-surface px-4 pb-8 pt-4">
          <Text className="font-body-semibold text-base text-foreground">
            {tr("mobile.messages.reportTitle")}
          </Text>
          <Text className="font-body text-sm text-muted">{tr("mobile.messages.reportBody")}</Text>
          <TextField>
            <TextArea
              value={note}
              onChangeText={setNote}
              placeholder={tr("mobile.messages.reportNotePlaceholder")}
              accessibilityLabel={tr("mobile.messages.reportNoteLabel")}
              numberOfLines={3}
              className="font-body"
            />
          </TextField>
          <View className="flex-row gap-3">
            <Button variant="secondary" className="flex-1" onPress={() => setReporting(null)}>
              <Button.Label>{tr("mobile.messages.cancel")}</Button.Label>
            </Button>
            <Button
              variant="danger"
              className="flex-1"
              isDisabled={report.isPending}
              onPress={() => void submitReport()}
            >
              {report.isPending ? <ButtonSpinner /> : null}
              <Button.Label className="font-body-semibold">
                {tr("mobile.messages.report")}
              </Button.Label>
            </Button>
          </View>
        </View>
      ) : canWrite ? (
        <KeyboardStickyView>
          <View className="gap-2 border-t border-border bg-background px-4 pb-8 pt-3">
            {keyboardUp ? <FormatBar mention onAction={applyFormat} /> : null}
            {/* Typing indicator */}
            {typingNames.length > 0 ? (
              <Text className="font-body text-xs text-muted" accessibilityLiveRegion="polite">
                {tr("mobile.messages.typing", {
                  names: typingNames.join(", "),
                })}
              </Text>
            ) : null}
            {/* @mention suggestions strip */}
            {showMentions ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                contentContainerClassName="gap-2 pb-2"
              >
                {mentionMembers.map((m) => (
                  <Pressable
                    key={m.userId}
                    accessibilityRole="button"
                    accessibilityLabel={tr("mobile.messages.mentionSuggestion", { name: m.name })}
                    onPress={() => handleMention(m)}
                    className="rounded-full bg-surface-secondary px-3 py-1.5"
                  >
                    <Text className="font-body text-xs text-foreground">@{m.name}</Text>
                  </Pressable>
                ))}
              </ScrollView>
            ) : null}
            {privateReply ? (
              <Text className="font-body text-xs text-muted">
                {tr("mobile.messages.replyGoesTo", {
                  name:
                    t.members.find((m) => m.kind === "staff")?.name ??
                    tr("mobile.messages.theSender"),
                })}
              </Text>
            ) : null}
            {files.length ? (
              <View className="flex-row flex-wrap gap-2">
                {files.map((f, i) => {
                  const name = isVoiceNote(f)
                    ? `${tr("mobile.messages.voice.label")} · ${formatDuration(f.durationSeconds ?? 0)}`
                    : f.name;
                  return (
                    <Pressable
                      key={`${f.name}-${i}`}
                      accessibilityRole="button"
                      accessibilityLabel={tr("mobile.messages.removeFile", { name })}
                      onPress={() => removeFile(i)}
                      className="rounded-full bg-surface-secondary px-3 py-1.5"
                    >
                      <Text className="font-body text-xs text-foreground">{name} ×</Text>
                    </Pressable>
                  );
                })}
              </View>
            ) : null}
            {recording && audio ? (
              <VoiceRecorder
                audio={audio}
                onDone={(draft) => void sendVoice(draft)}
                onCancel={(reason) => {
                  setRecording(false);
                  if (reason)
                    toast.show({
                      variant: "warning",
                      label: tr("mobile.messages.voice.cantRecord"),
                      description: reason,
                    });
                }}
              />
            ) : (
              <View className="flex-row items-end gap-2">
                {!privateReply ? (
                  <>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={tr("mobile.messages.attach")}
                      hitSlop={8}
                      onPress={() => void attach()}
                      className="pb-3"
                    >
                      <Icon as={Paperclip} size={22} color="muted" />
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={tr("mobile.messages.voice.record")}
                      hitSlop={8}
                      disabled={pending}
                      onPress={startRecording}
                      className="pb-3"
                    >
                      <Icon as={Mic} size={22} color="muted" />
                    </Pressable>
                  </>
                ) : null}
                <TextField className="flex-1">
                  <TextArea
                    ref={inputRef}
                    value={body}
                    onChangeText={handleBodyChange}
                    onBlur={handleBlur}
                    {...inputProps}
                    placeholder={
                      privateReply
                        ? tr("mobile.messages.replyPlaceholder")
                        : tr("mobile.messages.message")
                    }
                    accessibilityLabel={tr("mobile.messages.message")}
                    numberOfLines={3}
                    className="font-body"
                  />
                </TextField>
                <Button
                  isIconOnly
                  accessibilityLabel={tr("mobile.messages.send")}
                  isDisabled={pending || (!body.trim() && !files.length)}
                  onPress={() => void submit()}
                >
                  {pending ? (
                    <ButtonSpinner />
                  ) : (
                    <Icon as={Send} mirror size={18} color="accent-foreground" />
                  )}
                </Button>
              </View>
            )}
          </View>
        </KeyboardStickyView>
      ) : (
        <Text className="border-t border-border px-4 pb-8 pt-3 font-body text-sm text-muted">
          {t.postBlocked}
        </Text>
      )}
    </View>
  );
}

function Bubble({
  m,
  audio,
  onLongPress,
}: {
  m: MessageView;
  audio: AudioModule | null | undefined;
  onLongPress: () => void;
}) {
  const { t: tr } = useI18n();
  const delivery = m.delivery ?? "sent";
  const receipt = m.receiptSummary ?? tr(DELIVERY_LABEL[delivery]);
  const hint = m.canHide || m.canReport ? tr("mobile.messages.longPressHint") : undefined;
  return (
    // Not one accessible element: the picture, voice and link controls inside stay reachable.
    <Pressable
      onLongPress={onLongPress}
      delayLongPress={350}
      accessible={false}
      accessibilityRole="none"
      accessibilityLabel={hint}
      className={`max-w-[85%] gap-1.5 rounded-lg px-3.5 py-2.5 ${m.mine ? "self-end bg-surface-secondary" : "self-start border border-border bg-surface"}`}
    >
      <View
        accessible
        accessibilityRole="text"
        accessibilityHint={hint}
        accessibilityLabel={`${tr("mobile.messages.bubbleLabel", { sender: m.mine ? tr("mobile.messages.you") : m.sender.name, time: time(m.sentAt), body: m.body })}${m.attachments.length ? `. ${tr("mobile.messages.attachments", { count: m.attachments.length })}` : ""}${m.mine ? `. ${receipt}` : ""}`}
        accessibilityActions={hint ? [{ name: "longpress", label: hint }] : undefined}
        onAccessibilityAction={(e) => {
          if (e.nativeEvent.actionName === "longpress") onLongPress();
        }}
        className="gap-1"
      >
        {!m.mine ? (
          <Text className="font-body-semibold text-xs text-muted">{m.sender.name}</Text>
        ) : null}
        {m.body ? <Text className="font-body text-base text-foreground">{m.body}</Text> : null}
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
        {m.reportedByMe ? <Icon as={Flag} size={12} color="muted" /> : null}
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
  );
}

/** A message typed on this phone that the server doesn't have yet. */
function QueuedBubble({
  body,
  failed,
  reason,
  onRetry,
  onDiscard,
}: {
  body: string;
  failed: boolean;
  reason: string | null;
  onRetry: () => void;
  onDiscard: () => void;
}) {
  const { t: tr } = useI18n();
  const state = failed ? tr("mobile.messages.notSent") : tr("mobile.messages.waitingToSend");
  return (
    <View className="max-w-[85%] gap-1.5 self-end rounded-lg bg-surface-secondary px-3.5 py-2.5">
      <View
        accessible
        accessibilityRole="text"
        accessibilityLabel={`${tr("mobile.messages.you")}: ${body}. ${state}${failed && reason ? `. ${reason}` : ""}`}
        className="gap-1"
      >
        <Text className="font-body text-base text-foreground">{body}</Text>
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
