import type { MessageContact } from "@academorix/api";
import {
  useMessageContacts,
  useMessageInbox,
  useSendBroadcast,
  useStartThread,
  useThreadPreview,
} from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import * as Haptics from "@/lib/haptics";
import { router } from "expo-router";
import { Button, FieldError, Input, Label, TextArea, TextField } from "heroui-native";
import { Megaphone, ShieldCheck } from "lucide-react-native";
import { useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { KeyboardStickyView } from "react-native-keyboard-controller";

import { FilterChip } from "@/components/coach/filter-chip";
import { FormatBar, useTextFormat } from "@/components/keyboard-format-bar";
import { errorText } from "@/components/safety/labels";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { Icon } from "@/components/ui/icon";
import { SearchableMultiSelect } from "@/components/ui/searchable-multi-select";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { Title } from "@/components/ui/typography";
import { verticalScrollProps } from "@/lib/scroll";
import { useI18n } from "@/lib/i18n";

/*
 * New message (a formSheet). Pick people from your contacts — the server decides who they
 * are (families see their children's coaches and the academy office; staff see the
 * families they work with). Picking an athlete under 18 shows the automatic guardian copy
 * before sending. Head coaches can switch to a team broadcast.
 */
export default function NewMessage() {
  const { t } = useI18n();
  const inbox = useMessageInbox();
  const [mode, setMode] = useState<"direct" | "team">("direct");
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<MessageContact[]>([]);
  const [teamId, setTeamId] = useState<string | null>(null);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [bodyFocused, setBodyFocused] = useState(false);
  const { ref: bodyRef, apply: applyFormat, inputProps: bodyInput } = useTextFormat(body, setBody);
  const [error, setError] = useState<string | null>(null);
  const contacts = useMessageContacts(q, mode === "direct");
  const preview = useThreadPreview(picked.map((p) => p.userId as Id<"user">));
  const start = useStartThread();
  const broadcast = useSendBroadcast();
  const pending = start.isPending || broadcast.isPending;
  const targets = inbox.data?.broadcastTargets ?? [];

  // The picker hands back user ids in pick order; keep the contacts already chosen and take new
  // ones from the current search results (the server's answer, so only people it allows).
  const choose = (ids: string[]) =>
    setPicked((xs) =>
      ids.flatMap((id) => {
        const c =
          xs.find((x) => x.userId === id) ?? (contacts.data ?? []).find((x) => x.userId === id);
        return c ? [c] : [];
      }),
    );

  const submit = async () => {
    setError(null);
    try {
      const created =
        mode === "team"
          ? await broadcast.mutateAsync({ teamId: teamId ?? "", subject, body })
          : await start.mutateAsync({ userIds: picked.map((p) => p.userId), subject, body });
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
    (mode === "team" ? !!teamId : picked.length > 0 && preview.data?.ok !== false);

  return (
    <View className="flex-1">
      <ScrollView
        automaticallyAdjustKeyboardInsets
        {...verticalScrollProps()}
        contentContainerClassName="gap-5 px-5 pb-10 pt-6"
        keyboardShouldPersistTaps="handled"
      >
        <Title>{t("mobile.messages.new")}</Title>
        {inbox.data?.canBroadcast ? (
          <View className="flex-row gap-2" accessibilityRole="tablist">
            <FilterChip
              label={t("mobile.messages.people")}
              selected={mode === "direct"}
              onPress={() => setMode("direct")}
            />
            <FilterChip
              label={t("mobile.messages.wholeTeam")}
              selected={mode === "team"}
              onPress={() => setMode("team")}
            />
          </View>
        ) : null}

        {mode === "team" ? (
          <View className="gap-2">
            <SearchableSelect
              label={t("mobile.messages.teamFallback")}
              options={targets.map((tg) => ({
                value: tg.teamId,
                label: `${tg.label} · ${tg.recipients}`,
              }))}
              value={teamId}
              onChange={setTeamId}
              isRequired
            />
            <View className="flex-row items-start gap-2 px-1">
              <Icon as={Megaphone} size={14} color="muted" />
              <Text className="flex-1 font-body text-xs text-muted">
                {t("mobile.messages.broadcastNote")}
              </Text>
            </View>
          </View>
        ) : (
          <View className="gap-2">
            <SearchableMultiSelect
              label={t("mobile.messages.to")}
              testID="messagesNew.search"
              search={q}
              onSearchChange={setQ}
              searchPlaceholder={t("mobile.messages.searchPlaceholder")}
              searchLabel={t("mobile.messages.searchLabel")}
              removeLabel={(name) => t("mobile.messages.removeRecipient", { name })}
              value={picked.map((p) => ({ value: p.userId, label: p.name }))}
              onChange={choose}
              options={(contacts.data ?? []).map((c) => ({
                value: c.userId,
                label: c.name,
                description: c.detail,
                testID: `messagesNew.contact.${c.userId}`,
                accessibilityLabel: t("mobile.messages.addContact", {
                  name: c.name,
                  detail: c.detail,
                }),
              }))}
            />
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
