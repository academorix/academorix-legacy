import type { AudienceView, MarketingAudiencePreview, TestSendResult } from "@academorix/api";
import { useMarketingOverview, useSmsProvider } from "@academorix/api/react";
import {
  MARKETING_CHANNELS,
  MARKETING_LOCALES,
  parseClock,
  sendTimes,
  validateSchedule,
  type AudienceFilters,
  type CampaignSchedule,
  type MarketingChannel,
  type MarketingLocale,
  type MarketingPolicy,
} from "@academorix/domain";
import { CircleCheck, CircleInfo, CircleXmark, TriangleExclamation } from "@gravity-ui/icons";
import {
  Button,
  Checkbox,
  Description,
  Input,
  Label,
  Radio,
  RadioGroup,
  TextField,
} from "@heroui/react";
import { useMemo, type ReactNode } from "react";
import { Link } from "react-router";

import { useT } from "@/components/i18n/i18n";

import { EnumCombobox } from "#components/dashboard/pickers/index";
import { useCapabilityUnlocked } from "#components/dashboard/settings/connectors/use-integration-states";
import { AudienceCounts, AudienceFilterFields } from "../audience-builder";
import {
  CHANNEL_ICON,
  CheckList,
  isoToZonedWall,
  useChannelLabel,
  useFormatDateTime,
  useWeekdays,
  zonedWallToIso,
} from "../shared";
import type { CampaignCheck, CheckLevel } from "./validation";
import { ClockField } from "@/components/platform/clock-field";
import { DayField } from "@/components/platform/day-field";
import { Notice } from "@/components/platform";
import { useNow } from "@/hooks/use-now";

/*
 * The wizard's steps (2.1): Audience (saved or inline filters, live counts — 2.2), Channels
 * (SMS only once the provider is verified), Schedule (now / later in academy time / weekly,
 * with the first three send times after quiet hours — 2.5) and Confirm (approval notice, test
 * send to your own address — 2.4, 2.6). Content lives in ../content-editor.tsx.
 */

// --- audience ------------------------------------------------------------------------------------

export function AudienceStep({
  mode,
  onMode,
  audienceId,
  onAudienceId,
  filters,
  onFilters,
  audiences,
  effectiveFilters,
}: {
  mode: "saved" | "filters";
  onMode: (m: "saved" | "filters") => void;
  audienceId: string | null;
  onAudienceId: (id: string | null) => void;
  filters: AudienceFilters;
  onFilters: (f: AudienceFilters) => void;
  audiences: readonly AudienceView[];
  effectiveFilters: AudienceFilters | null;
}) {
  const t = useT();
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,360px)]">
      <div className="min-w-0 space-y-4">
        <RadioGroup
          orientation="horizontal"
          value={mode}
          onChange={(v) => onMode(v as "saved" | "filters")}
        >
          <Label>{t("marketing.wizard.audienceSource")}</Label>
          {(["saved", "filters"] as const).map((m) => (
            <Radio key={m} isDisabled={m === "saved" && !audiences.length} value={m}>
              <Radio.Content>
                <Radio.Control>
                  <Radio.Indicator />
                </Radio.Control>
                <Label>{t(`marketing.wizard.audience.${m}`)}</Label>
              </Radio.Content>
            </Radio>
          ))}
        </RadioGroup>
        {mode === "saved" ? (
          <EnumCombobox
            description={
              audiences.find((a) => a.id === audienceId)?.description ??
              t("marketing.wizard.pickAudienceHint")
            }
            label={t("marketing.wizard.savedAudience")}
            options={audiences.map((a) => ({ id: a.id, label: a.name }))}
            value={audienceId}
            onChange={onAudienceId}
          />
        ) : (
          <AudienceFilterFields value={filters} onChange={onFilters} />
        )}
      </div>
      <section
        aria-label={t("marketing.audience.liveCount")}
        className="h-fit rounded-surface border border-separator p-3"
      >
        <h3 className="type-label mb-2 text-muted">{t("marketing.audience.liveCount")}</h3>
        {effectiveFilters ? (
          <AudienceCounts channels={[]} filters={effectiveFilters} />
        ) : (
          <p className="type-small text-muted">{t("marketing.wizard.pickAudienceHint")}</p>
        )}
      </section>
    </div>
  );
}

