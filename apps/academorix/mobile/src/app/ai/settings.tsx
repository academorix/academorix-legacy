import { useTrack } from "@academorix/analytics/native";
import type {
  AiLength,
  AiReplyLanguage,
  AiSettings,
  AiTone,
  SidekickSettings,
} from "@academorix/api";
import {
  useAiSettings,
  useCheckAiProvider,
  useAssistantAvailability,
  useAssistantThreads,
  useConsentCenter,
  useFamilySafety,
  useFlag,
  useResetAiHints,
  useSetAiPreferences,
  useSidekickSettings,
  useUpdateAiSettings,
} from "@academorix/api/react";
import { aiProviderStatusKind, type AiProviderStatusKind } from "@academorix/domain";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import { router } from "expo-router";
import { Button, Spinner } from "heroui-native";
import {
  ChartNoAxesColumn,
  MessageSquare,
  PlugZap,
  ShieldCheck,
  SlidersHorizontal,
  SquareCheckBig,
} from "lucide-react-native";
import { ScrollView, Text, View } from "react-native";

import { NeedsConnection, ReadFailed } from "@/src/components/ai/read-failed";
import { toastFailure } from "@/src/components/commerce/feedback";
import { Empty } from "@/src/components/ui/empty";
import { AiMark } from "@/src/components/ui/ai-mark";
import { LinkRow, RowGroup } from "@/src/components/safety/link-row";
import { QueryPending } from "@/src/components/ui/screen";
import { Eyebrow, Title } from "@/src/components/ui/typography";
import { SwitchRow } from "@/src/components/ui/switch-row";
import { SegmentedControl } from "@/src/components/ui/segmented-control";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { relativeFromNow } from "@/src/functions/format.function";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n, useTn } from "@/src/components/i18n/i18n";
import { memberText } from "@/src/functions/member-text.function";
import { verticalScrollProps } from "@/src/functions/scroll.function";
import { useToast } from "@/src/functions/toast.function";

