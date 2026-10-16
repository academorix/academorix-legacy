import { marketingChannelSet } from "@academorix/analytics";
import { useTrack } from "@academorix/analytics/react";
import { isApiError } from "@academorix/api";
import { useMarketingSettings } from "@academorix/api/react";
import {
  audienceBucket,
  MARKETING_CHANNELS,
  MARKETING_DEFAULTS,
  type AudienceBucket,
  type CampaignState,
  type MarketingChannel,
  type MarketingPolicy,
  type ProviderStatus,
} from "@academorix/domain";
import { roleMayHave } from "@academorix/iam";
import {
  Bell,
  CircleCheck,
  CirclePause,
  CircleXmark,
  Clock,
  Comment,
  Comments,
  Display,
  Envelope,
  PaperPlane,
  Pencil,
  Smartphone,
  TriangleExclamation,
  type CircleInfo,
} from "@gravity-ui/icons";
import { Checkbox, CheckboxGroup, Description, Label } from "@heroui/react";
import { useCallback, useMemo, type ReactNode } from "react";

import { useConsoleSession } from "@/lib/console-session";
import { useI18n, useT } from "@/lib/i18n";

import { ToneChip, type ChipTone } from "../tone-chip";

/*
 * Shared pieces of the Marketing group (spec 048): channel and state labels from the i18n
 * catalog (`marketing.*`), state chips (icon + word, never colour alone), academy-time date
 * formatting, the marketing policy and the `marketing_campaign` analytics event (10.2).
 */

type Icon = typeof CircleInfo;

export const CHANNEL_ICON: Record<MarketingChannel, Icon> = {
  email: Envelope,
  push: Bell,
  in_app: Display,
  sms: Smartphone,
  whatsapp: Comments,
};

export function useChannelLabel() {
  const t = useT();
  return useCallback((c: MarketingChannel) => t(`marketing.channel.${c}`), [t]);
}

/** "Email, Push" in canonical order. */
export function useChannelList() {
  const label = useChannelLabel();
  return useCallback(
    (channels: readonly MarketingChannel[]) =>
      MARKETING_CHANNELS.filter((c) => channels.includes(c))
        .map(label)
        .join(", "),
    [label],
  );
}

const STATE_TONE: Record<CampaignState, [ChipTone, Icon]> = {
  draft: ["default", Pencil],
  awaiting_approval: ["warning", TriangleExclamation],
  scheduled: ["accent", Clock],
  sending: ["accent", PaperPlane],
  sent: ["success", CircleCheck],
  cancelled: ["danger", CircleXmark],
};

export function CampaignStateChip({ state }: { state: CampaignState }) {
  const t = useT();
  const [tone, icon] = STATE_TONE[state];
  return <ToneChip icon={icon} label={t(`marketing.state.${state}`)} tone={tone} />;
}

const PROVIDER_TONE: Record<ProviderStatus, [ChipTone, Icon]> = {
  unconfigured: ["default", Comment],
  unverified: ["warning", TriangleExclamation],
  verified: ["success", CircleCheck],
  paused: ["danger", CirclePause],
};

export function ProviderStatusChip({ status }: { status: ProviderStatus }) {
  const t = useT();
  const [tone, icon] = PROVIDER_TONE[status];
  return <ToneChip icon={icon} label={t(`marketing.provider.status.${status}`)} tone={tone} />;
}

/** The academy's marketing policy (quiet hours, cap, threshold, timezone), else the defaults. */
export function useMarketingPolicy(): MarketingPolicy {
  const s = useMarketingSettings();
  return useMemo(
    () =>
      s.data
        ? {
            quietHours: s.data.quietHours,
            frequencyCap: s.data.frequencyCap,
            approvalThreshold: s.data.approvalThreshold,
            timezone: s.data.timezone,
          }
        : MARKETING_DEFAULTS,
    [s.data],
  );
}

/** Date + time in the given IANA zone (the academy's), in the UI language. */
export function useFormatDateTime(timeZone?: string) {
  const { formatLocale } = useI18n();
  return useMemo(() => {
    const fmt = new Intl.DateTimeFormat(formatLocale, {
      dateStyle: "medium",
      timeStyle: "short",
      ...(timeZone ? { timeZone } : {}),
    });
    return (iso: string | Date) => fmt.format(typeof iso === "string" ? new Date(iso) : iso);
  }, [formatLocale, timeZone]);
}

