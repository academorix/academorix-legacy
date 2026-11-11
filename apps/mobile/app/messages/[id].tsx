import type { MessageView, ThreadDetail, ThreadMemberView } from "@academorix/api";
import {
  useHideMessage,
  useMessageThread,
  useMuteThread,
  useReplyPrivately,
  useReportMessage,
  useSendMessage,
  useThreadTyping,
} from "@academorix/api/react";
import { formatFileSize, type FileDraft, type Id } from "@academorix/domain";
import * as Haptics from "@/lib/haptics";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { Button, TextArea, TextField } from "heroui-native";
import {
  Bell,
  BellOff,
  Check,
  CheckCheck,
  Flag,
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
import { errorText } from "@/components/safety/labels";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { Icon } from "@/components/ui/icon";
import { QueryState } from "@/components/ui/screen";
import { time } from "@/lib/format";
import { useSession } from "@/lib/session";
import { verticalScrollProps } from "@/lib/scroll";

/*
 * A conversation. Bubbles (mine on the end side), read receipts on my messages, attachments
 * as file chips, and a long-press menu: "Hide for me" (families only — staff can't delete)
 * and "Report to the safeguarding lead" (raises a concern, you get a receipt). Broadcasts
 * show "Reply privately" instead of a composer.
 */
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
  const privateReply = t.canReplyPrivately;
  const canWrite = t.postBlocked === null || privateReply;
  const pending = send.isPending || reply.isPending;

  // Typing indicator
  const { typingNames, setTyping } = useThreadTyping(t.id);
  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const submit = async () => {
    if (!body.trim() && files.length === 0) return;
    try {
      // Collect @mentions from body
      const mentions = collectMentions(body, t.members);
      if (privateReply) {
        const r = await reply.mutateAsync({ threadId: t.id, body });
        router.replace(`/messages/${r.id}`);
      } else await send.mutateAsync({ threadId: t.id, body, attachments: files, mentions });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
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
    }
  };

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
          <Bubble key={m.id} m={m} onLongPress={() => menu(m)} />
        ))}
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
                {files.map((f, i) => (
                  <Pressable
                    key={`${f.name}-${i}`}
                    accessibilityRole="button"
                    accessibilityLabel={tr("mobile.messages.removeFile", { name: f.name })}
                    onPress={() => setFiles((xs) => xs.filter((_, j) => j !== i))}
                    className="rounded-full bg-surface-secondary px-3 py-1.5"
                  >
                    <Text className="font-body text-xs text-foreground">{f.name} ×</Text>
                  </Pressable>
                ))}
              </View>
            ) : null}
            <View className="flex-row items-end gap-2">
              {!privateReply ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={tr("mobile.messages.attach")}
                  hitSlop={8}
                  onPress={() => void attach()}
                  className="pb-3"
                >
                  <Icon as={Paperclip} size={22} color="muted" />
                </Pressable>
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

function Bubble({ m, onLongPress }: { m: MessageView; onLongPress: () => void }) {
  const { t: tr } = useI18n();
  const read = m.receipts.length > 0 && m.receipts.every((r) => r.readAt);
  return (
    <Pressable
      onLongPress={onLongPress}
      delayLongPress={350}
      accessibilityRole="text"
      accessibilityHint={m.canHide || m.canReport ? tr("mobile.messages.longPressHint") : undefined}
      accessibilityLabel={`${tr("mobile.messages.bubbleLabel", { sender: m.mine ? tr("mobile.messages.you") : m.sender.name, time: time(m.sentAt), body: m.body })}${m.attachments.length ? `. ${tr("mobile.messages.attachments", { count: m.attachments.length })}` : ""}${m.receiptSummary ? `. ${m.receiptSummary}` : ""}`}
      className={`max-w-[85%] gap-1 rounded-lg px-3.5 py-2.5 ${m.mine ? "self-end bg-surface-secondary" : "self-start border border-border bg-surface"}`}
    >
      {!m.mine ? (
        <Text className="font-body-semibold text-xs text-muted">{m.sender.name}</Text>
      ) : null}
      {m.body ? <Text className="font-body text-base text-foreground">{m.body}</Text> : null}
      {m.attachments.map((f) => (
        <View
          key={f.id}
          className="flex-row items-center gap-1.5 rounded-md bg-background px-2 py-1.5"
        >
          <Icon as={Paperclip} size={14} color="muted" />
          <Text numberOfLines={1} className="flex-1 font-body text-xs text-foreground">
            {f.name} · {formatFileSize(f.sizeBytes)}
          </Text>
        </View>
      ))}
      <View className="flex-row items-center justify-end gap-1">
        {m.reportedByMe ? <Icon as={Flag} size={12} color="muted" /> : null}
        <Text className="font-body text-[11px] text-muted">{time(m.sentAt)}</Text>
        {m.mine ? (
          <>
            <Icon as={read ? CheckCheck : Check} size={13} color="muted" />
            <Text className="font-body text-[11px] text-muted">{m.receiptSummary}</Text>
          </>
        ) : null}
      </View>
    </Pressable>
  );
}
