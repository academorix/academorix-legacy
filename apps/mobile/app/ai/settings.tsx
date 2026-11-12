import { useTrack } from "@academorix/analytics/native";
import type { AiLength, AiReplyLanguage, AiTone, SidekickSettings } from "@academorix/api";
import {
  useAssistantAvailability,
  useAssistantThreads,
  useConsentCenter,
  useFamilySafety,
  useResetAiHints,
  useSetAiPreferences,
  useSidekickSettings,
} from "@academorix/api/react";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import { router } from "expo-router";
import { Button, Switch } from "heroui-native";
import { Segment } from "heroui-native-pro";
import {
  ChartNoAxesColumn,
  MessageSquare,
  PlugZap,
  ShieldCheck,
  SlidersHorizontal,
} from "lucide-react-native";
import { ScrollView, Text, View } from "react-native";

import { AiMark } from "@/components/ui/ai-mark";
import { LinkRow, RowGroup } from "@/components/safety/link-row";
import { Eyebrow, Title } from "@/components/ui/typography";
import { relativeFromNow } from "@/lib/format";
import * as Haptics from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { verticalScrollProps } from "@/lib/scroll";
import { useToast } from "@/lib/toast";

const errorMessage = (e: unknown): string | undefined =>
  e instanceof Error ? e.message : undefined;

/*
 * The Sidekick settings on mobile (plan ai-full-scope §4; Coach / Parent / Sidekick artboards), a
 * form sheet opened from the assistant sheet's gear. What shows is the server's answer
 * (`GET /assistant/sidekick`, `ai.sidekick.settings`): reply tone / length / language
 * (`ai.preferences`), dictation (`ai.dictation`), "Suggest AI on tasks" + Reset (`ai.hints`), a
 * guardian's children's AI consent summary (read from safety, changed only in the Consent Centre)
 * and the conversations (`ai.threads`). Never a client role check.
 */
export default function SidekickSettingsSheet() {
  const { t } = useI18n();
  const q = useSidekickSettings(true);
  return (
    <ScrollView {...verticalScrollProps()} contentContainerClassName="gap-6 px-5 pb-10 pt-8">
      <View className="flex-row items-center gap-2">
        <AiMark size={22} />
        <Title>{t("mobile.ai.settings.title")}</Title>
      </View>
      {q.data ? (
        <Body settings={q.data} />
      ) : q.isError ? (
        <Text accessibilityLiveRegion="polite" className="font-body text-sm text-danger">
          {errorMessage(q.error) ?? t("mobile.ai.settings.loadFailed")}
        </Text>
      ) : (
        <Text accessibilityLiveRegion="polite" className="font-body text-sm text-muted">
          {t("mobile.ai.settings.loading")}
        </Text>
      )}
    </ScrollView>
  );
}

function Body({ settings }: { settings: SidekickSettings }) {
  const { t } = useI18n();
  const track = useTrack();
  const { toast } = useToast();
  const set = useSetAiPreferences();
  const reset = useResetAiHints();
  // Outside assistants: a guardian's Connected apps, only from the server's features answer.
  const connectors = !!useAssistantAvailability(settings.guardian).data?.features?.connectors;
  const p = settings.preferences;
  const failed = (e: unknown) => {
    const description = errorMessage(e);
    toast.show({
      variant: "danger",
      label: t("mobile.ai.settings.saveFailed"),
      ...(description ? { description } : {}),
    });
  };

  const save = (
    input: Parameters<typeof set.mutate>[0],
    setting: "tone" | "length" | "language" | "dictation" | "suggest_hints",
    value:
      | "friendly"
      | "formal"
      | "short"
      | "detailed"
      | "auto"
      | "en"
      | "ar"
      | "ru"
      | "on"
      | "off",
  ) => {
    void Haptics.selectionAsync();
    set.mutate(input, {
      onSuccess: () => track("ai_settings_changed", { setting, value, surface: "mobile" }),
      onError: failed,
    });
  };

  return (
    <>
      {p ? (
        <View className="gap-4">
          <Eyebrow>{t("mobile.ai.settings.answers")}</Eyebrow>
          <Choice<AiTone>
            label={t("mobile.ai.settings.tone")}
            value={p.tone}
            options={[
              ["friendly", "mobile.ai.settings.tone.friendly"],
              ["formal", "mobile.ai.settings.tone.formal"],
            ]}
            onChange={(tone) => save({ tone }, "tone", tone)}
          />
          <Choice<AiLength>
            label={t("mobile.ai.settings.length")}
            value={p.length}
            options={[
              ["short", "mobile.ai.settings.length.short"],
              ["detailed", "mobile.ai.settings.length.detailed"],
            ]}
            onChange={(length) => save({ length }, "length", length)}
          />
          <Choice<AiReplyLanguage>
            label={t("mobile.ai.settings.language")}
            value={p.language}
            options={[
              ["auto", "mobile.ai.settings.language.auto"],
              ["en", "mobile.ai.settings.language.en"],
              ["ar", "mobile.ai.settings.language.ar"],
              ["ru", "mobile.ai.settings.language.ru"],
            ]}
            onChange={(language) => save({ language }, "language", language)}
          />
        </View>
      ) : null}

      {settings.dictation !== null ? (
        <Toggle
          label={t("mobile.ai.settings.dictation")}
          hint={t("mobile.ai.settings.dictationHint")}
          value={settings.dictation}
          onChange={(on) => save({ dictation: on }, "dictation", on ? "on" : "off")}
        />
      ) : null}

      {settings.suggestHints !== null ? (
        <View className="gap-2">
          <Toggle
            label={t("mobile.ai.settings.suggest")}
            hint={t("mobile.ai.settings.suggestHint")}
            value={settings.suggestHints}
            onChange={(on) => save({ suggestHints: on }, "suggest_hints", on ? "on" : "off")}
          />
          <Button
            size="sm"
            variant="secondary"
            className="self-start"
            accessibilityLabel={t("mobile.ai.settings.resetHints")}
            onPress={() =>
              reset.mutate(undefined, {
                onSuccess: () => {
                  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                  track("ai_settings_changed", { setting: "hints_reset", surface: "mobile" });
                  toast.show({ variant: "success", label: t("mobile.ai.settings.resetDone") });
                },
                onError: failed,
              })
            }
          >
            <Button.Label className="font-body-semibold">
              {t("mobile.ai.settings.resetHints")}
            </Button.Label>
          </Button>
        </View>
      ) : null}

      {settings.guardian ? <ChildrenConsent /> : null}

      <View className="gap-2">
        <Eyebrow>{t("mobile.ai.settings.more")}</Eyebrow>
        <RowGroup>
          {settings.tabs.includes("permissions") ? (
            <LinkRow
              first
              icon={SlidersHorizontal}
              title={t("mobile.ai.permissions.row")}
              onPress={() => router.push("/ai/permissions")}
            />
          ) : null}
          <LinkRow
            first={!settings.tabs.includes("permissions")}
            icon={ChartNoAxesColumn}
            title={t("mobile.ai.settings.usage")}
            onPress={() => router.push("/ai/usage")}
          />
          {settings.guardian && connectors ? (
            <LinkRow
              icon={PlugZap}
              title={t("mobile.ai.connectors.row")}
              onPress={() => router.push("/ai/connected-apps")}
            />
          ) : null}
          <LinkRow
            icon={ShieldCheck}
            title={t("mobile.ai.settings.privacy")}
            onPress={() => router.push("/consent")}
          />
        </RowGroup>
      </View>

      {settings.tabs.includes("history") ? <Conversations /> : null}
    </>
  );
}

