import { useAssistantThreads } from "@academorix/api/react";
import { Button, PressableFeedback, Spinner } from "heroui-native";
import { SwipeableRow } from "heroui-native-pro";
import { Check, ChevronLeft, MessageSquare, Pencil, Plus, Trash2, X } from "lucide-react-native";
import { useState } from "react";
import { Alert, Text, View } from "react-native";

import { Empty } from "@/src/components/ui/empty";
import { Icon } from "@/src/components/ui/icon";
import { Eyebrow } from "@/src/components/ui/typography";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { relativeFromNow } from "@/src/functions/format.function";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { memberText } from "@/src/functions/member-text.function";

import { NeedsConnection, ReadFailed } from "../read-failed";
import { FormField } from "@/src/components/ui/form-field";

/*
 * Saved conversations in the assistant sheet (`ai.threads`, apps/academorix/docs/src/internal/standards/ui.md "Assistant
 * answers"): the person's own list with "+ New chat", and the open conversation's title with
 * Rename (inline, 1–80 characters) and Delete (a native destructive confirm). In the list
 * (board AssistantPhone, ACA-3880) a row deletes with a swipe (the end rail's Delete, then the same
 * confirm) and renames with press and hold (the same inline editor in place of the row); screen
 * readers get both as row actions. The list is empty while the flag is off; the server owns every rule.
 */

type Translate = ReturnType<typeof useI18n>["t"];

/** The native destructive confirm before a conversation is deleted for good. */
function confirmDelete(t: Translate, title: string, onDelete: () => void) {
  Alert.alert(t("mobile.ai.threads.deleteTitle", { title }), t("mobile.ai.threads.deleteBody"), [
    { text: t("mobile.ai.threads.cancel"), style: "cancel" },
    {
      text: t("mobile.ai.threads.deleteConfirm"),
      style: "destructive",
      onPress: () => {
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        onDelete();
      },
    },
  ]);
}

export function ThreadList({
  currentId,
  onBack,
  onNew,
  onOpen,
  onRename,
  onDelete,
}: {
  currentId: string | null;
  onBack: () => void;
  onNew: () => void;
  onOpen: (id: string) => void;
  /** Throws when the server refused (the editor stays open). */
  onRename: (id: string, title: string) => Promise<void>;
  onDelete: (id: string) => void;
}) {
  const { t } = useI18n();
  const online = useIsOnline();
  const threads = useAssistantThreads();
  const list = threads.data?.threads ?? [];
  return (
    <View className="gap-3">
      <View className="flex-row items-center justify-between gap-2">
        <Button
          size="sm"
          variant="ghost"
          className="min-h-11"
          accessibilityLabel={t("mobile.ai.threads.back")}
          onPress={onBack}
        >
          <Icon as={ChevronLeft} mirror size={16} />
          <Button.Label className="font-body-semibold">{t("mobile.ai.threads.back")}</Button.Label>
        </Button>
        <Button
          size="sm"
          variant="secondary"
          className="min-h-11"
          accessibilityLabel={t("mobile.ai.threads.new")}
          onPress={() => {
            void Haptics.selectionAsync();
            onNew();
          }}
        >
          <Icon as={Plus} size={16} />
          <Button.Label className="font-body-semibold">{t("mobile.ai.threads.new")}</Button.Label>
        </Button>
      </View>
      <Eyebrow>{t("mobile.ai.threads.saved")}</Eyebrow>
      {threads.data === undefined ? (
        threads.isError || !online ? (
          <ReadFailed
            testID="ai-threads-error"
            title={t("mobile.ai.state.conversationsFailedTitle")}
            error={threads.error}
            online={online}
            onRetry={() => void threads.refetch()}
          />
        ) : (
          <View accessibilityLiveRegion="polite" className="flex-row items-center gap-2 py-2">
            <Spinner size="sm" />
            <Text className="font-body text-sm text-muted">
              {t("mobile.ai.state.conversationsLoading")}
            </Text>
          </View>
        )
      ) : list.length === 0 ? (
        <Empty
          compact
          icon={MessageSquare}
          testID="ai-threads-empty"
          title={t("mobile.ai.threads.empty")}
          description={t("mobile.ai.state.conversationsEmptyBody")}
        />
      ) : (
        <View className="gap-2">
          {list.map((th) => (
            <ThreadRow
              key={th.id}
              id={th.id}
              title={th.title}
              meta={`${t("mobile.ai.threads.messages", { count: th.messageCount })} · ${relativeFromNow(th.lastMessageAt)}`}
              current={th.id === currentId}
              onOpen={onOpen}
              onRename={onRename}
              onDelete={onDelete}
            />
          ))}
        </View>
      )}
    </View>
  );
}

/**
 * One saved conversation: tap opens it, press and hold renames it in place, a swipe toward the end
 * edge shows Delete (confirmed). Offline the swipe is off and the editor says it needs a connection.
 */
