// Local copy: to be replaced by the shared UI kit after launch (see apps/console/src/components/platform/status.tsx)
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
import type { ComponentType, ReactNode, SVGProps } from "react";

/*
 * The status chips (docs/standards/ui.md §3 and §4: status is `LifecycleChip` / `EligibilityChip` /
 * `AttentionChip`, an icon and a word, never colour alone), with the console's names, statuses,
 * icons, tones and three looks, told apart by shape as well as colour:
 *   status       a soft fill, a pill
 *   eligibility  outlined, squarer
 *   attention    a solid fill, bold
 * One difference from the console's copy: `label` is required. Oversight's words for a status are
 * the screen's own (the authority's terms, `useI18n().band()`, the catalogue's `{licence}`), so no
 * chip speaks a default word of its own. Every chip of the app (`ToneChip`, the band, level,
 * licence, request, pack and state chips) is drawn by `StatusChip`, so there is one chip.
 */

type Glyph = ComponentType<SVGProps<SVGSVGElement>>;

export type StatusTone = "default" | "accent" | "success" | "warning" | "danger";
export type StatusDimension = "status" | "eligibility" | "attention";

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

const LIFECYCLE: Record<Lifecycle, { tone: StatusTone; icon: Glyph }> = {
  active: { tone: "success", icon: CircleCheck },
  inactive: { tone: "default", icon: CircleInfo },
  pending: { tone: "warning", icon: Clock },
  suspended: { tone: "danger", icon: CircleExclamation },
  archived: { tone: "default", icon: Archive },
  draft: { tone: "default", icon: Pencil },
  published: { tone: "accent", icon: CircleCheck },
  processing: { tone: "accent", icon: ArrowsRotateRight },
  failed: { tone: "danger", icon: TriangleExclamation },
};

const ELIGIBILITY: Record<Eligibility, { tone: StatusTone; icon: Glyph }> = {
  eligible: { tone: "success", icon: CircleCheck },
  ineligible: { tone: "danger", icon: CircleXmark },
  partial: { tone: "warning", icon: CircleExclamation },
  unknown: { tone: "default", icon: CircleQuestion },
};

const ATTENTION: Record<Attention, { tone: StatusTone; icon: Glyph }> = {
  action_required: { tone: "danger", icon: CircleExclamation },
  review: { tone: "accent", icon: Eye },
  warning: { tone: "warning", icon: TriangleExclamation },
  blocked: { tone: "danger", icon: Ban },
};

const DIMENSION_STYLE: Record<
  StatusDimension,
  { variant: "soft" | "tertiary" | "primary"; className?: string }
> = {
  status: { variant: "soft" },
  eligibility: { variant: "tertiary", className: "rounded-lg inset-ring-1 inset-ring-current" },
  attention: { variant: "primary", className: "rounded-md font-semibold" },
};

/** A status chip: icon and word. The base of every chip in the app. */
export function StatusChip({
  tone,
  icon: Icon,
  label,
  dimension = "status",
  size = "sm",
  children,
}: {
  tone: StatusTone;
  icon: Glyph;
  label: string;
  dimension?: StatusDimension;
  size?: "sm" | "md" | "lg";
  /** More inside the chip, after the word (a score). */
  children?: ReactNode;
}) {
  const { variant, className } = DIMENSION_STYLE[dimension];
  return (
    <Chip
      className={className}
      color={tone}
      data-dimension={dimension}
      size={size}
      title={label}
      variant={variant}
    >
      <Icon aria-hidden className="size-3 shrink-0" />
      <Chip.Label>{label}</Chip.Label>
      {children}
    </Chip>
  );
}

export function LifecycleChip({ status, label }: { status: Lifecycle; label: string }) {
  const { tone, icon } = LIFECYCLE[status];
  return <StatusChip icon={icon} label={label} tone={tone} />;
}

export function EligibilityChip({ status, label }: { status: Eligibility; label: string }) {
  const { tone, icon } = ELIGIBILITY[status];
  return <StatusChip dimension="eligibility" icon={icon} label={label} tone={tone} />;
}

export function AttentionChip({
  status,
  label,
  size,
}: {
  status: Attention;
  label: string;
  size?: "sm" | "md" | "lg";
}) {
  const { tone, icon } = ATTENTION[status];
  return <StatusChip dimension="attention" icon={icon} label={label} size={size} tone={tone} />;
}