function Choice<V extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: V;
  options: readonly (readonly [V, AcademorixMessageKey])[];
  onChange: (v: V) => void;
}) {
  const { t } = useI18n();
  return (
    <View className="gap-2">
      <Text className="font-body-medium text-sm text-foreground">{label}</Text>
      <Segment value={value} onValueChange={(v: string) => onChange(v as V)}>
        <Segment.Group>
          <Segment.ScrollView>
            <Segment.Indicator />
            {options.map(([v, key]) => (
              <Segment.Item key={v} value={v}>
                <Segment.Label className="font-body-semibold">{t(key)}</Segment.Label>
              </Segment.Item>
            ))}
          </Segment.ScrollView>
        </Segment.Group>
      </Segment>
    </View>
  );
}

function Toggle({
  label,
  hint,
  value,
  onChange,
}: {
  label: string;
  hint: string;
  value: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <View className="flex-row items-center justify-between gap-3">
      <View className="flex-1">
        <Text className="font-body-medium text-sm text-foreground">{label}</Text>
        <Text className="font-body text-xs text-muted">{hint}</Text>
      </View>
      <Switch isSelected={value} onSelectedChange={onChange} accessibilityLabel={label} />
    </View>
  );
}

/** A guardian's children: AI allowed or not, read from the Consent Centre (changed only there). */
function ChildrenConsent() {
  const { t } = useI18n();
  const family = useFamilySafety();
  const children = family.data?.children ?? [];
  if (!children.length) return null;
  return (
    <View className="gap-2">
      <Eyebrow>{t("mobile.ai.settings.children")}</Eyebrow>
      <RowGroup>
        {children.map((c, i) => (
          <ChildRow key={c.athleteId} first={i === 0} athleteId={c.athleteId} name={c.name} />
        ))}
      </RowGroup>
      <Text className="px-1 font-body text-xs text-muted">
        {t("mobile.ai.settings.childrenHint")}
      </Text>
    </View>
  );
}

function ChildRow({
  athleteId,
  name,
  first,
}: {
  athleteId: SidekickChildId;
  name: string;
  first: boolean;
}) {
  const { t } = useI18n();
  const consent = useConsentCenter(athleteId);
  const granted = consent.data?.current.ai?.granted;
  const detail =
    granted === undefined
      ? null
      : granted
        ? t("mobile.ai.settings.childAllowed")
        : t("mobile.ai.settings.childNotAllowed");
  const firstName = name.split(" ")[0] ?? name;
  return (
    <LinkRow
      first={first}
      icon={ShieldCheck}
      title={firstName}
      detail={detail}
      onPress={() =>
        router.push({ pathname: "/safety/consents/[athleteId]", params: { athleteId } })
      }
    />
  );
}

type SidekickChildId = Parameters<typeof useConsentCenter>[0] & string;

function Conversations() {
  const { t } = useI18n();
  const q = useAssistantThreads({ limit: 20 });
  const threads = q.data?.threads ?? [];
  return (
    <View className="gap-2">
      <Eyebrow>{t("mobile.ai.settings.conversations")}</Eyebrow>
      {threads.length ? (
        <RowGroup>
          {threads.map((th, i) => (
            <LinkRow
              key={th.id}
              first={i === 0}
              icon={MessageSquare}
              title={th.title}
              detail={relativeFromNow(th.updatedAt)}
              onPress={() => router.back()}
            />
          ))}
        </RowGroup>
      ) : (
        <Text className="font-body text-sm text-muted">
          {t("mobile.ai.settings.noConversations")}
        </Text>
      )}
    </View>
  );
}