export function useFormatNumber() {
  const { formatLocale } = useI18n();
  return useMemo(() => {
    const fmt = new Intl.NumberFormat(formatLocale);
    return (n: number) => fmt.format(n);
  }, [formatLocale]);
}

/** Weekday names, Sunday first (0 = Sunday, as `CampaignSchedule.days`). */
export function useWeekdays() {
  const { formatLocale } = useI18n();
  return useMemo(() => {
    const fmt = new Intl.DateTimeFormat(formatLocale, { weekday: "short", timeZone: "UTC" });
    // 2023-01-01 was a Sunday.
    return Array.from({ length: 7 }, (_, d) => fmt.format(new Date(Date.UTC(2023, 0, 1 + d))));
  }, [formatLocale]);
}

/** A server refusal's message, else a generic line. */
export function useErrorText() {
  const t = useT();
  return useCallback(
    (e: unknown) => (isApiError(e) ? e.message : t("marketing.error.generic")),
    [t],
  );
}

/** Whether the role may build and send (presentation only — the server decides). */
export function useMayManageMarketing(): boolean {
  const role = useConsoleSession().me?.consoleRole ?? null;
  return roleMayHave(role, "marketing.manage");
}

/**
 * `marketing_campaign` (10.2): state, channel set, audience bucket and approval only — never a
 * name, a count or a person.
 */
export function useTrackCampaign() {
  const track = useTrack();
  return useCallback(
    (c: {
      state: CampaignState;
      channels: readonly MarketingChannel[];
      bucket?: AudienceBucket | null;
      recipients?: number;
      approvalRequired: boolean;
    }) => {
      const channels = marketingChannelSet(c.channels);
      if (!channels) return;
      track("marketing_campaign", {
        state: c.state,
        channels,
        audience_bucket: c.bucket ?? audienceBucket(c.recipients ?? 0),
        approval_required: c.approvalRequired,
      });
    },
    [track],
  );
}

// --- academy-local wall time ↔ ISO ---------------------------------------------------------------

function zoneOffsetMs(at: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(at));
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const asUtc = Date.UTC(
    get("year"),
    get("month") - 1,
    get("day"),
    get("hour"),
    get("minute"),
    get("second"),
  );
  return asUtc - Math.floor(at / 1000) * 1000;
}

/** "2026-10-12T18:30" in `timeZone` → ISO instant (null when unparsable). */
export function zonedWallToIso(wall: string, timeZone: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(wall);
  if (!m) return null;
  const guess = Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!);
  let at = guess - zoneOffsetMs(guess, timeZone);
  at = guess - zoneOffsetMs(at, timeZone);
  return new Date(at).toISOString();
}

/** ISO instant → "2026-10-12T18:30" in `timeZone`. */
export function isoToZonedWall(iso: string, timeZone: string): string {
  const at = Date.parse(iso);
  const local = new Date(at + zoneOffsetMs(at, timeZone));
  return local.toISOString().slice(0, 16);
}

/** A small metric tile: label over a number. */
export function Metric({
  label,
  value,
  hint,
}: {
  label: string;
  value: string | number;
  hint?: string;
}) {
  return (
    <div className="min-w-0 rounded-md border border-separator px-3 py-2">
      <p className="type-small truncate text-muted">{label}</p>
      <p className="type-data text-lg font-semibold tabular-nums">{value}</p>
      {hint ? <p className="type-small text-muted">{hint}</p> : null}
    </div>
  );
}

/** A labelled group of checkboxes over string ids. */
export function CheckList<T extends string>({
  label,
  options,
  value,
  onChange,
  description,
  isDisabled,
}: {
  label: string;
  options: readonly { id: T; label: ReactNode; isDisabled?: boolean }[];
  value: readonly T[];
  onChange: (next: T[]) => void;
  description?: ReactNode;
  isDisabled?: boolean;
}) {
  return (
    <CheckboxGroup isDisabled={isDisabled} value={[...value]} onChange={(v) => onChange(v as T[])}>
      <Label>{label}</Label>
      <div className="flex flex-wrap gap-x-4 gap-y-2">
        {options.map((o) => (
          <Checkbox key={o.id} isDisabled={o.isDisabled} value={o.id}>
            <Checkbox.Control>
              <Checkbox.Indicator />
            </Checkbox.Control>
            <Checkbox.Content>
              <Label>{o.label}</Label>
            </Checkbox.Content>
          </Checkbox>
        ))}
      </div>
      {description ? <Description>{description}</Description> : null}
    </CheckboxGroup>
  );
}
