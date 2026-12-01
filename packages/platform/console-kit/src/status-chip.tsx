/*
 * The status chips (apps/academorix/docs/src/internal/standards/ui.md §3 and §4: status is `LifecycleChip` / `EligibilityChip` /
 * `AttentionChip`, an icon and a word, never colour alone). Three separate token sets (spec 056 §9),
 * told apart by shape as well as colour:
 *   status       soft fill, pill
 *   eligibility  outlined, the control corner (4 px, squarer than a pill)
 *   attention    solid fill, bold, pill
 * The colour pairs each set paints are pinned by the console's `status-tokens.ts` and
 * packages/figentra/theming/__tests__/status-contrast.test.ts.
 *
 * The word is the caller's (`label` is required): the kit speaks no word of its own, so a console
 * passes its catalogue's status word and Oversight the authority's term. Moved from
 * apps/academorix/console/src/components/platform/status.tsx and
 * apps/oversight/oversight/src/components/kit-console/status-chip.tsx (ACA-1292).
 */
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

/** An icon of the chip. */
export type StatusGlyph = ComponentType<SVGProps<SVGSVGElement>>;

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

/** The tone and the icon one status word is drawn with. */
export interface StatusLook {
  tone: StatusTone;
  icon: StatusGlyph;
}

/** The look of each lifecycle status. */
export const LIFECYCLE_LOOK: Readonly<Record<Lifecycle, StatusLook>> = {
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

/** The look of each eligibility status. */
export const ELIGIBILITY_LOOK: Readonly<Record<Eligibility, StatusLook>> = {
  eligible: { tone: "success", icon: CircleCheck },
  ineligible: { tone: "danger", icon: CircleXmark },
  partial: { tone: "warning", icon: CircleExclamation },
  unknown: { tone: "default", icon: CircleQuestion },
};

/** The look of each attention status. */
export const ATTENTION_LOOK: Readonly<Record<Attention, StatusLook>> = {
  action_required: { tone: "danger", icon: CircleExclamation },
  review: { tone: "accent", icon: Eye },
  warning: { tone: "warning", icon: TriangleExclamation },
  blocked: { tone: "danger", icon: Ban },
};

/** The library variant and the shape classes of each token set (spec 056 §9). */
export const DIMENSION_STYLE: Readonly<
  Record<StatusDimension, { variant: "soft" | "tertiary" | "primary"; className?: string }>
> = {
  status: { variant: "soft" },
  eligibility: {
    variant: "tertiary",
    className: "rounded-control inset-ring-1 inset-ring-current",
  },
  attention: { variant: "primary", className: "rounded-full font-semibold" },
};

/**
 * A status chip: icon and word, so state is never carried by colour alone. The base of every chip.
 *
 * @param props.tone - the colour role
 * @param props.icon - the glyph before the word
 * @param props.label - the word (also the chip's title, for a chip cut short)
 * @param props.dimension - which token set draws it (status by default)
 * @param props.size - the chip size (small by default)
 * @param props.children - more inside the chip, after the word (a score)
 */
export function StatusChip({
  tone,
  icon: Icon,
  label,
  dimension = "status",
  size = "sm",
  children,
}: {
  tone: StatusTone;
  icon: StatusGlyph;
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

/**
 * A record's lifecycle status.
 *
 * @param props.status - the status
 * @param props.label - its word in the caller's language
 */
export function LifecycleChip({ status, label }: { status: Lifecycle; label: string }) {
  const { tone, icon } = LIFECYCLE_LOOK[status];
  return <StatusChip icon={icon} label={label} tone={tone} />;
}

/**
 * Whether something qualifies.
 *
 * @param props.status - the eligibility
 * @param props.label - its word in the caller's language
 */
export function EligibilityChip({ status, label }: { status: Eligibility; label: string }) {
  const { tone, icon } = ELIGIBILITY_LOOK[status];
  return <StatusChip dimension="eligibility" icon={icon} label={label} tone={tone} />;
}

/**
 * Something that needs the person.
 *
 * @param props.status - the kind of attention
 * @param props.label - its word in the caller's language
 * @param props.size - the chip size
 */
export function AttentionChip({
  status,
  label,
  size,
}: {
  status: Attention;
  label: string;
  size?: "sm" | "md" | "lg";
}) {
  const { tone, icon } = ATTENTION_LOOK[status];
  return <StatusChip dimension="attention" icon={icon} label={label} size={size} tone={tone} />;
}
