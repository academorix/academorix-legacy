import { useAssistantThreads } from "@academorix/api/react";
import { Button, PressableFeedback, Spinner } from "heroui-native";
import { Check, ChevronLeft, MessageSquare, Pencil, Plus, Trash2, X } from "lucide-react-native";
import { useState } from "react";
import { Alert, Text, View } from "react-native";

import { Icon } from "@/components/ui/icon";
import { Eyebrow } from "@/components/ui/typography";
import { relativeFromNow } from "@/lib/format";
import * as Haptics from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { FormField } from "@/components/ui/form-field";

/*
 * Saved conversations in the assistant sheet (`ai.threads`, docs/standards/ui.md "Assistant
 * answers"): the person's own list with "+ New chat", and the open conversation's title with
 * Rename (inline, 1–80 characters) and Delete (a native destructive confirm). The list is empty
 * while the flag is off; the server owns every rule.
 */

export function ThreadList({
  currentId,
  onBack,
  onNew,
  onOpen,
}: {
  currentId: string | null;
  onBack: () => void;
  onNew: () => void;
  onOpen: (id: string) => void;
}) {
  const { t } = useI18n();
  const threads = useAssistantThreads();
  const list = threads.data?.threads ?? [];
  return (
    <View className="gap-3">
      <View className="flex-row items-center justify-between gap-2">
        <Button
          size="sm"
          variant="ghost"
          accessibilityLabel={t("mobile.ai.threads.back")}
          onPress={onBack}
        >
          <Icon as={ChevronLeft} mirror size={16} />
          <Button.Label className="font-body-semibold">{t("mobile.ai.threads.back")}</Button.Label>
        </Button>
        <Button
          size="sm"
          variant="secondary"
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
      {threads.isPending ? (
        <View accessibilityLiveRegion="polite" className="flex-row items-center gap-2 py-2">
          <Spinner size="sm" />
          <Text className="font-body text-sm text-muted">{t("mobile.ai.threads.loading")}</Text>
        </View>
      ) : threads.isError ? (
        <View className="gap-2">
          <Text className="font-body text-sm text-foreground">
            {t("mobile.ai.threads.listFailed")}
          </Text>
          <Button
            size="sm"
            variant="secondary"
            accessibilityLabel={t("mobile.ai.retry")}
            className="self-start"
            onPress={() => void threads.refetch()}
          >
            <Button.Label className="font-body-semibold">{t("mobile.ai.retry")}</Button.Label>
          </Button>
        </View>
      ) : list.length === 0 ? (
        <Text className="font-body text-sm text-muted">{t("mobile.ai.threads.empty")}</Text>
      ) : (
        <View className="gap-2">
          {list.map((th) => {
            const meta = `${t("mobile.ai.threads.messages", { count: th.messageCount })} · ${relativeFromNow(th.lastMessageAt)}`;
            const current = th.id === currentId;
            return (
              <PressableFeedback
                key={th.id}
                accessibilityRole="button"
                accessibilityLabel={t("mobile.ai.threads.open", { title: th.title })}
                accessibilityHint={meta}
                accessibilityState={{ selected: current }}
                onPress={() => {
                  void Haptics.selectionAsync();
                  onOpen(th.id);
                }}
                className={`flex-row items-center gap-3 rounded-md border bg-surface px-4 py-3 ${current ? "border-foreground" : "border-border"}`}
              >
                <Icon as={MessageSquare} size={18} color="muted" />
                <View className="flex-1">
                  <Text numberOfLines={1} className="font-body-medium text-base text-foreground">
                    {th.title}
                  </Text>
                  <Text className="font-body text-xs text-muted">{meta}</Text>
                </View>
                {current ? <Icon as={Check} size={16} color="foreground" /> : null}
              </PressableFeedback>
            );
          })}
        </View>
      )}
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
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(title);
  const [saving, setSaving] = useState(false);
  const clean = draft.trim();
  const valid = clean.length >= 1 && clean.length <= 80;

  const save = async () => {
    if (!valid || saving) return;
    if (clean === title) return setEditing(false);
    setSaving(true);
    try {
      await onRename(clean);
      setEditing(false);
    } catch {
      /* the hook showed the server's message; keep the editor open */
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = () =>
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

  if (editing)
    return (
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
          isDisabled={!valid || saving}
          accessibilityLabel={t("mobile.ai.threads.save")}
          onPress={() => void save()}
        >
          <Icon as={Check} size={16} color="accent-foreground" />
        </Button>
        <Button
          isIconOnly
          size="sm"
          variant="ghost"
          accessibilityLabel={t("mobile.ai.threads.cancel")}
          onPress={() => {
            setDraft(title);
            setEditing(false);
          }}
        >
          <Icon as={X} size={16} />
        </Button>
      </View>
    );

  return (
    <View className="flex-row items-center gap-1">
      <Text
        numberOfLines={1}
        accessibilityRole="header"
        className="flex-1 font-body-semibold text-sm text-foreground"
      >
        {title}
      </Text>
      <Button
        isIconOnly
        size="sm"
        variant="ghost"
        accessibilityLabel={t("mobile.ai.threads.rename")}
        onPress={() => {
          setDraft(title);
          setEditing(true);
        }}
      >
        <Icon as={Pencil} size={16} color="muted" />
      </Button>
      <Button
        isIconOnly
        size="sm"
        variant="ghost"
        accessibilityLabel={t("mobile.ai.threads.delete")}
        onPress={confirmDelete}
      >
        <Icon as={Trash2} size={16} color="danger" />
      </Button>
    </View>
  );
}
