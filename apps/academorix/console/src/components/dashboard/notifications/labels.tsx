import type { DeliveryStatus, NotificationCategory, NotificationChannel } from "@academorix/domain";
import { CATEGORY_INFO, CHANNEL_INFO, notificationCategoryOffered } from "@academorix/domain";
import {
  CircleCheck,
  CircleExclamation,
  CircleMinus,
  type CircleInfo,
  Clock,
  Hourglass,
  PaperPlane,
  TriangleExclamation,
} from "@gravity-ui/icons";
import { Chip } from "@heroui/react";
import { useMemo } from "react";

import { moduleOn } from "@/functions/config.function";
import { useI18n } from "@/components/i18n/i18n";
import { useLiveModulesVersion } from "@/functions/remote-config.function";

import { plainPreview } from "./plain-preview";

const STATUS: Record<
  DeliveryStatus,
  {
    tone: "default" | "accent" | "success" | "warning" | "danger";
    icon: typeof CircleInfo;
    label: string;
  }
> = {
  queued: { tone: "default", icon: Clock, label: "Queued" }, // i18n-ignore: fallback for t.dynamic
  sending: { tone: "accent", icon: Hourglass, label: "Sending" }, // i18n-ignore: fallback for t.dynamic
  sent: { tone: "accent", icon: PaperPlane, label: "Sent" }, // i18n-ignore: fallback for t.dynamic
  delivered: { tone: "success", icon: CircleCheck, label: "Delivered" }, // i18n-ignore: fallback for t.dynamic
  skipped: { tone: "default", icon: CircleMinus, label: "Skipped" }, // i18n-ignore: fallback for t.dynamic
  failed: { tone: "warning", icon: TriangleExclamation, label: "Failed" }, // i18n-ignore: fallback for t.dynamic
  bounced: { tone: "danger", icon: CircleExclamation, label: "Bounced" }, // i18n-ignore: fallback for t.dynamic
};

/**
 * Whether a notification category is listed for this academy: a module's own category (the
 * community's) is left out while that module is off. Re-read when the module set changes.
 */
export function useCategoryOffered(): (category: string) => boolean {
  const version = useLiveModulesVersion();
  // oxlint-disable-next-line react-hooks/exhaustive-deps -- `version` is what changes `moduleOn`
  return useMemo(() => (category) => notificationCategoryOffered(category, moduleOn), [version]);
}

/** What decides a notice's copy: its kind, and for a concern its severity (never a name). */
type CopyNotice = {
  category: NotificationCategory;
  kind: string;
  data?: Readonly<Record<string, unknown>>;
};

/**
 * Category, channel and delivery-status words from the catalog (English from the domain as
 * the fallback), plus relative and absolute timestamps in the UI language.
 */
export function useNotificationLabels() {
  const { t, formatLocale } = useI18n();
  return useMemo(() => {
    const rtf = new Intl.RelativeTimeFormat(formatLocale, { numeric: "auto", style: "short" });
    const stamp = new Intl.DateTimeFormat(formatLocale, {
      dateStyle: "medium",
      timeStyle: "short",
    });
    return {
      category: (c: NotificationCategory) =>
        t.dynamic(`notifications.category.${c}`, CATEGORY_INFO[c].label),
      channel: (c: NotificationChannel) =>
        t.dynamic(`console.ops.notifications.channel.${c}`, CHANNEL_INFO[c].label),
      status: (s: DeliveryStatus) =>
        t.dynamic(`console.ops.notifications.status.${s}`, STATUS[s].label),
      // Row 15.12: staff kinds carry kind-only copy, read in the UI language; so do the two
      // fixed-wording safeguarding notices (ACA-2254: they showed in English in Arabic). The rest
      // name people or records and stay as written.
      title: (n: CopyNotice & { title: string }) => {
        if (n.category === "staff")
          return t.dynamic(`notifications.staff.${n.kind}.title`, n.title);
        if (n.category === "safeguarding" && n.kind === "concern_raised")
          return n.data?.severity === "immediate_risk"
            ? t.dynamic("notifications.safeguarding.concern_raised.titleUrgent", n.title)
            : t.dynamic("notifications.safeguarding.concern_raised.title", n.title);
        if (n.category === "account" && n.kind === "no_safeguarding_lead")
          return t.dynamic("notifications.account.no_safeguarding_lead.title", n.title);
        return n.title;
      },
      // A row's preview: one plain line, never the raw markdown of an Assistant draft.
      body: (n: CopyNotice & { body: string }) => {
        if (n.category === "staff")
          return plainPreview(t.dynamic(`notifications.staff.${n.kind}.body`, n.body));
        if (n.category === "safeguarding" && n.kind === "concern_raised")
          return plainPreview(t.dynamic("notifications.safeguarding.concern_raised.body", n.body));
        if (n.category === "account" && n.kind === "no_safeguarding_lead")
          return plainPreview(t.dynamic("notifications.account.no_safeguarding_lead.body", n.body));
        return plainPreview(n.body);
      },
      relative(iso: string, now = Date.now()): string {
        const mins = Math.round((new Date(iso).getTime() - now) / 60_000);
        const abs = Math.abs(mins);
        if (abs < 1) return t("console.ops.notifications.justNow");
        if (abs < 60) return rtf.format(mins, "minute");
        if (abs < 1440) return rtf.format(Math.round(mins / 60), "hour");
        return rtf.format(Math.round(mins / 1440), "day");
      },
      stamp: (iso: string) => stamp.format(new Date(iso)),
    };
  }, [t, formatLocale]);
}

/** Icon + word, so the state never relies on colour. */
export function DeliveryStatusChip({ status }: { status: DeliveryStatus }) {
  const s = STATUS[status];
  const labels = useNotificationLabels();
  return (
    <Chip color={s.tone} size="sm" variant="soft">
      <s.icon aria-hidden className="size-3" />
      <Chip.Label>{labels.status(status)}</Chip.Label>
    </Chip>
  );
}