// --- channels ------------------------------------------------------------------------------------

/** Which channels can be picked now, and why not (SMS waits for a verified provider). */
export function useChannelAvailability() {
  const t = useT();
  const overview = useMarketingOverview();
  const sms = useSmsProvider();
  const { unlocked: smsOk } = useCapabilityUnlocked("sms_channel");
  const channels = overview.data?.channels;
  const smsStatus = sms.data?.status;
  return useMemo(() => {
    const out = {} as Record<MarketingChannel, { available: boolean; note: string | null }>;
    for (const c of MARKETING_CHANNELS) {
      const o = channels?.find((x) => x.channel === c);
      out[c] = { available: o?.available ?? c !== "sms", note: o?.note ?? null };
    }
    out.sms = smsOk
      ? { available: true, note: null }
      : {
          available: false,
          note:
            smsStatus === "paused"
              ? t("marketing.wizard.smsPaused")
              : t("marketing.wizard.smsUnverified"),
        };
    return out;
  }, [channels, smsStatus, smsOk, t]);
}

export function ChannelsStep({
  value,
  onChange,
}: {
  value: readonly MarketingChannel[];
  onChange: (next: MarketingChannel[]) => void;
}) {
  const t = useT();
  const label = useChannelLabel();
  const availability = useChannelAvailability();
  const toggle = (c: MarketingChannel, on: boolean) =>
    onChange(MARKETING_CHANNELS.filter((x) => (x === c ? on : value.includes(x))));
  return (
    <fieldset className="space-y-3">
      <legend className="type-label mb-2 text-muted">{t("marketing.wizard.channelsLegend")}</legend>
      <ul className="grid gap-3 sm:grid-cols-2">
        {MARKETING_CHANNELS.map((c) => {
          const a = availability[c];
          const I = CHANNEL_ICON[c];
          return (
            <li key={c} className="rounded-surface border border-separator p-3">
              <Checkbox
                isDisabled={!a.available}
                isSelected={value.includes(c) && a.available}
                onChange={(on) => toggle(c, on)}
              >
                <Checkbox.Content>
                  <Checkbox.Control>
                    <Checkbox.Indicator />
                  </Checkbox.Control>
                  <Label className="flex items-center gap-1.5">
                    <I aria-hidden className="size-4" />
                    {label(c)}
                  </Label>
                  <Description>{t(`marketing.wizard.channelHint.${c}`)}</Description>
                </Checkbox.Content>
              </Checkbox>
              {a.note ? (
                <p className="type-small mt-2 flex items-start gap-1.5 text-muted">
                  <CircleInfo aria-hidden className="mt-0.5 size-3.5 shrink-0" />
                  <span>
                    {a.note}{" "}
                    {c === "sms" ? (
                      <Link className="text-link" to="/settings/integrations/sms/settings">
                        {t("marketing.wizard.openSettings")}
                      </Link>
                    ) : null}
                  </span>
                </p>
              ) : null}
            </li>
          );
        })}
      </ul>
    </fieldset>
  );
}

// --- schedule ------------------------------------------------------------------------------------

const validClock = (v: string) => {
  try {
    parseClock(v);
    return true;
  } catch {
    return false;
  }
};