/*
 * The Sidekick settings on mobile (plan ai-full-scope §4; Coach / Parent / Sidekick artboards), a
 * form sheet opened from the assistant sheet's gear. What shows is the server's answer
 * (`GET /assistant/sidekick`, `ai.sidekick.settings`): reply tone / length / language
 * (`ai.preferences`), dictation (`ai.dictation`), "Suggest AI on tasks" + Reset (`ai.hints`), a
 * guardian's children's AI consent summary (read from safety, changed only in the Consent Centre)
 * and the conversations (`ai.threads`). For staff who may view the academy's AI settings, the
 * provider in effect, its model and Region (read-only) and what it can't do (web search, image
 * understanding and prompt caching are the Claude API's); owners / admins choose the provider here
 * only while the server says `canChooseProvider`. Never a client role check.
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
      ) : (
        // Loading, offline or failed: the shared state names what did not load and offers Try again.
        <QueryPending query={q} rows={3} title={t("mobile.queryState.title.aiSettings")} />
      )}
    </ScrollView>
  );
}

function Body({ settings }: { settings: SidekickSettings }) {
  const { t } = useI18n();
  const track = useTrack();
  const { toast } = useToast();
  const online = useIsOnline();
  const set = useSetAiPreferences();
  const reset = useResetAiHints();
  // Outside assistants: a guardian's Connected apps, only from the server's features answer.
  const connectors = !!useAssistantAvailability(settings.guardian).data?.features?.connectors;
  // Approvals for changes outside assistants asked for (ACA-2723): the person's own, flag-gated.
  const approvalsOn = useFlag("ai.approvals.outside") === true;
  const p = settings.preferences;
  const failed = (e: unknown) => toastFailure(toast, t("mobile.ai.settings.saveFailed"), e);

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
      {!online ? <NeedsConnection testID="ai-settings-offline" /> : null}
      {p ? (
        <View className="gap-4">
          <Eyebrow>{t("mobile.ai.settings.answers")}</Eyebrow>
          <Choice<AiTone>
            label={t("mobile.ai.settings.tone")}
            value={p.tone}
            disabled={!online}
            options={[
              ["friendly", "mobile.ai.settings.tone.friendly"],
              ["formal", "mobile.ai.settings.tone.formal"],
            ]}
            onChange={(tone) => save({ tone }, "tone", tone)}
          />
          <Choice<AiLength>
            label={t("mobile.ai.settings.length")}
            value={p.length}
            disabled={!online}
            options={[
              ["short", "mobile.ai.settings.length.short"],
              ["detailed", "mobile.ai.settings.length.detailed"],
            ]}
            onChange={(length) => save({ length }, "length", length)}
          />
          <Choice<AiReplyLanguage>
            label={t("mobile.ai.settings.language")}
            value={p.language}
            disabled={!online}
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
          disabled={!online}
          onChange={(on) => save({ dictation: on }, "dictation", on ? "on" : "off")}
        />
      ) : null}

      {settings.suggestHints !== null ? (
        <View className="gap-2">
          <Toggle
            label={t("mobile.ai.settings.suggest")}
            hint={t("mobile.ai.settings.suggestHint")}
            value={settings.suggestHints}
            disabled={!online}
            onChange={(on) => save({ suggestHints: on }, "suggest_hints", on ? "on" : "off")}
          />
          <Button
            size="sm"
            variant="secondary"
            className="min-h-11 self-start"
            isDisabled={reset.isPending || !online}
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

      <ProviderSection />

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
          {approvalsOn ? (
            <LinkRow
              icon={SquareCheckBig}
              title={t("assistant.outsideApprovals.title")}
              onPress={() => router.push("/ai/approvals")}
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
  disabled = false,
  options,
  onChange,
}: {
  label: string;
  value: V;
  disabled?: boolean;
  options: readonly (readonly [V, AcademorixMessageKey])[];
  onChange: (v: V) => void;
}) {
  const { t } = useI18n();
  return (
    <View className="gap-2">
      <Text className="font-body-medium text-sm text-foreground">{label}</Text>
      <SegmentedControl<V>
        label={label}
        selectedKey={value}
        isDisabled={disabled}
        onSelectionChange={onChange}
        items={options.map(([v, key]) => ({ id: v, label: t(key) }))}
      />
    </View>
  );
}

function Toggle({
  label,
  hint,
  value,
  disabled = false,
  onChange,
}: {
  label: string;
  hint: string;
  value: boolean;
  disabled?: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <SwitchRow
      variant="plain"
      titleClassName="font-body-medium text-sm text-foreground"
      title={label}
      description={hint}
      selected={value}
      disabled={disabled}
      onSelectedChange={onChange}
      accessibilityLabel={label}
    />
  );
}

/** A guardian's children: AI allowed or not, read from the Consent Centre (changed only there). */
function ChildrenConsent() {
  const { t } = useI18n();
  const tn = useTn();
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
        {tn("mobile.ai.settings.childrenHint")}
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
  const online = useIsOnline();
  const q = useAssistantThreads({ limit: 20 });
  const threads = q.data?.threads ?? [];
  return (
    <View className="gap-2">
      <Eyebrow>{t("mobile.ai.settings.conversations")}</Eyebrow>
      {!q.data ? (
        // A failed or waiting read is not "no saved conversations": say so, with Try again.
        q.isError || !online ? (
          <ReadFailed
            testID="ai-settings-conversations-error"
            title={t("mobile.ai.state.conversationsFailedTitle")}
            error={q.error}
            online={online}
            onRetry={() => void q.refetch()}
          />
        ) : (
          <View
            accessibilityLiveRegion="polite"
            testID="ai-settings-conversations-loading"
            className="flex-row items-center gap-2 py-2"
          >
            <Spinner size="sm" />
            <Text className="font-body text-sm text-muted">
              {t("mobile.ai.state.conversationsLoading")}
            </Text>
          </View>
        )
      ) : threads.length ? (
        <RowGroup>
          {threads.map((th, i) => (
            <LinkRow
              key={th.id}
              first={i === 0}
              icon={MessageSquare}
              title={memberText(th.title)}
              detail={relativeFromNow(th.updatedAt)}
              onPress={() => router.back()}
            />
          ))}
        </RowGroup>
      ) : (
        <Empty compact pictogram="message" title={t("mobile.ai.settings.noConversations")} />
      )}
    </View>
  );
}

type ProviderChoice = "default" | "anthropic" | "bedrock";

const providerKey = (id: string | null | undefined): AcademorixMessageKey =>
  id === "bedrock"
    ? "mobile.ai.settings.provider.bedrock"
    : "mobile.ai.settings.provider.anthropic";

/**
 * The academy's AI provider (staff with settings.tenant.view: the server returns `provider` only
 * to them). Model and Region are read-only; the choice shows only with `canChooseProvider`.
 */
function ProviderSection() {
  const { t } = useI18n();
  const q = useAiSettings();
  const data = q.data;
  if (!data?.provider) return null;
  const runsOn = data.providers.find((p) => p.id === data.provider);
  return (
    <View className="gap-3">
      <Eyebrow>{t("mobile.ai.settings.provider.title")}</Eyebrow>
      {data.canChooseProvider ? (
        <ProviderChoiceRow settings={data} />
      ) : (
        <Text className="font-body text-sm text-foreground">
          {t("mobile.ai.settings.provider.runsOn", { provider: t(providerKey(data.provider)) })}
        </Text>
      )}
      {data.capabilityProviders.map((c) => (
        <Text key={c.capability} className="font-body text-sm text-muted">
          {t("mobile.ai.settings.provider.exception", {
            capability: c.capability,
            provider: t(providerKey(c.provider)),
          })}
        </Text>
      ))}
      {runsOn ? <ProviderFacts info={runsOn} canCheck={data.canManage} /> : null}
    </View>
  );
}

