import type { MessageContact } from "@academorix/api";
import {
  useMessageContacts,
  useMessageInbox,
  useSendBroadcast,
  useStartGroup,
  useStartThread,
  useThreadPreview,
} from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import * as Haptics from "@/lib/haptics";
import { router } from "expo-router";
import { Button, FieldError, Input, Label, TextArea, TextField } from "heroui-native";
import { Megaphone, ShieldCheck, Users } from "lucide-react-native";
import { useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { KeyboardStickyView } from "react-native-keyboard-controller";

import { FilterChip } from "@/components/coach/filter-chip";
import { FormatBar, useTextFormat } from "@/components/keyboard-format-bar";
import { errorText } from "@/components/safety/labels";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { Icon } from "@/components/ui/icon";
import { Eyebrow, Title } from "@/components/ui/typography";
import { verticalScrollProps } from "@/lib/scroll";
import { useI18n } from "@/lib/i18n";

/*
 * New message (a formSheet). Pick people from your contacts — the server decides who they
 * are (families see their children's coaches and the academy office; staff see the
 * families they work with). Picking an athlete under 18 shows the automatic guardian copy
 * before sending. Staff can also start a group (two or more people, every member sees every
 * reply). Head coaches can write to a whole team: an announcement (replies come back
 * privately) or a team conversation (everyone sees every reply).
 */
export default function NewMessage() {
  const { t } = useI18n();
  const inbox = useMessageInbox();
  const [mode, setMode] = useState<"direct" | "group" | "team">("direct");
  // Whole team: an announcement, or a conversation every member can answer in.
  const [teamKind, setTeamKind] = useState<"announcement" | "conversation">("announcement");
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<MessageContact[]>([]);
  const [teamId, setTeamId] = useState<string | null>(null);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [bodyFocused, setBodyFocused] = useState(false);
  const { ref: bodyRef, apply: applyFormat, inputProps: bodyInput } = useTextFormat(body, setBody);
  const [error, setError] = useState<string | null>(null);
  const contacts = useMessageContacts(q, mode !== "team");
  const preview = useThreadPreview(
    picked.map((p) => p.userId as Id<"user">),
    mode === "group",
  );
  const start = useStartThread();
  const broadcast = useSendBroadcast();
  const group = useStartGroup();
  const pending = start.isPending || broadcast.isPending || group.isPending;
  const targets = inbox.data?.broadcastTargets ?? [];
  const canGroup = inbox.data?.canGroup ?? false;
  const canTeam = (inbox.data?.canBroadcast ?? false) && targets.length > 0;

  const toggle = (c: MessageContact) =>
    setPicked((xs) =>
      xs.some((x) => x.userId === c.userId) ? xs.filter((x) => x.userId !== c.userId) : [...xs, c],
    );

  const submit = async () => {
    setError(null);
    try {
      const userIds = picked.map((p) => p.userId);
      const created =
        mode === "team"
          ? teamKind === "conversation"
            ? await group.mutateAsync({ teamId: teamId ?? "", subject, body })
            : await broadcast.mutateAsync({ teamId: teamId ?? "", subject, body })
          : mode === "group"
            ? await group.mutateAsync({ userIds, subject, body })
            : await start.mutateAsync({ userIds, subject, body });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      router.replace(`/messages/${created.id}`);
    } catch (e) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setError(errorText(t, e));
    }
  };

  const ready =
    subject.trim().length >= 2 &&
    body.trim().length > 0 &&
    (mode === "team"
      ? !!teamId
      : picked.length >= (mode === "group" ? 2 : 1) && preview.data?.ok !== false);

  return (
    <View className="flex-1">
      <ScrollView
        automaticallyAdjustKeyboardInsets
        {...verticalScrollProps()}
        contentContainerClassName="gap-5 px-5 pb-10 pt-6"
        keyboardShouldPersistTaps="handled"
      >
        <Title>{t("mobile.messages.new")}</Title>
        {canGroup || canTeam ? (
          <View className="flex-row flex-wrap gap-2" accessibilityRole="tablist">
            <FilterChip
              label={t("mobile.messages.people")}
              selected={mode === "direct"}
              onPress={() => setMode("direct")}
            />
            {canGroup ? (
              <FilterChip
                label={t("mobile.messages.group")}
                selected={mode === "group"}
                onPress={() => setMode("group")}
              />
            ) : null}
            {canTeam ? (
              <FilterChip
                label={t("mobile.messages.wholeTeam")}
                selected={mode === "team"}
                onPress={() => setMode("team")}
              />
            ) : null}
          </View>
        ) : null}

        {mode === "team" ? (
          <View className="gap-2">
            <Eyebrow className="px-1">{t("mobile.messages.teamFallback")}</Eyebrow>
            <View className="flex-row flex-wrap gap-2">
              {targets.map((tg) => (
                <FilterChip
                  key={tg.teamId}
                  label={`${tg.label} · ${tg.recipients}`}
                  selected={teamId === tg.teamId}
                  onPress={() => setTeamId(tg.teamId)}
                />
              ))}
            </View>
            <View className="flex-row flex-wrap gap-2" accessibilityRole="radiogroup">
              <FilterChip
                label={t("mobile.messages.teamAnnouncement")}
                selected={teamKind === "announcement"}
                onPress={() => setTeamKind("announcement")}
              />
              <FilterChip
                label={t("mobile.messages.teamConversation")}
                selected={teamKind === "conversation"}
                onPress={() => setTeamKind("conversation")}
              />
            </View>
            <View className="flex-row items-start gap-2 px-1">
              <Icon as={teamKind === "conversation" ? Users : Megaphone} size={14} color="muted" />
              <Text className="flex-1 font-body text-xs text-muted">
                {teamKind === "conversation"
                  ? t("mobile.messages.teamConversationNote")
                  : t("mobile.messages.broadcastNote")}
              </Text>
            </View>
          </View>
        ) : (
          <View className="gap-2">
            {mode === "group" ? (
              <View className="flex-row items-start gap-2 px-1">
                <Icon as={Users} size={14} color="muted" />
                <Text className="flex-1 font-body text-xs text-muted">
                  {picked.length < 2
                    ? t("mobile.messages.groupNeedsTwo")
                    : t("mobile.messages.groupNote")}
                </Text>
              </View>
            ) : null}
            <TextField>
              <Label>{t("mobile.messages.to")}</Label>
              <Input
                value={q}
                onChangeText={setQ}
                testID="messagesNew.search"
                placeholder={t("mobile.messages.searchPlaceholder")}
                accessibilityLabel={t("mobile.messages.searchLabel")}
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
                      testID={`messagesNew.contact.${c.userId}`}
                      accessibilityLabel={t("mobile.messages.addContact", {
                        name: c.name,
                        detail: c.detail,
                      })}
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
          <Label>{t("mobile.messages.subject")}</Label>
          <Input
            value={subject}
            onChangeText={setSubject}
            testID="messagesNew.subject"
            placeholder={t("mobile.messages.subjectPlaceholder")}
            accessibilityLabel={t("mobile.messages.subject")}
            className="font-body"
          />
        </TextField>
        <TextField isRequired>
          <Label>{t("mobile.messages.message")}</Label>
          <TextArea
            ref={bodyRef}
            value={body}
            onChangeText={setBody}
            onFocus={() => setBodyFocused(true)}
            onBlur={() => setBodyFocused(false)}
            {...bodyInput}
            numberOfLines={5}
            testID="messagesNew.body"
            accessibilityLabel={t("mobile.messages.message")}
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
          testID="messagesNew.send"
          accessibilityLabel={t("mobile.messages.sendMessage")}
        >
          {pending ? <ButtonSpinner /> : null}
          <Button.Label className="font-body-semibold">
            {pending ? t("mobile.messages.sending") : t("mobile.messages.send")}
          </Button.Label>
        </Button>
      </ScrollView>
      {/* Formatting bar attached to the keyboard while the message body has focus (row 4.23). */}
      {bodyFocused ? (
        <View pointerEvents="box-none" className="absolute inset-x-0 bottom-0">
          <KeyboardStickyView>
            <View className="px-3 pb-2">
              <FormatBar onAction={applyFormat} />
            </View>
          </KeyboardStickyView>
        </View>
      ) : null}
    </View>
  );
}
