import type { DeliveryStatus, NotificationCategory, NotificationChannel } from "@academorix/domain";
import { CATEGORY_INFO, CHANNEL_INFO } from "@academorix/domain";
import {
  CircleCheck,
  CircleExclamation,
  type CircleInfo,
  Clock,
  PaperPlane,
  TriangleExclamation,
} from "@gravity-ui/icons";
import { Chip } from "@heroui/react";

export const categoryLabel = (c: NotificationCategory) => CATEGORY_INFO[c].label;
export const channelLabel = (c: NotificationChannel) => CHANNEL_INFO[c].label;

const STATUS: Record<
  DeliveryStatus,
  {
    tone: "default" | "accent" | "success" | "warning" | "danger";
    icon: typeof CircleInfo;
    label: string;
  }
> = {
  queued: { tone: "default", icon: Clock, label: "Queued" },
  sent: { tone: "accent", icon: PaperPlane, label: "Sent" },
  delivered: { tone: "success", icon: CircleCheck, label: "Delivered" },
  failed: { tone: "warning", icon: TriangleExclamation, label: "Failed" },
  bounced: { tone: "danger", icon: CircleExclamation, label: "Bounced" },
};

export const deliveryStatusLabel = (s: DeliveryStatus) => STATUS[s].label;

/** Icon + word, so the state never relies on colour. */
export function DeliveryStatusChip({ status }: { status: DeliveryStatus }) {
  const s = STATUS[status];
  return (
    <Chip color={s.tone} size="sm" variant="soft">
      <s.icon aria-hidden className="size-3" />
      <Chip.Label>{s.label}</Chip.Label>
    </Chip>
  );
}

const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto", style: "short" });
export function relativeTime(iso: string, now = Date.now()): string {
  const mins = Math.round((new Date(iso).getTime() - now) / 60_000);
  const abs = Math.abs(mins);
  if (abs < 1) return "just now";
  if (abs < 60) return rtf.format(mins, "minute");
  if (abs < 1440) return rtf.format(Math.round(mins / 60), "hour");
  return rtf.format(Math.round(mins / 1440), "day");
}

const stamp = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short" });
export const formatStamp = (iso: string) => stamp.format(new Date(iso));
