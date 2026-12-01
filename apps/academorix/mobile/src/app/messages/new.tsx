import type { MessageContact, ThreadMemberView } from "@academorix/api";
import {
  useMessageContacts,
  useMessageInbox,
  useSendBroadcast,
  useStartGroup,
  useStartThread,
  useThreadPreview,
} from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import * as Haptics from "@/src/functions/haptics.function";
import { router } from "expo-router";
import { Button } from "heroui-native";
import { Megaphone, ShieldCheck, Users } from "lucide-react-native";
import { useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { KeyboardStickyView } from "react-native-keyboard-controller";

import { FormatBar, useTextFormat } from "@/src/components/keyboard-format-bar/keyboard-format-bar";
import { MemberFace } from "@/src/components/messages/faces";
import { memberRoleLine, viewerIsStaff } from "@/src/components/messages/member-role-line";
import { errorText } from "@/src/functions/error-text.function";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { Icon } from "@/src/components/ui/icon";
import { Pill } from "@/src/components/ui/pill";
import { Rise } from "@/src/components/ui/rise";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { SearchableMultiSelect } from "@/src/components/ui/searchable-multi-select";
import { SearchableSelect } from "@/src/components/ui/searchable-select";
import { optionsQueryState } from "@/src/components/ui/searchable-state";
import { Title } from "@/src/components/ui/typography";
import { ViewSegment } from "@/src/components/ui/view-segment";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { verticalScrollProps } from "@/src/functions/scroll.function";
import { sendBlockFor } from "@/src/components/messages/send-gate";
import { useI18n } from "@/src/components/i18n/i18n";
import { useSignedIn } from "@/src/components/session/session";
import { FormError, FormField } from "@/src/components/ui/form-field";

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
  // New threads, groups and announcements are never queued: offline, Send waits for a connection.
  const online = useIsOnline();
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
  const { me } = useSignedIn();
  const contacts = useMessageContacts(q, mode !== "team");
  const preview = useThreadPreview(
    picked.map((p) => p.userId as Id<"user">),
    mode === "group",
  );
  // The role line names a child or a team: staff read it, a family reads only their own (M5). The
  // thread header rule: the viewer is staff when the server's own entry for them in this (planned)
  // thread is of kind staff, never from the session's staff profile (a coach writing about their own
  // child is a guardian in that thread). A preview is never an oversight read.
  const staffViewer = viewerIsStaff(
    { members: preview.data?.members ?? [], oversight: false },
    me.user.id,
  );
  const roleOf = (m: ThreadMemberView) => {
    const line = memberRoleLine(m, me.user.id, staffViewer);
    return line.kind === "detail"
      ? line.text
      : line.kind === "guardian"
        ? t("mobile.messages.guardian")
        : "";
  };
  const start = useStartThread();
  const broadcast = useSendBroadcast();
  const group = useStartGroup();
  const pending = start.isPending || broadcast.isPending || group.isPending;
  const targets = inbox.data?.broadcastTargets ?? [];
  const canGroup = inbox.data?.canGroup ?? false;
  const canTeam = (inbox.data?.canBroadcast ?? false) && targets.length > 0;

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

  // Sent only after the recipient preview (with the automatic guardian copy) was read and is fine.
  const block = sendBlockFor({ mode, pickedCount: picked.length, preview });
  const ready =
    subject.trim().length >= 2 &&
    body.trim().length > 0 &&
    (mode === "team" ? !!teamId : block === null);

  return (
    <View className="flex-1">
      <ScrollView
        automaticallyAdjustKeyboardInsets
        {...verticalScrollProps()}
        contentContainerClassName="gap-5 px-5 pb-10 pt-6"
        keyboardShouldPersistTaps="handled"
      >
        <ToneGlow height={200} />
        <Rise index={0}>
          <Title>{t("mobile.messages.new")}</Title>
        </Rise>
        {canGroup || canTeam ? (
          <ViewSegment
            testID="messagesNew.mode"
            accessibilityLabel={t("mobile.messages.new")}
            options={[
              { value: "direct", label: t("mobile.messages.people") },
              ...(canGroup ? [{ value: "group" as const, label: t("mobile.messages.group") }] : []),
              ...(canTeam
                ? [{ value: "team" as const, label: t("mobile.messages.wholeTeam") }]
                : []),
            ]}
            value={mode}
            onChange={setMode}
          />
        ) : null}

        {mode === "team" ? (
          <View className="gap-2">
            <SearchableSelect
              {...optionsQueryState(inbox)}
              label={t("mobile.messages.teamFallback")}
              options={targets.map((tg) => ({
                value: tg.teamId,
                label: `${tg.label} · ${tg.recipients}`,
              }))}
              value={teamId}
              onChange={setTeamId}
              isRequired
            />
            <ViewSegment
              testID="messagesNew.teamKind"
              accessibilityLabel={t("mobile.messages.teamFallback")}
              options={[
                { value: "announcement" as const, label: t("mobile.messages.teamAnnouncement") },
                { value: "conversation" as const, label: t("mobile.messages.teamConversation") },
              ]}
              value={teamKind}
              onChange={setTeamKind}
            />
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
            <SearchableMultiSelect
              {...optionsQueryState(contacts)}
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
              <View
                testID="messagesNew.notice"
                className="flex-row items-start gap-2 rounded-lg border border-border bg-surface p-3"
              >
                <Icon as={ShieldCheck} size={16} color="muted" />
                <Text className="flex-1 font-body text-sm text-foreground">
                  {preview.data.notice}
                </Text>
              </View>
            ) : null}
            {/* Who will see it, with the automatic guardian copy named (the server's list). */}
            {picked.length > 0 && preview.data?.members.length ? (
              <View
                testID="messagesNew.willSee"
                className="gap-3 rounded-lg border border-border bg-surface p-3"
              >
                <Text
                  accessibilityRole="header"
                  className="font-body-semibold text-sm text-foreground"
                >
                  {t("mobile.messages.willSee")}
                </Text>
                {preview.data.members.map((m) => {
                  const role = roleOf(m);
                  return (
                    <View
                      key={m.userId}
                      accessible
                      accessibilityLabel={`${m.name}${role ? `, ${role}` : ""}${m.copied ? `, ${t("mobile.messages.guardianCopied")}` : ""}`}
                      className="flex-row items-center gap-3"
                    >
                      <MemberFace m={m} size="sm" />
                      <View className="min-w-0 flex-1 gap-0.5">
                        <Text
                          numberOfLines={1}
                          className="font-body-semibold text-sm text-foreground"
                        >
                          {m.name}
                        </Text>
                        {role ? (
                          <Text numberOfLines={2} className="font-body text-xs text-muted">
                            {role}
                          </Text>
                        ) : null}
                      </View>
                      {m.copied ? (
                        <Pill
                          label={t("mobile.messages.guardianCopied")}
                          tone="info"
                          icon={ShieldCheck}
                          rowHeight
                        />
                      ) : null}
                    </View>
                  );
                })}
              </View>
            ) : null}
            {block === "checking" ? (
              <Text
                testID="messagesNew.previewChecking"
                className="px-1 font-body text-sm text-muted"
              >
                {t("mobile.messages.state.previewChecking")}
              </Text>
            ) : null}
            {preview.isError ? (
              <Text
                testID="messagesNew.previewError"
                className="px-1 font-body text-sm text-danger"
              >
                {t("mobile.messages.state.previewFailed")}
              </Text>
            ) : null}
            {preview.data && !preview.data.ok ? (
              <Text className="px-1 font-body-semibold text-sm text-danger">
                {preview.data.reason}
              </Text>
            ) : null}
          </View>
        )}

        <FormField
          label={t("mobile.messages.subject")}
          required
          value={subject}
          onChangeText={setSubject}
          testID="messagesNew.subject"
          placeholder={t("mobile.messages.subjectPlaceholder")}
          accessibilityLabel={t("mobile.messages.subject")}
          inputClassName="font-body"
        />
        <FormField
          label={t("mobile.messages.message")}
          required
          multiline
          rows={5}
          inputRef={bodyRef}
          value={body}
          onChangeText={setBody}
          testID="messagesNew.body"
          accessibilityLabel={t("mobile.messages.message")}
          inputClassName="font-body"
          inputProps={{
            onFocus: () => setBodyFocused(true),
            onBlur: () => setBodyFocused(false),
            ...bodyInput,
          }}
        />
        {error ? <FormError>{error}</FormError> : null}
        {!online ? (
          <Text className="px-1 font-body text-sm text-muted" testID="messagesNew.offline">
            {t("mobile.offline.needsConnection")}
          </Text>
        ) : null}
        <Button
          size="lg"
          isDisabled={!ready || pending || !online}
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
