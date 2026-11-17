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
import { Button } from "heroui-native";
import { Bell, BellOff, Mic, Paperclip, Send } from "lucide-react-native";
import { useRef, useState } from "react";

import { useToast } from "@/lib/toast";
import { useIsOnline } from "@/lib/connectivity";
import { useI18n } from "@/lib/i18n";
import { activeMention, applyMention, collectMentions } from "@/lib/mentions";
import { ActionSheetIOS, Alert, Platform, ScrollView, Text, View } from "react-native";
import { KeyboardStickyView, useKeyboardState } from "react-native-keyboard-controller";

import { pickFile } from "@/components/care/pick-file";
import { headerAction } from "@/components/header-toolbar";
import { FormatBar, useTextFormat } from "@/components/keyboard-format-bar";
import { Bubble, DayDivider, isNewDay, QueuedBubble } from "@/components/messages/bubble";
import { ReportPanel } from "@/components/messages/report-panel";
import { ThreadHeader } from "@/components/messages/thread-header";
import { VoiceRecorder } from "@/components/messages/voice";
import { errorText } from "@/components/safety/labels";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { Icon } from "@/components/ui/icon";
import { PressableScale } from "@/components/ui/press";
import { QueryState } from "@/components/ui/screen";
import { useSignedIn } from "@/lib/session";
import { useQueue, useQueuedMessages } from "@/lib/queue-runtime";
import { verticalScrollProps } from "@/lib/scroll";
import { discardRecording, useAudio } from "@/lib/voice";
import { FormField } from "@/components/ui/form-field";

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
      <QueryState query={thread} title={tr("mobile.queryState.title.thread")}>
        {(t) => <Conversation t={t} />}
      </QueryState>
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
  const { me } = useSignedIn();
  const { toast } = useToast();
  const online = useIsOnline();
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
  // Only a plain text message is queued: a private reply or a message with files needs a connection.
  const needsConnection = !online && (privateReply || files.length > 0);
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
        <ThreadHeader t={t} meId={me.user.id} onlineNames={onlineNames} />
        {t.messages.length === 0 && queued.length === 0 ? (
          <Text
            testID="messagesThread.empty"
            className="px-4 py-6 text-center font-body text-sm text-muted"
          >
            {tr("mobile.messages.state.emptyThread")}
          </Text>
        ) : null}
        {/* No Academorix AI on a conversation: message text is never sent to it (AI phase 0). */}
        {t.messages.map((m, i) => {
          const prev = t.messages[i - 1];
          return (
            <View key={m.id} className="gap-3">
              {isNewDay(prev?.sentAt, m.sentAt) ? <DayDivider sentAt={m.sentAt} /> : null}
              <Bubble
                m={m}
                member={t.members.find((x) => x.userId === m.sender.userId)}
                showFace={!prev || prev.sender.userId !== m.sender.userId}
                audio={audio}
                onLongPress={() => menu(m)}
              />
            </View>
          );
        })}
        {/* Typed here and not on the server yet: waiting to send, or refused. */}
        {queued.map((e) =>
          e.payload.kind === "message.send" ? (
            <QueuedBubble
              key={e.key}
              id={e.key}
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
        <ReportPanel
          note={note}
          onNoteChange={setNote}
          pending={report.isPending}
          onCancel={() => setReporting(null)}
          onSubmit={() => void submitReport()}
        />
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
                  <PressableScale
                    key={m.userId}
                    testID={`messagesThread.mention.${m.userId}`}
                    accessibilityRole="button"
                    accessibilityLabel={tr("mobile.messages.mentionSuggestion", { name: m.name })}
                    onPress={() => handleMention(m)}
                    hitSlop={8}
                    className="min-h-9 justify-center rounded-full bg-surface-secondary px-3"
                  >
                    <Text className="font-body text-xs text-foreground">@{m.name}</Text>
                  </PressableScale>
                ))}
              </ScrollView>
            ) : null}
            {needsConnection ? (
              <Text className="font-body text-xs text-muted" testID="messagesThread.offline">
                {tr("mobile.offline.needsConnection")}
              </Text>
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
                    <PressableScale
                      key={`${f.name}-${i}`}
                      testID={`messagesThread.file.remove.${i}`}
                      accessibilityRole="button"
                      accessibilityLabel={tr("mobile.messages.removeFile", { name })}
                      onPress={() => removeFile(i)}
                      hitSlop={8}
                      className="min-h-9 justify-center rounded-full bg-surface-secondary px-3"
                    >
                      <Text className="font-body text-xs text-foreground">{name} ×</Text>
                    </PressableScale>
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
                    <PressableScale
                      testID="messagesThread.attach"
                      accessibilityRole="button"
                      accessibilityLabel={tr("mobile.messages.attach")}
                      disabled={!online}
                      disabledReason={tr("mobile.offline.needsConnection")}
                      onPress={() => void attach()}
                      className="size-11 items-center justify-center"
                    >
                      <Icon as={Paperclip} size={22} color="muted" />
                    </PressableScale>
                    <PressableScale
                      testID="messagesThread.record"
                      accessibilityRole="button"
                      accessibilityLabel={tr("mobile.messages.voice.record")}
                      disabled={pending || !online}
                      disabledReason={tr("mobile.offline.needsConnection")}
                      onPress={startRecording}
                      className="size-11 items-center justify-center"
                    >
                      <Icon as={Mic} size={22} color="muted" />
                    </PressableScale>
                  </>
                ) : null}
                <FormField
                  label={tr("mobile.messages.message")}
                  hideLabel
                  multiline
                  rows={3}
                  className="flex-1"
                  inputRef={inputRef}
                  value={body}
                  onChangeText={handleBodyChange}
                  testID="messagesThread.body"
                  placeholder={
                    privateReply
                      ? tr("mobile.messages.replyPlaceholder")
                      : tr("mobile.messages.message")
                  }
                  inputClassName="font-body"
                  inputProps={{ onBlur: handleBlur, ...inputProps }}
                />
                <Button
                  isIconOnly
                  testID="messagesThread.send"
                  accessibilityLabel={tr("mobile.messages.send")}
                  isDisabled={pending || needsConnection || (!body.trim() && !files.length)}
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
