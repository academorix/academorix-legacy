import type { AiChannelUsageLine, AiOutsideCalls, AiUsageChannel } from "@academorix/api";
import {
  useAcademyAiChannelUsage,
  useAcademyAiCredits,
  useAcademyBilling,
  useAiAllowances,
  useMyAiChannelUsage,
  useMyAiCredits,
  useSidekickSettings,
} from "@academorix/api/react";
import { useThemeColor } from "heroui-native";
import { ScrollView, Text, View } from "react-native";
import { useCSSVariable } from "uniwind";

import { AiPoster } from "@/src/components/ai/ai-poster";
import { ReadFailed } from "@/src/components/ai/read-failed";
import { Empty } from "@/src/components/ui/empty";
import { CountUp } from "@/src/components/ui/count-up";
import { ProgressRing } from "@/src/components/ui/progress-ring";
import { Rise } from "@/src/components/ui/rise";
import { QueryPending } from "@/src/components/ui/screen";
import { SpeedBars } from "@/src/components/ui/speed-bars";
import { DataNum, Eyebrow } from "@/src/components/ui/typography";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { formatNumber, longDate } from "@/src/functions/format.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { verticalScrollProps } from "@/src/functions/scroll.function";

/*
 * AI usage on mobile (plan ai-full-scope §8, Usage artboard): My usage for everyone, and the
 * academy's month by feature and by member for whoever the server gave the Academy tab (owners /
 * admins). Limits are changed in the console. Every figure is the server's ledger (ADR 0038):
 * whole credits, never money, never a question or a child.
 *
 * The two allowances (owner decision 2026-11-12): a "Sidekick" meter (credits) and a "Video
 * Analytics" meter (videos) with used / allowance / packs left, and each kind's pack sizes. Packs
 * are bought in the console (no prices or purchase in the app, App Store rule 3.1.1); a pool
 * switched off is null on the server and shows nothing here.
 *
 * By channel (ACA-2751): where the credits went — the app, WhatsApp, Telegram, email, Apple
 * Messages or the morning brief — and the outside assistants, whose calls are counted and never
 * charged. Credits and counts only (sending costs are money: the console shows them). A channel
 * with no use this month has no line, so nothing new shows while the channels are off.
 */
export default function AiUsageSheet() {
  const { t } = useI18n();
  const me = useMyAiCredits();
  const settings = useSidekickSettings(true);
  const academy = settings.data?.tabs.includes("academy") === true;
  const m = me.data;
  return (
    <ScrollView {...verticalScrollProps()} contentContainerClassName="gap-6 px-5 pb-10 pt-8">
      <AiPoster
        index={0}
        testID="ai-usage-poster"
        eyebrow={t("mobile.ai.name")}
        title={t("mobile.ai.usage.title")}
        body={t("mobile.ai.usage.posterBody")}
      />
      {m ? (
        <Rise index={1} className="gap-3 rounded-md border border-border bg-surface p-4">
          <View testID="ai-usage-me" className="gap-3">
            <Eyebrow>{t("mobile.ai.usage.mine")}</Eyebrow>
            <View className="flex-row items-center gap-4">
              {m.allowance !== null && m.allowance > 0 ? (
                <UsageRing used={m.used} allowance={m.allowance} />
              ) : null}
              <View className="flex-1 gap-0.5">
                {/* Whole credits count up once; they are never money. */}
                <CountUp value={m.used} className="text-4xl" testID="ai-usage-used" />
                <Text className="font-body text-sm text-muted">
                  {t("mobile.ai.credits.usedBar")}
                </Text>
              </View>
            </View>
            <Text className="font-body text-sm text-foreground">
              {m.remaining !== null && m.allowance !== null
                ? t("mobile.ai.credits.left", {
                    remaining: formatNumber(m.remaining),
                    allowance: formatNumber(m.allowance),
                  })
                : t("mobile.ai.usage.noLimit")}
            </Text>
            <Text className="font-body text-xs text-muted">
              {t("mobile.ai.usage.resets", { date: longDate(m.resetsAt) })}
            </Text>
            {m.nearCap ? (
              <Text accessibilityLiveRegion="polite" className="font-body text-sm text-foreground">
                {t("mobile.ai.credits.nearCap")}
              </Text>
            ) : null}
            {!m.tokenPriced ? (
              <Text className="font-body text-xs text-muted">{t("mobile.ai.usage.legacy")}</Text>
            ) : null}
          </View>
        </Rise>
      ) : (
        // Loading, offline or failed: the state says which and offers Try again (never "Loading" forever).
        <QueryPending query={me} rows={2} title={t("mobile.ai.state.usageFailedTitle")} />
      )}
      <Rise index={2}>
        <MyChannels />
      </Rise>
      {academy ? (
        <Rise index={2}>
          <Allowances />
        </Rise>
      ) : null}
      {academy ? (
        <Rise index={3}>
          <Academy />
        </Rise>
      ) : null}
    </ScrollView>
  );
}