/** Localised schedule problems (the domain's `validateSchedule` is the gate). */
export function useScheduleProblems(s: CampaignSchedule): string[] {
  const openedAt = useNow();
  const t = useT();
  return useMemo(() => {
    if (validateSchedule(s, new Date(openedAt)).length === 0) return [];
    if (s.kind === "at") {
      const at = Date.parse(s.at);
      return [
        Number.isNaN(at) ? t("marketing.schedule.pickDateTime") : t("marketing.schedule.past"),
      ];
    }
    if (s.kind === "weekly") {
      const out: string[] = [];
      if (!s.days.length) out.push(t("marketing.schedule.pickDays"));
      if (!validClock(s.time)) out.push(t("marketing.schedule.pickTime"));
      if (s.until && !/^\d{4}-\d{2}-\d{2}$/.test(s.until))
        out.push(t("marketing.schedule.badUntil"));
      return out;
    }
    return [];
  }, [openedAt, s, t]);
}

export function ScheduleStep({
  value,
  onChange,
  policy,
  allowWeekly,
}: {
  value: CampaignSchedule;
  onChange: (s: CampaignSchedule) => void;
  policy: MarketingPolicy;
  /** A single send is never recurring. */
  allowWeekly: boolean;
}) {
  const t = useT();
  const weekdays = useWeekdays();
  const problems = useScheduleProblems(value);
  const tz = policy.timezone;
  const kinds = allowWeekly ? (["now", "at", "weekly"] as const) : (["now", "at"] as const);

  const setKind = (k: CampaignSchedule["kind"]) => {
    if (k === value.kind) return;
    if (k === "now") onChange({ kind: "now" });
    else if (k === "at")
      onChange({ kind: "at", at: new Date(Date.now() + 3_600_000).toISOString() });
    else onChange({ kind: "weekly", days: [], time: "17:00", until: null });
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,360px)]">
      <div className="min-w-0 space-y-4">
        <RadioGroup value={value.kind} onChange={(v) => setKind(v as CampaignSchedule["kind"])}>
          <Label>{t("marketing.schedule.when")}</Label>
          {kinds.map((k) => (
            <Radio key={k} value={k}>
              <Radio.Content>
                <Radio.Control>
                  <Radio.Indicator />
                </Radio.Control>
                <Label>{t(`marketing.schedule.kind.${k}`)}</Label>
              </Radio.Content>
            </Radio>
          ))}
        </RadioGroup>

        {value.kind === "at" ? (
          <TextField
            isInvalid={problems.length > 0}
            value={value.at ? isoToZonedWall(value.at, tz) : ""}
            onChange={(v) => onChange({ kind: "at", at: zonedWallToIso(v, tz) ?? "" })}
          >
            <Label>{t("marketing.schedule.dateTime")}</Label>
            <Input type="datetime-local" />
            <Description>{t("marketing.schedule.inTimezone", { timezone: tz })}</Description>
          </TextField>
        ) : null}

        {value.kind === "weekly" ? (
          <div className="space-y-4">
            <CheckList<string>
              label={t("marketing.schedule.days")}
              options={weekdays.map((d, i) => ({ id: String(i), label: d }))}
              value={value.days.map(String)}
              onChange={(ids) =>
                onChange({ ...value, days: ids.map(Number).sort((a, b) => a - b) })
              }
            />
            <div className="grid gap-3 sm:grid-cols-2">
              <ClockField
                description={t("marketing.schedule.inTimezone", { timezone: tz })}
                isInvalid={!validClock(value.time)}
                label={t("marketing.schedule.time")}
                value={value.time}
                onChange={(v) => onChange({ ...value, time: v })}
              />
              <DayField
                description={t("marketing.schedule.untilHint")}
                label={t("marketing.schedule.until")}
                value={value.until ?? ""}
                onChange={(v) => onChange({ ...value, until: v || null })}
              />
            </div>
          </div>
        ) : null}

        {problems.length ? (
          <ul className="space-y-1 type-small text-danger" role="alert">
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        ) : null}
      </div>
      <SendTimes policy={policy} schedule={value} valid={problems.length === 0} />
    </div>
  );
}