function ThreadRow({
  id,
  title,
  meta,
  current,
  onOpen,
  onRename,
  onDelete,
}: {
  id: string;
  title: string;
  meta: string;
  current: boolean;
  onOpen: (id: string) => void;
  onRename: (id: string, title: string) => Promise<void>;
  onDelete: (id: string) => void;
}) {
  const { t } = useI18n();
  const online = useIsOnline();
  const [editing, setEditing] = useState(false);

  if (editing)
    return (
      <TitleEditor
        title={title}
        testID={`ai-thread-rename-${id}`}
        onSave={(next) => onRename(id, next)}
        onClose={() => setEditing(false)}
      />
    );

  const startRename = () => {
    void Haptics.selectionAsync();
    setEditing(true);
  };
  const askDelete = () => confirmDelete(t, title, () => onDelete(id));

  return (
    <SwipeableRow
      variant="standalone"
      isDisabled={!online}
      testID={`ai-thread-row-${id}`}
      accessibilityOpenEndActionsLabel={t("mobile.ai.threads.swipeOpen")}
      accessibilityCloseActionsLabel={t("mobile.ai.threads.swipeClose")}
    >
      <SwipeableRow.Actions side="end">
        <SwipeableRow.Action
          variant="danger"
          accessibilityLabel={t("mobile.ai.threads.delete")}
          onPress={askDelete}
        >
          {t("mobile.ai.threads.delete")}
        </SwipeableRow.Action>
      </SwipeableRow.Actions>
      <SwipeableRow.Content>
        <PressableFeedback
          accessibilityRole="button"
          accessibilityLabel={t("mobile.ai.threads.open", { title })}
          accessibilityHint={meta}
          accessibilityState={{ selected: current }}
          accessibilityActions={[
            { name: "rename", label: t("mobile.ai.threads.rename") },
            ...(online ? [{ name: "delete", label: t("mobile.ai.threads.delete") }] : []),
          ]}
          onAccessibilityAction={(e) => {
            if (e.nativeEvent.actionName === "rename") startRename();
            if (e.nativeEvent.actionName === "delete" && online) askDelete();
          }}
          onPress={() => {
            void Haptics.selectionAsync();
            onOpen(id);
          }}
          onLongPress={startRename}
          className={`flex-row items-center gap-3 rounded-md border bg-surface px-4 py-3 ${current ? "border-foreground" : "border-border"}`}
        >
          <Icon as={MessageSquare} size={18} color="muted" />
          <View className="flex-1">
            <Text numberOfLines={1} className="font-body-medium text-base text-foreground">
              {memberText(title)}
            </Text>
            <Text className="font-body text-xs text-muted">{meta}</Text>
          </View>
          {current ? <Icon as={Check} size={16} color="foreground" /> : null}
        </PressableFeedback>
      </SwipeableRow.Content>
    </SwipeableRow>
  );
}

/** The inline title editor (1–80 characters) shared by the open conversation and a list row. */
function TitleEditor({
  title,
  testID,
  onSave,
  onClose,
}: {
  title: string;
  testID?: string;
  /** Throws when the server refused (the editor stays open). */
  onSave: (title: string) => Promise<void>;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const online = useIsOnline();
  const [draft, setDraft] = useState(title);
  const [saving, setSaving] = useState(false);
  const clean = draft.trim();
  const valid = clean.length >= 1 && clean.length <= 80;

  const save = async () => {
    if (!valid || saving || !online) return;
    if (clean === title) return onClose();
    setSaving(true);
    try {
      await onSave(clean);
      onClose();
    } catch {
      /* the hook showed the server's message; keep the editor open */
    } finally {
      setSaving(false);
    }
  };

  return (
    <View className="gap-2" testID={testID}>
      <View className="flex-row items-center gap-2">
        <FormField
          label={t("mobile.ai.threads.renameLabel")}
          hideLabel
          className="flex-1"
          invalid={!valid}
          value={draft}
          onChangeText={setDraft}
          inputClassName="font-body"
          inputProps={{
            maxLength: 80,
            autoFocus: true,
            returnKeyType: "done",
            onSubmitEditing: () => void save(),
          }}
        />
        <Button
          isIconOnly
          size="sm"
          className="size-11"
          isDisabled={!valid || saving || !online}
          accessibilityLabel={t("mobile.ai.threads.save")}
          onPress={() => void save()}
        >
          <Icon as={Check} size={16} color="accent-foreground" />
        </Button>
        <Button
          isIconOnly
          size="sm"
          variant="ghost"
          className="size-11"
          accessibilityLabel={t("mobile.ai.threads.cancel")}
          onPress={onClose}
        >
          <Icon as={X} size={16} />
        </Button>
      </View>
      {!online ? <NeedsConnection testID="ai-thread-rename-offline" /> : null}
    </View>
  );
}

/** The open conversation's title with Rename (inline) and Delete (confirmed). */
export function ThreadTitle({
  title,
  onRename,
  onDelete,
}: {
  title: string;
  /** Throws when the server refused (the editor stays open). */
  onRename: (title: string) => Promise<void>;
  onDelete: () => void;
}) {
  const { t } = useI18n();
  const online = useIsOnline();
  const [editing, setEditing] = useState(false);

  if (editing)
    return <TitleEditor title={title} onSave={onRename} onClose={() => setEditing(false)} />;

  return (
    <View className="gap-1">
      <View className="flex-row items-center gap-1">
        <Text
          numberOfLines={1}
          accessibilityRole="header"
          className="flex-1 font-body-semibold text-sm text-foreground"
        >
          {memberText(title)}
        </Text>
        <Button
          isIconOnly
          size="sm"
          variant="ghost"
          className="size-11"
          accessibilityLabel={t("mobile.ai.threads.rename")}
          onPress={() => setEditing(true)}
        >
          <Icon as={Pencil} size={16} color="muted" />
        </Button>
        <Button
          isIconOnly
          size="sm"
          variant="ghost"
          className="size-11"
          isDisabled={!online}
          accessibilityLabel={t("mobile.ai.threads.delete")}
          onPress={() => confirmDelete(t, title, onDelete)}
        >
          <Icon as={Trash2} size={16} color="danger" />
        </Button>
      </View>
      {!online ? <NeedsConnection testID="ai-thread-delete-offline" /> : null}
    </View>
  );
}