/** This month's credits against the person's own limit: the ring fills once, the figure is text too. */
function UsageRing({ used, allowance }: { used: number; allowance: number }) {
  const { t } = useI18n();
  const mark = useCSSVariable("--color-mark");
  const [muted] = useThemeColor(["muted"]);
  return (
    <ProgressRing
      size={64}
      value={(used / allowance) * 100}
      color={typeof mark === "string" ? mark : muted}
      label={t("mobile.ai.credits.usedBar")}
      testID="ai-usage-ring"
    />
  );
}

function Academy() {
  const { t } = useI18n();
  const online = useIsOnline();
  const q = useAcademyAiCredits();
  const a = q.data;
  if (!a)
    return q.isError || !online ? (
      <ReadFailed
        testID="ai-usage-academy-error"
        title={t("mobile.ai.state.academyFailedTitle")}
        error={q.error}
        online={online}
        onRetry={() => void q.refetch()}
      />
    ) : null;
  return (
    <View className="gap-4" testID="ai-usage-academy">
      <View className="gap-1">
        <Eyebrow>{t("mobile.ai.usage.academy")}</Eyebrow>
        <Text className="font-body text-sm text-foreground">
          {t("mobile.ai.usage.academyUsed", { used: formatNumber(a.used) })}
          {a.allowance !== null
            ? ` · ${t("mobile.ai.usage.allowance", { allowance: formatNumber(a.allowance) })}`
            : ""}
        </Text>
      </View>
      {a.byCapability.length ? (
        <View className="gap-1">
          <Text className="font-body-semibold text-sm text-foreground">
            {t("mobile.ai.usage.byFeature")}
          </Text>
          {a.byCapability.map((c) => (
            <View key={c.capability} className="flex-row justify-between gap-2">
              <Text className="font-body text-sm text-muted">{c.capability}</Text>
              <DataNum className="text-sm">{formatNumber(c.credits)}</DataNum>
            </View>
          ))}
        </View>
      ) : null}
      <View className="gap-1">
        <Text className="font-body-semibold text-sm text-foreground">
          {t("mobile.ai.usage.byMember")}
        </Text>
        {a.byMember.length ? (
          a.byMember.map((m) => (
            <View key={m.userId} className="flex-row justify-between gap-2">
              <Text className="flex-1 font-body text-sm text-foreground">
                {m.name || t("mobile.ai.usage.formerMember")}
              </Text>
              <DataNum className="text-sm">
                {m.cap === null
                  ? formatNumber(m.credits)
                  : t("mobile.ai.usage.memberOf", {
                      used: formatNumber(m.credits),
                      cap: formatNumber(m.cap),
                    })}
              </DataNum>
            </View>
          ))
        ) : (
          <Empty compact pictogram="report" title={t("mobile.ai.usage.noMembers")} />
        )}
        <Text className="pt-1 font-body text-xs text-muted">
          {t("mobile.ai.usage.limitsInConsole")}
        </Text>
      </View>
      <AcademyChannels />
    </View>
  );
}

type T = ReturnType<typeof useI18n>["t"];

function channelName(t: T, c: AiUsageChannel): string {
  switch (c) {
    case "in_app":
      return t("mobile.ai.usage.channel.in_app");
    case "whatsapp":
      return t("mobile.ai.connectors.channel.whatsapp");
    case "telegram":
      return t("mobile.ai.connectors.channel.telegram");
    case "email":
      return t("mobile.ai.connectors.channel.email");
    case "apple":
      return t("mobile.ai.connectors.channel.apple");
    case "brief":
      return t("mobile.ai.usage.channel.brief");
  }
}