/** The first three send times, already moved out of quiet hours (2.5). */
export function SendTimes({
  schedule,
  policy,
  valid,
}: {
  schedule: CampaignSchedule;
  policy: MarketingPolicy;
  valid: boolean;
}) {
  const openedAt = useNow();
  const t = useT();
  const when = useFormatDateTime(policy.timezone);
  const times = useMemo(
    () => (valid ? sendTimes(schedule, policy, new Date(openedAt), 3) : []),
    [openedAt, schedule, policy, valid],
  );
  const requested =
    schedule.kind === "at" ? Date.parse(schedule.at) : schedule.kind === "now" ? openedAt : null;
  return (
    <section
      aria-label={t("marketing.schedule.nextSends")}
      className="h-fit space-y-2 rounded-surface border border-separator p-3"
    >
      <h3 className="type-label text-muted">{t("marketing.schedule.nextSends")}</h3>
      {times.length ? (
        <ol className="space-y-1 type-small">
          {times.map((d) => {
            const moved =
              requested !== null
                ? d.getTime() - requested > 60_000
                : schedule.kind === "weekly" &&
                  isoToZonedWall(d.toISOString(), policy.timezone).slice(11) !== schedule.time;
            return (
              <li key={d.toISOString()} className="tabular-nums">
                <time dateTime={d.toISOString()}>{when(d)}</time>
                {moved ? (
                  <span className="type-small block text-muted">
                    {t("marketing.schedule.movedQuietHours")}
                  </span>
                ) : null}
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="type-small text-muted">{t("marketing.schedule.noTimes")}</p>
      )}
      <p className="type-small text-muted">
        {t("marketing.schedule.quietHours", {
          start: policy.quietHours.start,
          end: policy.quietHours.end,
          timezone: policy.timezone,
        })}
      </p>
    </section>
  );
}

// --- confirm -------------------------------------------------------------------------------------

export function ConfirmSummary({
  rows,
  preview,
  threshold,
}: {
  rows: readonly { label: string; value: ReactNode }[];
  preview: MarketingAudiencePreview | undefined;
  threshold: number;
}) {
  const t = useT();
  return (
    <div className="space-y-4">
      <dl className="grid gap-3 sm:grid-cols-2">
        {rows.map((r) => (
          <div key={r.label} className="rounded-surface border border-separator bg-surface p-3">
            <dt className="type-label text-muted">{r.label}</dt>
            <dd className="mt-1 type-small font-medium [overflow-wrap:anywhere]">{r.value}</dd>
          </div>
        ))}
      </dl>
      {preview?.approvalRequired ? (
        <Notice kind="warning">{t("marketing.confirm.approvalRequired", { threshold })}</Notice>
      ) : null}
    </div>
  );
}

// --- validation (spec 051 §53) ------------------------------------------------------------------

const CHECK_ICON: Record<CheckLevel, typeof CircleCheck> = {
  ok: CircleCheck,
  info: CircleInfo,
  warn: TriangleExclamation,
  block: CircleXmark,
};
const CHECK_TONE: Record<CheckLevel, string> = {
  ok: "text-success",
  info: "text-muted",
  warn: "text-warning",
  block: "text-danger",
};

/** The pre-send checks: opt-in reach per channel, languages, email subject. */
export function ValidationPanel({ checks }: { checks: readonly CampaignCheck[] }) {
  const t = useT();
  const channel = useChannelLabel();
  const language = (l: MarketingLocale) => t(`marketing.locale.${l}`);
  const text = (c: CampaignCheck): string => {
    switch (c.id) {
      case "audience.loading":
        return t("marketing.validation.loading");
      case "audience.recipients":
        return c.level === "ok"
          ? t("marketing.validation.recipients", { count: c.count })
          : t("marketing.validation.noRecipients");
      case "channel.reachable":
        return c.level === "ok"
          ? t("marketing.validation.reachable", {
              channel: channel(c.channel),
              count: c.count,
            })
          : t("marketing.validation.unreachable", { channel: channel(c.channel) });
      case "channel.noConsent":
        return t("marketing.validation.noConsent", {
          channel: channel(c.channel),
          count: c.count,
        });
      case "audience.blocked":
        return t("marketing.validation.blocked", { count: c.count });
      case "language.fallback":
        return t("marketing.validation.languageFallback", {
          language: language(c.locale),
          channels: c.channels.map(channel).join(", "),
        });
      case "language.missing":
        return t("marketing.validation.languageMissing", {
          language: language(c.locale),
          channels: c.channels.map(channel).join(", "),
        });
      case "email.noSubject":
        return t("marketing.validation.noSubject", { language: language(c.locale) });
    }
  };
  const blocking = checks.some((c) => c.level === "block");
  return (
    <section aria-labelledby="campaign-checks" className="space-y-3">
      <h3 className="font-semibold" id="campaign-checks">
        {t("marketing.validation.title")}
      </h3>
      <p className="type-small text-muted">
        {blocking ? t("marketing.validation.fixHint") : t("marketing.validation.okHint")}
      </p>
      <ul aria-live="polite" className="space-y-2" data-testid="campaign-checks">
        {checks.map((c, i) => {
          const I = CHECK_ICON[c.level];
          return (
            <li
              key={`${c.id}-${i}`}
              className="flex items-start gap-2 rounded-surface border border-separator bg-surface px-3 py-2 type-small"
              data-level={c.level}
            >
              <I aria-hidden className={`mt-0.5 size-4 shrink-0 ${CHECK_TONE[c.level]}`} />
              <span className="min-w-0">
                <span className="sr-only">{t(`marketing.validation.level.${c.level}`)}: </span>
                {text(c)}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function TestSendPanel({
  locale,
  onLocale,
  onSend,
  pending,
  result,
}: {
  locale: MarketingLocale;
  onLocale: (l: MarketingLocale) => void;
  onSend: () => void;
  pending: boolean;
  result: TestSendResult | null;
}) {
  const t = useT();
  const channel = useChannelLabel();
  return (
    <section
      aria-label={t("marketing.confirm.testSend")}
      className="space-y-3 rounded-surface border border-separator p-3"
    >
      <h3 className="font-semibold">{t("marketing.confirm.testSend")}</h3>
      <p className="type-small text-muted">{t("marketing.confirm.testSendHint")}</p>
      <div className="flex flex-wrap items-end gap-3">
        <RadioGroup
          orientation="horizontal"
          value={locale}
          onChange={(v) => onLocale(v as MarketingLocale)}
        >
          <Label>{t("marketing.confirm.testLanguage")}</Label>
          {MARKETING_LOCALES.map((l) => (
            <Radio key={l} value={l}>
              <Radio.Content>
                <Radio.Control>
                  <Radio.Indicator />
                </Radio.Control>
                <Label>{t(`marketing.locale.${l}`)}</Label>
              </Radio.Content>
            </Radio>
          ))}
        </RadioGroup>
        <Button isPending={pending} size="sm" variant="secondary" onPress={onSend}>
          {t("marketing.confirm.sendTest")}
        </Button>
      </div>
      {result ? (
        <ul aria-live="polite" className="space-y-1 type-small">
          {result.results.map((r) => {
            const I =
              r.status === "sent" ? CircleCheck : r.status === "failed" ? CircleXmark : CircleInfo;
            return (
              <li key={r.channel} className="flex items-start gap-1.5">
                <I
                  aria-hidden
                  className={`mt-0.5 size-4 shrink-0 ${r.status === "sent" ? "text-success" : r.status === "failed" ? "text-danger" : "text-muted"}`}
                />
                <span>
                  {channel(r.channel)}: {t(`marketing.confirm.testStatus.${r.status}`)}
                  {r.note ? <span className="text-muted"> · {r.note}</span> : null}
                </span>
              </li>
            );
          })}
        </ul>
      ) : null}
    </section>
  );
}
