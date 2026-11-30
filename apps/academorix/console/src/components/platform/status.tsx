import {
  ArrowsRotateRight,
  Archive,
  Ban,
  CircleCheck,
  CircleExclamation,
  CircleInfo,
  CircleQuestion,
  CircleXmark,
  Clock,
  Eye,
  Pencil,
  TriangleExclamation,
} from "@gravity-ui/icons";
import { Chip } from "@heroui/react";
import { useT } from "@/components/i18n/i18n";
import type { StatusDimension, StatusTone } from "./status-tokens";

export type { StatusDimension, StatusTone };

export type Lifecycle =
  | "active"
  | "inactive"
  | "pending"
  | "suspended"
  | "archived"
  | "draft"
  | "published"
  | "processing"
  | "failed";

export type Eligibility = "eligible" | "ineligible" | "partial" | "unknown";

export type Attention = "action_required" | "review" | "warning" | "blocked";

const LIFECYCLE_TONES: Record<Lifecycle, StatusTone> = {
  active: "success",
  inactive: "default",
  pending: "warning",
  suspended: "danger",
  archived: "default",
  draft: "default",
  published: "accent",
  processing: "accent",
  failed: "danger",
};

const LIFECYCLE_ICONS: Record<Lifecycle, typeof CircleInfo> = {
  active: CircleCheck,
  inactive: CircleInfo,
  pending: Clock,
  suspended: CircleExclamation,
  archived: Archive,
  draft: Pencil,
  published: CircleCheck,
  processing: ArrowsRotateRight,
  failed: TriangleExclamation,
};

const ELIGIBILITY_TONES: Record<Eligibility, StatusTone> = {
  eligible: "success",
  ineligible: "danger",
  partial: "warning",
  unknown: "default",
};

const ELIGIBILITY_ICONS: Record<Eligibility, typeof CircleInfo> = {
  eligible: CircleCheck,
  ineligible: CircleXmark,
  partial: CircleExclamation,
  unknown: CircleQuestion,
};

const ATTENTION_TONES: Record<Attention, StatusTone> = {
  action_required: "danger",
  review: "accent",
  warning: "warning",
  blocked: "danger",
};

const ATTENTION_ICONS: Record<Attention, typeof CircleInfo> = {
  action_required: CircleExclamation,
  review: Eye,
  warning: TriangleExclamation,
  blocked: Ban,
};

/*
 * Three separate token sets (spec 056 §9), told apart by shape as well as colour:
 * status = soft fill, pill; eligibility = outlined, the control corner (4 px, squarer than a pill);
 * attention = solid fill, bold, pill.
 * `status-tokens.ts` lists the colour pairs each set uses (pinned by packages/figentra/theming/test/__tests__/status-contrast.test.ts).
 */
const DIMENSION_STYLE: Record<
  StatusDimension,
  { variant: "soft" | "tertiary" | "primary"; className?: string }
> = {
  status: { variant: "soft" },
  eligibility: {
    variant: "tertiary",
    className: "rounded-control inset-ring-1 inset-ring-current",
  },
  attention: { variant: "primary", className: "rounded-full font-semibold" },
};

/** Status chip: icon + word, so state is never carried by colour alone. */
export function StatusChip({
  tone,
  icon: I,
  label,
  dimension = "status",
}: {
  tone: StatusTone;
  icon: typeof CircleInfo;
  label: string;
  dimension?: StatusDimension;
}) {
  const { variant, className } = DIMENSION_STYLE[dimension];
  return (
    <Chip className={className} color={tone} data-dimension={dimension} size="sm" variant={variant}>
      <I aria-hidden className="size-3" />
      <Chip.Label>{label}</Chip.Label>
    </Chip>
  );
}

export function LifecycleChip({ status, label }: { status: Lifecycle; label?: string }) {
  const t = useT();
  const displayLabel = label ?? t.dynamic(`status.lifecycle.${status}`, status);
  return (
    <StatusChip
      tone={LIFECYCLE_TONES[status]}
      icon={LIFECYCLE_ICONS[status]}
      label={displayLabel}
    />
  );
}

export function EligibilityChip({ status, label }: { status: Eligibility; label?: string }) {
  const t = useT();
  const displayLabel = label ?? t.dynamic(`status.eligibility.${status}`, status);
  return (
    <StatusChip
      tone={ELIGIBILITY_TONES[status]}
      icon={ELIGIBILITY_ICONS[status]}
      dimension="eligibility"
      label={displayLabel}
    />
  );
}

export function AttentionChip({ status, label }: { status: Attention; label?: string }) {
  const t = useT();
  const displayLabel = label ?? t.dynamic(`status.attention.${status}`, status);
  return (
    <StatusChip
      tone={ATTENTION_TONES[status]}
      icon={ATTENTION_ICONS[status]}
      dimension="attention"
      label={displayLabel}
    />
  );
}
