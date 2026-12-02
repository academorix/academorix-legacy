import type { MessageView, ThreadDetail, ThreadMemberView } from "@academorix/api";
import {
  useEditMessage,
  useHideMessage,
  useMessageThread,
  useMuteThread,
  useReactToMessage,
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
import * as Haptics from "@/src/functions/haptics.function";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { Button } from "heroui-native";
import {
  Bell,
  BellOff,
  CornerUpLeft,
  Ellipsis,
  Mic,
  Paperclip,
  Pencil,
  Send,
  X,
} from "lucide-react-native";
import { useRef, useState } from "react";

import { useToast } from "@/src/functions/toast.function";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { activeMention, applyMention, collectMentions } from "@/src/functions/mentions.function";
import { ActionSheetIOS, Alert, Platform, ScrollView, Text, View } from "react-native";

import { useMessageMenu, type MessageMenuOption } from "@/src/components/messages/message-menu";
import { QUICK_REACTIONS } from "@/src/components/messages/reactions";
import { useThreadFlags } from "@/src/components/messages/thread-flags";
import { memberText } from "@/src/functions/member-text.function";
import { KeyboardStickyView, useKeyboardState } from "react-native-keyboard-controller";

import { pickFile } from "@/src/components/care/pick-file";
import { headerAction } from "@/src/components/header-toolbar/header-toolbar";
import { FormatBar, useTextFormat } from "@/src/components/keyboard-format-bar/keyboard-format-bar";
import { Bubble, DayDivider, isNewDay, QueuedBubble } from "@/src/components/messages/bubble";
import { ReportPanel } from "@/src/components/messages/report-panel";
import { ThreadHeader } from "@/src/components/messages/thread-header";
import { VoiceRecorder } from "@/src/components/messages/voice";
import { toastFailure } from "@/src/components/commerce/feedback";
import { errorText } from "@/src/functions/error-text.function";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { Icon } from "@/src/components/ui/icon";
import { QueryState } from "@/src/components/ui/screen";
import { useSignedIn } from "@/src/components/session/session";
import { useQueue, useQueuedMessages } from "@/src/components/queue-runtime/queue-runtime";
import { verticalScrollProps } from "@/src/functions/scroll.function";
import { discardRecording, useAudio } from "@/src/functions/voice.function";
import { FormField } from "@/src/components/ui/form-field";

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
  const flags = useThreadFlags();
  const menu = useMessageMenu();
  const th = thread.data;
  // Pinned / archived are this person's own list; the server says which thread is which, and a
  // thread read through oversight has neither.
  const flagOptions = th
    ? flags.options(th, {
        archived: () => (router.canGoBack() ? router.back() : router.replace("/messages")),
      })
    : [];
  const flagIcon = (key: string) =>
    key === "pin"
      ? th?.pinned
        ? "pin.slash"
        : "pin"
      : th?.archived
        ? "tray.and.arrow.up"
        : "archivebox";
  return (
    <>
      <Stack.Screen options={{ title: thread.data?.subject ?? "" }} />
      {menu.element}
      <Stack.Toolbar placement="right">
        {flagOptions.length === 0 ? null : Platform.OS === "ios" ? (
          <Stack.Toolbar.Menu
            key="thread-menu"
            icon="ellipsis.circle"
            title={tr("mobile.messages.threadMenuTitle")}
            accessibilityLabel={tr("mobile.messages.more")}
          >
            {flagOptions.map((o) => (
              <Stack.Toolbar.MenuAction
                key={o.key}
                icon={flagIcon(o.key)}
                disabled={o.disabled === true}
                onPress={o.run}
              >
                {o.label}
              </Stack.Toolbar.MenuAction>
            ))}
          </Stack.Toolbar.Menu>
        ) : (
          headerAction({
            sf: "ellipsis.circle",
            icon: Ellipsis,
            label: tr("mobile.messages.more"),
            onPress: () => menu.open(tr("mobile.messages.threadMenuTitle"), flagOptions),
          })
        )}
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
          toastFailure(toast, tr("mobile.messages.muteFailed"), e, {
            fallback: tr("mobile.labels.error.generic"),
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
  const react = useReactToMessage();
  const edit = useEditMessage();
  const menu = useMessageMenu();
  const [body, setBody] = useState("");
  // The message being rewritten (own, inside the edit window the server allowed) or answered.
  const [editing, setEditing] = useState<MessageView | null>(null);
  const [replyTo, setReplyTo] = useState<MessageView | null>(null);
  const [files, setFiles] = useState<FileDraft[]>([]);
  // What was being typed before an edit began: given back when the edit ends, never silently lost.
  const draftBeforeEdit = useRef<{ body: string; files: FileDraft[] } | null>(null);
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
  const pending = send.isPending || reply.isPending || edit.isPending || queueing;
  // Only a plain text message is queued: a private reply or a message with files needs a connection.
  const needsConnection = !online && (privateReply || files.length > 0);
  // An edit and a reply to one message are sent live too (the offline queue holds plain text only).
  const needsConnectionNow = needsConnection || (!online && (editing !== null || replyTo !== null));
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

  const clearContext = () => {
    setEditing(null);
    setReplyTo(null);
  };

  /** An edit ended (saved, cancelled or unchanged): the half-typed message comes back. */
  const endEdit = () => {
    const draft = draftBeforeEdit.current;
    draftBeforeEdit.current = null;
    setEditing(null);
    setBody(draft?.body ?? "");
    setFiles(draft?.files ?? []);
  };

  /** The sender rewrites their message; the academy keeps the original for safeguarding. */
  const saveEdit = async (m: MessageView) => {
    const text = body.trim();
    if (!text) return;
    if (text.length > MAX_MESSAGE_LENGTH) {
      toast.show({
        variant: "warning",
        label: tr("mobile.messages.editFailed"),
        description: tr("mobile.messages.tooLong", { max: MAX_MESSAGE_LENGTH }),
      });
      return;
    }
    if (text === m.body.trim()) {
      endEdit();
      return;
    }
    try {
      await edit.mutateAsync({ messageId: m.id, body: text });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast.show({ label: tr("mobile.messages.edited") });
      endEdit();
    } catch (e) {
      toastFailure(toast, tr("mobile.messages.editFailed"), e, {
        fallback: tr("mobile.labels.error.generic"),
      });
    }
  };

  const submit = async () => {
    if (editing) return saveEdit(editing);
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
      } else if (files.length > 0 || replyTo) {
        await send.mutateAsync({
          threadId: t.id,
          body,
          mentions,
          ...(files.length > 0 ? { attachments: files } : {}),
          ...(replyTo ? { replyToMessageId: replyTo.id } : {}),
        });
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
      setReplyTo(null);
      setTyping(false);
    } catch (e) {
      toastFailure(toast, tr("mobile.messages.notSent"), e, {
        fallback: tr("mobile.labels.error.generic"),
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
      toastFailure(toast, tr("mobile.messages.notSent"), e, {
        fallback: tr("mobile.labels.error.generic"),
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

  /** Flip the caller's own reaction; the server answers with the message's new summary. */
  const toggleReaction = (m: MessageView, emoji: string, on: boolean) =>
    void react
      .mutateAsync({ messageId: m.id, emoji, on })
      .then(() => {
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      })
      .catch((e: unknown) => {
        toastFailure(toast, tr("mobile.messages.reactFailed"), e, {
          fallback: tr("mobile.labels.error.generic"),
        });
      });

  const startReply = (m: MessageView) => {
    setEditing(null);
    setReplyTo(m);
    setTimeout(() => inputRef.current?.focus(), 50);
  };

  const startEdit = (m: MessageView) => {
    setReplyTo(null);
    // Switching from one edit to another keeps the ORIGINAL draft, not the first message's text.
    if (!editing) draftBeforeEdit.current = { body, files };
    setFiles([]);
    setEditing(m);
    setBody(m.body);
    setTimeout(() => inputRef.current?.focus(), 50);
  };

  // Everything below asks the server's own flags: `canEdit`, `canHide`, `canReport`, the thread's
  // `oversight` (a reader through oversight only reads) and `postBlocked` (no composer, no reply).
  const canReact = !t.oversight;
  const canReplyTo = !t.oversight && t.postBlocked === null && !privateReply;
  // Edit also needs the composer to be on screen (a blocked or read-only thread has no editor).
  const canEditHere = (m: MessageView) => m.canEdit && canWrite && !t.oversight && !reporting;
  const hasActions = (m: MessageView) =>
    canReact || canReplyTo || canEditHere(m) || m.canHide || (m.canReport && !m.reportedByMe);
  const optionsFor = (m: MessageView): MessageMenuOption[] => [
    ...(canReact
      ? [
          {
            key: "react",
            label: tr("mobile.messages.react"),
            disabled: !online,
            run: () =>
              // The picker is a second sheet, opened once the first has closed.
              setTimeout(
                () =>
                  menu.open(
                    tr("mobile.messages.reactTitle"),
                    QUICK_REACTIONS.map((emoji, i) => ({
                      key: `react-${i}`,
                      label: emoji,
                      accessibilityLabel: emoji,
                      run: () =>
                        toggleReaction(
                          m,
                          emoji,
                          !m.reactions.some((r) => r.emoji === emoji && r.mine),
                        ),
                    })),
                  ),
                0,
              ),
          },
        ]
      : []),
    ...(canReplyTo
      ? [
          {
            key: "reply",
            label: tr("mobile.messages.reply"),
            disabled: !online,
            run: () => startReply(m),
          },
        ]
      : []),
    ...(canEditHere(m)
      ? [
          {
            key: "edit",
            label: tr("mobile.messages.edit"),
            disabled: !online,
            run: () => startEdit(m),
          },
        ]
      : []),
    ...(m.canHide
      ? [
          {
            key: "hide",
            label: tr("mobile.messages.hideForMe"),
            run: () =>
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
                  toastFailure(toast, tr("mobile.messages.hideFailed"), e, {
                    fallback: tr("mobile.labels.error.generic"),
                  });
                }),
          },
        ]
      : []),
    ...(m.canReport && !m.reportedByMe
      ? [
          {
            key: "report",
            label: tr("mobile.messages.reportToLead"),
            destructive: true,
            run: () => setReporting(m),
          },
        ]
      : []),
  ];
  const openMenu = (m: MessageView) => menu.open(tr("mobile.messages.menu.title"), optionsFor(m));

  const submitReport = async () => {
    if (!reporting) return;
    try {
      const r = await report.mutateAsync({ messageId: reporting.id, note });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast.show({ label: tr("mobile.messages.reported"), description: r.message });
      setReporting(null);
      setNote("");
    } catch (e) {
      toastFailure(toast, tr("mobile.messages.notReported"), e, {
        fallback: tr("mobile.labels.error.generic"),
      });
    }
  };

  return (
    <View className="flex-1 bg-background">
      {menu.element}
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
                onLongPress={() => openMenu(m)}
                actionable={hasActions(m)}
                onToggleReaction={
                  canReact ? (emoji, on) => toggleReaction(m, emoji, on) : undefined
                }
                reactionsDisabled={!online}
                reactionsDisabledReason={tr("mobile.offline.needsConnection")}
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
                  <Button
                    key={m.userId}
                    size="sm"
                    variant="secondary"
                    className="min-h-11"
                    testID={`messagesThread.mention.${m.userId}`}
                    accessibilityLabel={tr("mobile.messages.mentionSuggestion", { name: m.name })}
                    onPress={() => handleMention(m)}
                  >
                    <Button.Label className="font-body-semibold text-xs">@{m.name}</Button.Label>
                  </Button>
                ))}
              </ScrollView>
            ) : null}
            {editing || replyTo ? (
              <View
                testID="messagesThread.context"
                accessibilityLiveRegion="polite"
                className="flex-row items-center gap-2 rounded-lg bg-surface-secondary py-1.5 pe-1.5 ps-3"
              >
                <Icon
                  as={editing ? Pencil : CornerUpLeft}
                  mirror={!editing}
                  size={16}
                  color="muted"
                />
                <View className="min-w-0 flex-1 gap-0.5">
                  <Text numberOfLines={1} className="font-body-semibold text-xs text-foreground">
                    {editing
                      ? tr("mobile.messages.editing")
                      : tr("mobile.messages.replyingTo", {
                          name: replyTo?.mine
                            ? tr("mobile.messages.you")
                            : (replyTo?.sender.name ?? ""),
                        })}
                  </Text>
                  <Text numberOfLines={1} className="font-body text-xs text-muted">
                    {editing
                      ? tr("mobile.messages.editingNote")
                      : memberText(
                          replyTo?.body.trim() ||
                            tr("mobile.messages.attachments", {
                              count: replyTo?.attachments.length ?? 0,
                            }),
                        )}
                  </Text>
                </View>
                <Button
                  isIconOnly
                  size="sm"
                  variant="ghost"
                  className="min-h-11 min-w-11"
                  testID="messagesThread.context.cancel"
                  accessibilityLabel={tr(
                    editing ? "mobile.messages.cancelEdit" : "mobile.messages.cancelReply",
                  )}
                  onPress={() => {
                    void Haptics.selectionAsync();
                    if (editing) endEdit();
                    else clearContext();
                  }}
                >
                  <Icon as={X} size={16} color="muted" />
                </Button>
              </View>
            ) : null}
            {needsConnectionNow ? (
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
                    <Button
                      key={`${f.name}-${i}`}
                      size="sm"
                      variant="secondary"
                      className="min-h-11"
                      testID={`messagesThread.file.remove.${i}`}
                      accessibilityLabel={tr("mobile.messages.removeFile", { name })}
                      onPress={() => removeFile(i)}
                    >
                      <Button.Label className="font-body-semibold text-xs">{name} ×</Button.Label>
                    </Button>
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
                {!privateReply && !editing ? (
                  <>
                    <Button
                      isIconOnly
                      variant="ghost"
                      testID="messagesThread.attach"
                      accessibilityLabel={tr("mobile.messages.attach")}
                      accessibilityHint={!online ? tr("mobile.offline.needsConnection") : undefined}
                      isDisabled={!online}
                      onPress={() => void attach()}
                    >
                      <Icon as={Paperclip} size={22} color="muted" />
                    </Button>
                    <Button
                      isIconOnly
                      variant="ghost"
                      testID="messagesThread.record"
                      accessibilityLabel={tr("mobile.messages.voice.record")}
                      // Recording works offline: the note waits in the composer, and Send says it needs a connection.
                      isDisabled={pending}
                      onPress={startRecording}
                    >
                      <Icon as={Mic} size={22} color="muted" />
                    </Button>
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
                  accessibilityLabel={tr(
                    editing ? "mobile.messages.saveEdit" : "mobile.messages.send",
                  )}
                  isDisabled={pending || needsConnectionNow || (!body.trim() && !files.length)}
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
