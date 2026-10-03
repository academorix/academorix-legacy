import type { MessageContact } from "@academorix/api";
import {
  useMessageContacts,
  useMessageInbox,
  useSendBroadcast,
  useStartThread,
  useThreadPreview,
} from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import * as Haptics from "expo-haptics";
import { router } from "expo-router";
import { Button, FieldError, Input, Label, TextArea, TextField } from "heroui-native";
import { Megaphone, ShieldCheck } from "lucide-react-native";
import { useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, Text, View } from "react-native";

import { FilterChip } from "@/components/coach/filter-chip";
import { errorText } from "@/components/safety/labels";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { Icon } from "@/components/ui/icon";
import { Eyebrow, Title } from "@/components/ui/typography";
import { verticalScrollProps } from "@/lib/scroll";

/*
 * New message (a formSheet). Pick people from your contacts — the server decides who they
 * are (families see their children's coaches and the academy office; staff see the
 * families they work with). Picking an athlete under 18 shows the automatic guardian copy
 * before sending. Head coaches can switch to a team broadcast.
 */
export default function NewMessage() {
  const inbox = useMessageInbox();
  const [mode, setMode] = useState<"direct" | "team">("direct");
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<MessageContact[]>([]);
  const [teamId, setTeamId] = useState<string | null>(null);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [error, setError] = useState<string | null>(null);
  const contacts = useMessageContacts(q, mode === "direct");
  const preview = useThreadPreview(picked.map((p) => p.userId as Id<"user">));
  const start = useStartThread();
  const broadcast = useSendBroadcast();
  const pending = start.isPending || broadcast.isPending;
  const targets = inbox.data?.broadcastTargets ?? [];

  const toggle = (c: MessageContact) =>
    setPicked((xs) =>
      xs.some((x) => x.userId === c.userId) ? xs.filter((x) => x.userId !== c.userId) : [...xs, c],
    );

  const submit = async () => {
    setError(null);
    try {
      const t =
        mode === "team"
          ? await broadcast.mutateAsync({ teamId: teamId ?? "", subject, body })
          : await start.mutateAsync({ userIds: picked.map((p) => p.userId), subject, body });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      router.replace(`/messages/${t.id}`);
    } catch (e) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setError(errorText(e));
    }
  };

  const ready =
    subject.trim().length >= 2 &&
    body.trim().length > 0 &&
    (mode === "team" ? !!teamId : picked.length > 0 && preview.data?.ok !== false);

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      className="flex-1"
    >
      <ScrollView
        {...verticalScrollProps()}
        contentContainerClassName="gap-5 px-5 pb-10 pt-6"
        keyboardShouldPersistTaps="handled"
      >
        <Title>New message</Title>
        {inbox.data?.canBroadcast ? (
          <View className="flex-row gap-2" accessibilityRole="tablist">
            <FilterChip
              label="People"
              selected={mode === "direct"}
              onPress={() => setMode("direct")}
            />
            <FilterChip
              label="Whole team"
              selected={mode === "team"}
              onPress={() => setMode("team")}
            />
          </View>
        ) : null}

        {mode === "team" ? (
          <View className="gap-2">
            <Eyebrow className="px-1">Team</Eyebrow>
            <View className="flex-row flex-wrap gap-2">
              {targets.map((t) => (
                <FilterChip
                  key={t.teamId}
                  label={`${t.label} · ${t.recipients}`}
                  selected={teamId === t.teamId}
                  onPress={() => setTeamId(t.teamId)}
                />
              ))}
            </View>
            <View className="flex-row items-start gap-2 px-1">
              <Icon as={Megaphone} size={14} color="muted" />
              <Text className="flex-1 font-body text-xs text-muted">
                Goes to guardians of athletes under 18 and to adult athletes. Replies come to you
                privately.
              </Text>
            </View>
          </View>
        ) : (
          <View className="gap-2">
            <TextField>
              <Label>To</Label>
              <Input
                value={q}
                onChangeText={setQ}
                placeholder="Search by name"
                accessibilityLabel="Search people"
                className="font-body"
              />
            </TextField>
            {picked.length ? (
              <View className="flex-row flex-wrap gap-2">
                {picked.map((p) => (
                  <FilterChip
                    key={p.userId}
                    label={`${p.name} ×`}
                    selected
                    onPress={() => toggle(p)}
                  />
                ))}
              </View>
            ) : null}
            <View className="overflow-hidden rounded-md border border-border bg-surface">
              {(contacts.data ?? [])
                .filter((c) => !picked.some((p) => p.userId === c.userId))
                .slice(0, 8)
                .map((c, i) => (
                  <View key={c.userId} className={i ? "border-t border-border" : ""}>
                    <Button
                      variant="ghost"
                      className="h-auto justify-start px-4 py-3"
                      onPress={() => toggle(c)}
                      accessibilityLabel={`Add ${c.name}, ${c.detail}`}
                    >
                      <View className="gap-0.5">
                        <Text className="font-body-semibold text-base text-foreground">
                          {c.name}
                        </Text>
                        <Text className="font-body text-sm text-muted">{c.detail}</Text>
                      </View>
                    </Button>
                  </View>
                ))}
            </View>
            {preview.data?.notice ? (
              <View className="flex-row items-start gap-2 rounded-md bg-surface-secondary p-3">
                <Icon as={ShieldCheck} size={16} color="muted" />
                <Text className="flex-1 font-body text-sm text-foreground">
                  {preview.data.notice}
                </Text>
              </View>
            ) : null}
            {preview.data && !preview.data.ok ? (
              <Text className="px-1 font-body-semibold text-sm text-danger">
                {preview.data.reason}
              </Text>
            ) : null}
          </View>
        )}

        <TextField isRequired>
          <Label>Subject</Label>
          <Input
            value={subject}
            onChangeText={setSubject}
            placeholder="What's it about?"
            accessibilityLabel="Subject"
            className="font-body"
          />
        </TextField>
        <TextField isRequired>
          <Label>Message</Label>
          <TextArea
            value={body}
            onChangeText={setBody}
            numberOfLines={5}
            accessibilityLabel="Message"
            className="font-body"
          />
        </TextField>
        {error ? (
          <TextField isInvalid>
            <FieldError>{error}</FieldError>
          </TextField>
        ) : null}
        <Button
          size="lg"
          isDisabled={!ready || pending}
          onPress={() => void submit()}
          accessibilityLabel="Send message"
        >
          {pending ? <ButtonSpinner /> : null}
          <Button.Label className="font-body-semibold">
            {pending ? "Sending…" : "Send"}
          </Button.Label>
        </Button>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
