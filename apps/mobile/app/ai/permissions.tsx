import type { AiPermissionGroup, AiPermissionRow, AiPermissionsView } from "@academorix/api";
import { useAiPermissions, useSetAiPermissions } from "@academorix/api/react";
import type { AiPermissionId, AiPermissionPreset } from "@academorix/domain";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import { Switch } from "heroui-native";
import { Segment } from "heroui-native-pro";
import { Lock } from "lucide-react-native";
import { useState } from "react";
import { RefreshControl, ScrollView, Text, View } from "react-native";

import { AiPoster } from "@/components/ai/ai-poster";
import { Rise } from "@/components/ui/rise";
import { Eyebrow } from "@/components/ui/typography";
import * as Haptics from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { verticalScrollProps } from "@/lib/scroll";
import { useToast } from "@/lib/toast";
import { FormField } from "@/components/ui/form-field";

/*
 * AI permissions on mobile (plan ai-full-scope §14; Permissions artboard): what Academorix AI may
 * do for me, a form sheet opened from the AI settings sheet while the server lists the
 * Permissions tab (`ai.permissions`). A preset as a segmented control (Read only / Ask before
 * acting / Custom); Custom turns each row into a switch, with search and a count per group. Rows
 * the academy switched off are locked and say so (a word and an icon, never colour alone). Every
 * row, count and lock is the server's answer; this screen never decides what the AI may do.
 */

const PRESETS: readonly AiPermissionPreset[] = ["read_only", "ask_first", "custom"];
const P = "mobile.ai.permissions";
const key = (k: string) => `${P}.${k}` as AcademorixMessageKey;

export default function AiPermissionsSheet() {
  const { t } = useI18n();
  const q = useAiPermissions(true);
  return (
    <ScrollView
      {...verticalScrollProps()}
      contentContainerClassName="gap-6 px-5 pb-10 pt-8"
      refreshControl={
        <RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />
      }
    >
      <AiPoster
        index={0}
        testID="ai-permissions-poster"
        eyebrow={t("mobile.ai.name")}
        title={t("mobile.ai.permissions.title")}
        body={t(key("intro"))}
      />
      {q.data ? (
        <Body view={q.data} />
      ) : (
        <Text
          accessibilityLiveRegion="polite"
          className={`font-body text-sm ${q.isError ? "text-danger" : "text-muted"}`}
        >
          {q.isError ? t("mobile.ai.permissions.loadError") : t("mobile.ai.settings.loading")}
        </Text>
      )}
    </ScrollView>
  );
}