function ProviderChoiceRow({ settings }: { settings: AiSettings }) {
  const { t } = useI18n();
  const { toast } = useToast();
  const online = useIsOnline();
  const update = useUpdateAiSettings();
  const value = (settings.providerChoice ?? "default") as ProviderChoice;
  const label = (c: string): string =>
    c === "default"
      ? t("mobile.ai.settings.provider.default", {
          provider: t(providerKey(settings.defaultProvider)),
        })
      : t(providerKey(c));
  return (
    <View className="gap-2">
      <Text className="font-body-medium text-sm text-foreground">
        {t("mobile.ai.settings.provider.choose")}
      </Text>
      <SegmentedControl<ProviderChoice>
        label={t("mobile.ai.settings.provider.choose")}
        selectedKey={value}
        isDisabled={!online || update.isPending}
        onSelectionChange={(v) => {
          update.mutate(
            {
              enabled: settings.enabled,
              monthlyCap: settings.monthlyCap,
              provider: v,
            },
            {
              onSuccess: () => {
                void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                toast.show({ variant: "success", label: t("mobile.ai.settings.provider.saved") });
              },
              onError: (e) => toastFailure(toast, t("mobile.ai.settings.saveFailed"), e),
            },
          );
        }}
        items={settings.choices.map((c) => ({
          id: c as ProviderChoice,
          label: label(c),
          accessibilityLabel: label(c),
        }))}
      />
    </View>
  );
}

/** The status line, from the server's recorded model status only ("Ready" only after a success). */
const STATUS_KEY: Record<AiProviderStatusKind, AcademorixMessageKey> = {
  not_configured: "mobile.ai.settings.provider.status.notConfigured",
  key_rejected: "mobile.ai.settings.provider.status.keyRejected",
  no_credit: "mobile.ai.settings.provider.status.noCredit",
  model_unavailable: "mobile.ai.settings.provider.status.modelUnavailable",
  ready: "mobile.ai.settings.provider.status.ready",
  not_checked: "mobile.ai.settings.provider.status.notChecked",
};

function ProviderFacts({
  info,
  canCheck,
}: {
  info: AiSettings["providers"][number];
  canCheck: boolean;
}) {
  const { t } = useI18n();
  const { toast } = useToast();
  const online = useIsOnline();
  const check = useCheckAiProvider();
  const kind = aiProviderStatusKind(info);
  const missing: AcademorixMessageKey[] = [
    ...(info.features.webSearch ? [] : ["mobile.ai.settings.provider.noWebSearch" as const]),
    ...(info.features.vision ? [] : ["mobile.ai.settings.provider.noVision" as const]),
    ...(info.features.promptCaching ? [] : ["mobile.ai.settings.provider.noCaching" as const]),
  ];
  return (
    <View className="gap-1 rounded-2xl bg-surface px-4 py-3">
      <Text className="font-body text-sm text-foreground">
        {t("mobile.ai.settings.provider.model", { model: info.model })}
      </Text>
      {info.region ? (
        <Text className="font-body text-sm text-foreground">
          {t("mobile.ai.settings.provider.region", { region: info.region })}
        </Text>
      ) : null}
      {missing.map((k) => (
        <Text key={k} className="font-body text-xs text-muted">
          {t(k)}
        </Text>
      ))}
      <Text className="font-body text-xs text-muted">{t("mobile.ai.settings.provider.text")}</Text>
      <Text
        className={`font-body-medium text-sm ${kind === "ready" ? "text-foreground" : "text-warning"}`}
        accessibilityRole="text"
      >
        {t(STATUS_KEY[kind], { secret: info.secretName, model: info.model })}
      </Text>
      {canCheck && info.configured ? (
        <Button
          size="sm"
          variant={kind === "ready" ? "secondary" : "primary"}
          className="min-h-11"
          isDisabled={check.isPending || !online}
          accessibilityLabel={t("mobile.ai.settings.provider.checkNowLabel")}
          onPress={() =>
            check.mutate(
              {},
              {
                onSuccess: (r) => {
                  const ok = r.result.status === "callable";
                  void Haptics.notificationAsync(
                    ok
                      ? Haptics.NotificationFeedbackType.Success
                      : Haptics.NotificationFeedbackType.Warning,
                  );
                  toast.show({
                    variant: ok ? "success" : "warning",
                    label: t(
                      ok
                        ? "mobile.ai.settings.provider.checkedReady"
                        : "mobile.ai.settings.provider.checkedProblem",
                    ),
                  });
                },
                onError: (e) =>
                  toastFailure(toast, t("mobile.ai.settings.provider.checkFailed"), e),
              },
            )
          }
        >
          <Button.Label>{t("mobile.ai.settings.provider.checkNow")}</Button.Label>
        </Button>
      ) : null}
    </View>
  );
}
