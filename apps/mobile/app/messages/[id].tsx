import type { MessageView, ThreadDetail } from "@academorix/api";
import {
  useHideMessage,
  useMessageThread,
  useReplyPrivately,
  useReportMessage,
  useSendMessage,
} from "@academorix/api/react";
import { formatFileSize, type FileDraft, type Id } from "@academorix/domain";
import * as Haptics from "expo-haptics";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { Button, TextArea, TextField, useToast } from "heroui-native";
import { Check, CheckCheck, Flag, Paperclip, Send, ShieldCheck } from "lucide-react-native";
import { useState } from "react";
import {
  ActionSheetIOS,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  View,
} from "react-native";

import { ThreadAiActions } from "@/components/ai/thread-ai-actions";
import { pickFile } from "@/components/care/pick-file";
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
  const thread = useMessageThread(id);
  return (
    <>
      <Stack.Screen options={{ title: thread.data?.subject ?? "" }} />
      <QueryState query={thread}>{(t) => <Conversation t={t} />}</QueryState>
    </>
  );
}

function Conversation({ t }: { t: ThreadDetail }) {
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
  const privateReply = t.canReplyPrivately;
  const canWrite = t.postBlocked === null || privateReply;
  const pending = send.isPending || reply.isPending;

  const submit = async () => {
    if (!body.trim() && files.length === 0) return;
    try {
      if (privateReply) {
        const r = await reply.mutateAsync({ threadId: t.id, body });
        router.replace(`/messages/${r.id}`);
      } else await send.mutateAsync({ threadId: t.id, body, attachments: files });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setBody("");
      setFiles([]);
    } catch (e) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      toast.show({ variant: "danger", label: "Not sent", description: errorText(e) });
    }
  };

  const attach = async () => {
    try {
      const f = await pickFile();
      if (f) setFiles((xs) => [...xs, f]);
    } catch (e) {
      toast.show({ variant: "warning", label: "Can't attach", description: errorText(e) });
    }
  };

  const menu = (m: MessageView) => {
    const options = [
      ...(m.canHide ? ["Hide for me"] : []),
      ...(m.canReport && !m.reportedByMe ? ["Report to the safeguarding lead"] : []),
    ];
    if (!options.length) return;
    const pick = (label: string) => {
      if (label === "Hide for me")
        void hide
          .mutateAsync({ messageId: m.id })
          .then(() =>
            toast.show({
              label: "Hidden from your view",
              description: "The academy keeps the original for safeguarding.",
            }),
          )
          .catch((e: unknown) =>
            toast.show({ variant: "danger", label: "Couldn't hide", description: errorText(e) }),
          );
      else setReporting(m);
    };
    if (Platform.OS === "ios")
      ActionSheetIOS.showActionSheetWithOptions(
        {
          options: [...options, "Cancel"],
          cancelButtonIndex: options.length,
          destructiveButtonIndex: options.findIndex((o) => o.startsWith("Report")),
        },
        (i) => (i < options.length ? pick(options[i]!) : undefined),
      );
    else
      Alert.alert("Message", undefined, [
        ...options.map((o) => ({ text: o, onPress: () => pick(o) })),
        { text: "Cancel", style: "cancel" as const },
      ]);
  };

  const submitReport = async () => {
    if (!reporting) return;
    try {
      const r = await report.mutateAsync({ messageId: reporting.id, note });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast.show({ label: "Reported", description: r.message });
      setReporting(null);
      setNote("");
    } catch (e) {
      toast.show({ variant: "danger", label: "Not reported", description: errorText(e) });
    }
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      keyboardVerticalOffset={90}
      className="flex-1 bg-background"
    >
      <ScrollView
        {...verticalScrollProps()}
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
        {/* Academorix AI (coming soon), family only: summarise / translate open the sheet. */}
        {persona === "family" && t.messages.length ? (
          <ThreadAiActions threadId={t.id} subject={t.subject} />
        ) : null}
        {t.messages.map((m) => (
          <Bubble key={m.id} m={m} onLongPress={() => menu(m)} />
        ))}
      </ScrollView>

      {reporting ? (
        <View className="gap-3 border-t border-border bg-surface px-4 pb-8 pt-4">
          <Text className="font-body-semibold text-base text-foreground">Report this message</Text>
          <Text className="font-body text-sm text-muted">
            It goes to the Designated Safeguarding Lead with the message quoted. You'll get a
            reference; you won't be able to read the case back.
          </Text>
          <TextField>
            <TextArea
              value={note}
              onChangeText={setNote}
              placeholder="What worried you? (optional)"
              accessibilityLabel="What worried you?"
              numberOfLines={3}
              className="font-body"
            />
          </TextField>
          <View className="flex-row gap-3">
            <Button variant="secondary" className="flex-1" onPress={() => setReporting(null)}>
              <Button.Label>Cancel</Button.Label>
            </Button>
            <Button
              variant="danger"
              className="flex-1"
              isDisabled={report.isPending}
              onPress={() => void submitReport()}
            >
              {report.isPending ? <ButtonSpinner /> : null}
              <Button.Label className="font-body-semibold">Report</Button.Label>
            </Button>
          </View>
        </View>
      ) : canWrite ? (
        <View className="gap-2 border-t border-border bg-background px-4 pb-8 pt-3">
          {privateReply ? (
            <Text className="font-body text-xs text-muted">
              Your reply goes privately to{" "}
              {t.members.find((m) => m.kind === "staff")?.name ?? "the sender"}.
            </Text>
          ) : null}
          {files.length ? (
            <View className="flex-row flex-wrap gap-2">
              {files.map((f, i) => (
                <Pressable
                  key={`${f.name}-${i}`}
                  accessibilityLabel={`Remove ${f.name}`}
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
                accessibilityLabel="Attach a photo or scan"
                hitSlop={8}
                onPress={() => void attach()}
                className="pb-3"
              >
                <Icon as={Paperclip} size={22} color="muted" />
              </Pressable>
            ) : null}
            <TextField className="flex-1">
              <TextArea
                value={body}
                onChangeText={setBody}
                placeholder={privateReply ? "Reply privately…" : "Message"}
                accessibilityLabel="Message"
                numberOfLines={3}
                className="font-body"
              />
            </TextField>
            <Button
              isIconOnly
              accessibilityLabel="Send"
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
      ) : (
        <Text className="border-t border-border px-4 pb-8 pt-3 font-body text-sm text-muted">
          {t.postBlocked}
        </Text>
      )}
    </KeyboardAvoidingView>
  );
}

function Bubble({ m, onLongPress }: { m: MessageView; onLongPress: () => void }) {
  const read = m.receipts.length > 0 && m.receipts.every((r) => r.readAt);
  return (
    <Pressable
      onLongPress={onLongPress}
      delayLongPress={350}
      accessibilityRole="text"
      accessibilityHint={m.canHide || m.canReport ? "Long press for options" : undefined}
      accessibilityLabel={`${m.mine ? "You" : m.sender.name}, ${time(m.sentAt)}: ${m.body}${m.attachments.length ? `. ${m.attachments.length} attachment${m.attachments.length === 1 ? "" : "s"}` : ""}${m.receiptSummary ? `. ${m.receiptSummary}` : ""}`}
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