function Body({ view }: { view: AiPermissionsView }) {
  const { t } = useI18n();
  const { toast } = useToast();
  const set = useSetAiPermissions();
  const [search, setSearch] = useState("");
  const custom = view.preset === "custom";
  const label = (id: AiPermissionId) => t(key(`perm.${id}`));
  const q = search.trim().toLocaleLowerCase();
  const groups: AiPermissionGroup[] =
    custom && q
      ? view.groups
          .map((g) => ({
            ...g,
            permissions: g.permissions.filter((p) => label(p.id).toLocaleLowerCase().includes(q)),
          }))
          .filter((g) => g.permissions.length > 0)
      : [...view.groups];

  const save = (input: {
    preset: AiPermissionPreset;
    custom?: Partial<Record<AiPermissionId, boolean>>;
  }) => {
    void Haptics.selectionAsync();
    set.mutate(input, {
      onSuccess: () => {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        toast.show({ variant: "success", label: t(key("saved")) });
      },
      onError: (e) => {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        toast.show({
          variant: "danger",
          label: t("mobile.ai.settings.saveFailed"),
          ...(e instanceof Error ? { description: e.message } : {}),
        });
      },
    });
  };

  return (
    <>
      <Rise index={1} className="gap-2">
        <Text className="font-body-medium text-sm text-foreground">{t(key("preset"))}</Text>
        <Segment
          value={view.preset}
          onValueChange={(v: string) => save({ preset: v as AiPermissionPreset })}
          testID="ai-permissions-preset"
        >
          <Segment.Group>
            <Segment.ScrollView>
              <Segment.Indicator />
              {PRESETS.map((p) => (
                <Segment.Item key={p} value={p}>
                  <Segment.Label className="font-body-semibold">
                    {t(key(`preset.${p}`))}
                  </Segment.Label>
                </Segment.Item>
              ))}
            </Segment.ScrollView>
          </Segment.Group>
        </Segment>
        <Text className="font-body text-xs text-muted">{t(key(`preset.${view.preset}.hint`))}</Text>
      </Rise>

      {view.lockedByAcademy > 0 ? (
        <Rise index={2} className="flex-row items-center gap-2">
          <View
            accessible
            accessibilityRole="text"
            className="flex-1 flex-row items-center gap-2"
            testID="ai-permissions-locked"
          >
            <Lock size={16} className="text-muted" />
            <Text className="flex-1 font-body text-sm text-foreground">
              {t(key("lockedSummary"), { count: view.lockedByAcademy })}
            </Text>
          </View>
        </Rise>
      ) : null}

      {custom ? (
        <FormField
          label={t(key("search"))}
          hideLabel
          testID="ai-permissions-search"
          value={search}
          onChangeText={setSearch}
          placeholder={t(key("search"))}
          inputClassName="font-body"
          inputProps={{ returnKeyType: "search" }}
        />
      ) : null}

      {groups.length ? (
        groups.map((g, gi) => (
          <Rise key={g.id} index={3 + gi} className="gap-2">
            <View className="flex-row items-baseline justify-between gap-2">
              <Eyebrow>{t(key(`group.${g.id}`))}</Eyebrow>
              <Text className="font-body text-xs text-muted">
                {t(key("count"), { allowed: g.allowed, total: g.total })}
              </Text>
            </View>
            <View className="gap-3 rounded-2xl bg-surface px-4 py-3">
              {g.permissions.map((p) => (
                <Row
                  key={p.id}
                  row={p}
                  label={label(p.id)}
                  custom={custom}
                  onToggle={(on) => save({ preset: "custom", custom: { [p.id]: on } })}
                />
              ))}
            </View>
          </Rise>
        ))
      ) : (
        <Text accessibilityLiveRegion="polite" className="font-body text-sm text-muted">
          {t(key("noMatch"))}
        </Text>
      )}

      <Text className="border-t border-separator pt-3 font-body text-xs text-muted">
        {t(key("never"))}
      </Text>
    </>
  );
}

function Row({
  row,
  label,
  custom,
  onToggle,
}: {
  row: AiPermissionRow;
  label: string;
  custom: boolean;
  onToggle: (on: boolean) => void;
}) {
  const { t } = useI18n();
  const locked = row.locked !== null;
  const state = locked
    ? t(key("state.locked"))
    : row.allowed
      ? t(key("state.on"))
      : t(key("state.off"));
  const notes = [row.kind === "act" ? t(key("approval")) : null, locked ? t(key("locked")) : null]
    .filter((x): x is string => !!x)
    .join(" · ");
  return (
    <View className="min-h-11 flex-row items-center justify-between gap-3">
      <View className="flex-1">
        <Text className="font-body-medium text-sm text-foreground">{label}</Text>
        {notes ? <Text className="font-body text-xs text-muted">{notes}</Text> : null}
        <View className="mt-0.5 flex-row items-center gap-1">
          {locked ? <Lock size={12} className="text-muted" /> : null}
          <Text className="font-body text-xs text-muted">{state}</Text>
        </View>
      </View>
      <Switch
        isSelected={locked ? false : custom ? row.chosen : row.allowed}
        isDisabled={!custom || locked}
        onSelectedChange={onToggle}
        accessibilityLabel={label}
        accessibilityHint={notes || undefined}
        testID={`ai-permission-${row.id}`}
      />
    </View>
  );
}