/** Questions and credits per channel, then the outside assistants' counted calls. */
function ChannelLines({
  lines,
  outside,
  testID,
}: {
  lines: readonly AiChannelUsageLine[];
  outside: AiOutsideCalls;
  testID: string;
}) {
  const { t } = useI18n();
  return (
    <View className="gap-3" testID={testID}>
      {lines.length ? (
        <View className="gap-1">
          <Text className="font-body-semibold text-sm text-foreground">
            {t("mobile.ai.usage.byChannel")}
          </Text>
          {lines.map((l) => (
            <View key={l.channel} className="flex-row justify-between gap-2">
              <Text className="flex-1 font-body text-sm text-foreground">
                {channelName(t, l.channel)}
                <Text className="text-muted">
                  {" · "}
                  {t("mobile.ai.usage.questions", { count: l.questions })}
                </Text>
              </Text>
              <DataNum className="text-sm">{formatNumber(l.credits)}</DataNum>
            </View>
          ))}
        </View>
      ) : null}
      {outside.byClient.length ? (
        <View className="gap-1">
          <Text className="font-body-semibold text-sm text-foreground">
            {t("mobile.ai.usage.outside")}
          </Text>
          <Text className="font-body text-xs text-muted">{t("mobile.ai.usage.outsideNote")}</Text>
          {outside.byClient.map((c) => (
            <View key={c.clientId} className="flex-row justify-between gap-2">
              <Text className="flex-1 font-body text-sm text-foreground">
                {c.clientName ??
                  (c.clientId === "personal_token"
                    ? t("mobile.ai.usage.personalToken")
                    : c.clientId)}
              </Text>
              <DataNum className="text-sm">
                {t("mobile.ai.usage.calls", { count: c.calls })}
              </DataNum>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

/** The person's own month by channel (every member; nothing while there is no use). */
function MyChannels() {
  const q = useMyAiChannelUsage();
  const v = q.data;
  if (!v || (!v.byChannel.length && !v.outside.byClient.length)) return null;
  return <ChannelLines lines={v.byChannel} outside={v.outside} testID="ai-usage-channels-me" />;
}

/** The academy's month by channel (owners / admins; the server decides, a refusal shows nothing). */
function AcademyChannels() {
  const q = useAcademyAiChannelUsage();
  const v = q.data;
  if (!v || (!v.byChannel.length && !v.outside.byClient.length)) return null;
  return (
    <ChannelLines lines={v.byChannel} outside={v.outside} testID="ai-usage-channels-academy" />
  );
}

/** 80% / 100% of an allowance: said in words, the bar's colour only repeats it. */
function toneOf(used: number, limit: number | null): "default" | "warning" | "danger" {
  if (limit === null || limit <= 0) return "default";
  if (used >= limit) return "danger";
  return used * 100 >= limit * 80 ? "warning" : "default";
}

function Allowances() {
  const { t } = useI18n();
  const online = useIsOnline();
  const q = useAiAllowances();
  const billing = useAcademyBilling();
  const a = q.data;
  if (!a)
    return q.isError || !online ? (
      <ReadFailed
        testID="ai-usage-allowances-error"
        title={t("mobile.ai.state.allowancesFailedTitle")}
        error={q.error}
        online={online}
        onRetry={() => void q.refetch()}
      />
    ) : null;
  if (!a.sidekick && !a.video) return null;
  const b = billing.data;
  return (
    <View className="gap-4" testID="ai-usage-allowances">
      <View className="gap-1">
        <Eyebrow>{t("mobile.ai.allowances.title")}</Eyebrow>
        <Text className="font-body text-xs text-muted">
          {t("mobile.ai.allowances.resets", { date: longDate(a.resetsAt) })}
        </Text>
      </View>
      {a.sidekick ? (
        <Meter
          label={t("mobile.ai.allowances.sidekick")}
          limit={a.sidekick.allowance}
          lines={[
            a.sidekick.packsLeft > 0
              ? t("mobile.ai.allowances.sidekick.packsLeft", { count: a.sidekick.packsLeft })
              : null,
          ]}
          testID="ai-allowance-sidekick"
          used={a.sidekick.used}
          usedLine={
            a.sidekick.allowance === null
              ? t("mobile.ai.allowances.sidekick.usedNoLimit", {
                  used: formatNumber(a.sidekick.used),
                })
              : t("mobile.ai.allowances.sidekick.used", {
                  used: formatNumber(a.sidekick.used),
                  allowance: formatNumber(a.sidekick.allowance),
                })
          }
        />
      ) : null}
      {a.sidekick && b && b.aiTopUps.packs.length > 0 ? (
        <Packs
          title={t("mobile.ai.allowances.sidekick.packs")}
          sizes={b.aiTopUps.packs.map((p) => ({
            id: p.id,
            label: t("mobile.ai.allowances.sidekick.pack", { count: p.credits }),
          }))}
        />
      ) : null}
      {a.video ? (
        <Meter
          label={t("mobile.ai.allowances.video")}
          limit={a.video.allowance}
          lines={[
            a.video.reserved > 0
              ? t("mobile.ai.allowances.video.running", { count: a.video.reserved })
              : null,
            a.video.packsLeft > 0
              ? t("mobile.ai.allowances.video.packsLeft", { count: a.video.packsLeft })
              : null,
            t("mobile.ai.allowances.video.unit", { minutes: a.video.minutesPerVideo }),
          ]}
          testID="ai-allowance-video"
          used={a.video.used}
          usedLine={t("mobile.ai.allowances.video.used", {
            used: formatNumber(a.video.used),
            count: a.video.allowance,
          })}
        />
      ) : null}
      {a.video && b && b.videoTopUps.packs.length > 0 ? (
        <Packs
          title={t("mobile.ai.allowances.video.packs")}
          sizes={b.videoTopUps.packs.map((p) => ({
            id: p.id,
            label: t("mobile.ai.allowances.video.pack", { count: p.videos }),
          }))}
        />
      ) : null}
    </View>
  );
}

function Meter(p: {
  label: string;
  used: number;
  limit: number | null;
  usedLine: string;
  lines: (string | null)[];
  testID: string;
}) {
  const { t } = useI18n();
  const [danger, warning] = useThemeColor(["danger", "warning"]);
  const tone = toneOf(p.used, p.limit);
  const pct = p.limit && p.limit > 0 ? Math.min(100, Math.round((p.used / p.limit) * 100)) : 0;
  const extra = p.lines.filter((l): l is string => !!l);
  return (
    <View className="gap-2 rounded-md border border-border bg-surface p-4" testID={p.testID}>
      <Text className="font-body-semibold text-base text-foreground">{p.label}</Text>
      {p.limit !== null && p.limit > 0 ? (
        // Slanted bars fill once; the brand lime by default, warning / danger beyond 80 / 100 %
        // (the words below say it too, the colour only repeats it).
        <SpeedBars
          value={pct}
          label={`${p.label}: ${p.usedLine}`}
          testID={`${p.testID}-bar`}
          {...(tone === "danger"
            ? { color: danger }
            : tone === "warning"
              ? { color: warning }
              : {})}
        />
      ) : null}
      <DataNum className="text-sm">
        {p.usedLine}
        {tone === "danger" ? ` · ${t("mobile.ai.allowances.usedUp")}` : ""}
        {tone === "warning" ? ` · ${t("mobile.ai.allowances.nearLimit")}` : ""}
      </DataNum>
      {extra.length ? (
        <Text className="font-body text-xs text-muted">{extra.join(" · ")}</Text>
      ) : null}
    </View>
  );
}

/** A pack list (sizes only): packs are bought in the console. */
function Packs({ title, sizes }: { title: string; sizes: { id: string; label: string }[] }) {
  const { t } = useI18n();
  return (
    <View className="gap-1">
      <Text className="font-body-semibold text-sm text-foreground">{title}</Text>
      {sizes.map((s) => (
        <Text key={s.id} className="font-body text-sm text-foreground">
          {s.label}
        </Text>
      ))}
      <Text className="pt-1 font-body text-xs text-muted">
        {t("mobile.ai.allowances.buyInConsole")}
      </Text>
    </View>
  );
}
