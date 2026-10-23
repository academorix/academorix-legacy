import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import { useT } from "@/lib/i18n";
import type { RegistrationState, SeasonStatus } from "@academorix/domain";
import {
  Archive,
  CircleCheck,
  CircleInfo,
  Clock,
  Lock,
  TriangleExclamation,
} from "@gravity-ui/icons";
import { Chip } from "@heroui/react";
import { clsx } from "clsx";
import type { ReactNode } from "react";
import { EnumCombobox } from "./pickers";

/*
 * Shared bits for the M1 console pages (structure, seasons, sport settings): soft status
 * chips (icon + word, never colour alone), the view-only note, datetime helpers and a
 * required single choice. Forms are drawers (drawer/ + flows/); write errors map through
 * refine/http-error.
 */

type Tone = "default" | "accent" | "success" | "warning" | "danger";
type Icon = typeof CircleInfo;

function Soft({ tone, icon: I, label }: { tone: Tone; icon: Icon; label: string }) {
  return (
    <Chip color={tone} size="sm" variant="soft">
      <I aria-hidden className="size-3" />
      <Chip.Label>{label}</Chip.Label>
    </Chip>
  );
}

const SEASON: Record<SeasonStatus, { tone: Tone; icon: Icon; label: AcademorixMessageKey }> = {
  upcoming: { tone: "accent", icon: Clock, label: "console.matches.upcoming" as const },
  active: { tone: "success", icon: CircleCheck, label: "console.goals.status.active" as const },
  closed: { tone: "default", icon: Lock, label: "console.care.safety.emergency.closed" as const },
  archived: { tone: "default", icon: Archive, label: "console.athletes.status.archived" as const },
};

/** Catalog key of a season status word. */
export const seasonLabelKey = (s: SeasonStatus) => SEASON[s].label;

export function SeasonChip({ status }: { status: SeasonStatus }) {
  const t = useT();
  const { label, ...rest } = SEASON[status];
  return <Soft {...rest} label={t(label)} />;
}

const REG: Record<RegistrationState, { tone: Tone; icon: Icon; label: AcademorixMessageKey }> = {
  scheduled: { tone: "accent", icon: Clock, label: "marketing.state.scheduled" as const },
  open: { tone: "success", icon: CircleCheck, label: "console.matches.attendanceOpen" as const },
  full: {
    tone: "warning",
    icon: TriangleExclamation,
    label: "console.enrollment.registrations.full" as const,
  },
  closed: { tone: "default", icon: Lock, label: "console.care.safety.emergency.closed" as const },
};

export function RegistrationChip({ state }: { state: RegistrationState | null }) {
  const t = useT();
  if (!state)
    return <Soft tone="default" icon={CircleInfo} label={t("console.structureKit.noWindows")} />;
  const { label, ...rest } = REG[state];
  return <Soft {...rest} label={t(label)} />;
}

export function EnabledChip({ enabled }: { enabled: boolean }) {
  const t = useT();
  return enabled ? (
    <Soft tone="success" icon={CircleCheck} label={t("console.structureKit.enabled")} />
  ) : (
    <Soft tone="default" icon={CircleInfo} label={t("console.commerce.plans.off")} />
  );
}

/** Shown instead of edit controls when the server says the caller can't manage. */
export function ViewOnlyNote({ children }: { children?: ReactNode }) {
  const t = useT();
  return (
    <p className="type-small inline-flex items-center gap-1.5 text-muted">
      <Lock aria-hidden className="size-3.5" />
      {children ?? t("console.structureKit.viewOnly")}
    </p>
  );
}

/** `datetime-local` value (local time) ↔ ISO timestamp. */
export const toLocalInput = (iso: string) => {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
export const fromLocalInput = (v: string) => (v ? new Date(v).toISOString() : "");

/** A required single choice (no "all" option). */
export function PickOne({
  label,
  value,
  onChange,
  options,
  isDisabled,
  className,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: readonly { id: string; label: string }[];
  isDisabled?: boolean;
  className?: string;
}) {
  return (
    <EnumCombobox
      className={className ?? "w-full"}
      isDisabled={isDisabled}
      label={label}
      options={options}
      value={value}
      onChange={(k) => k !== null && onChange(k)}
    />
  );
}

/** A thin usage bar with a text alternative; `max` null = no cap, shows nothing. */
export function CapacityBar({
  current,
  max,
  compact,
}: {
  current: number;
  max: number | null;
  compact?: boolean;
}) {
  const t = useT();
  if (!max) return <span className="text-muted">—</span>;
  const pct = Math.min(100, (current / max) * 100);
  return (
    <div className={compact ? "w-16" : "w-full"}>
      <div
        aria-label={t("console.structure.capacity.progress", { current, max })}
        aria-valuemax={max}
        aria-valuemin={0}
        aria-valuenow={current}
        className="h-1.5 w-full overflow-hidden rounded-full bg-surface-secondary"
        role="progressbar"
      >
        <div
          className={clsx("h-full", current > max ? "bg-danger" : "bg-accent")}
          style={{ width: `${pct}%` }}
        />
      </div>
      {compact ? null : (
        <span className="type-data type-small text-muted">
          {current} / {max}
        </span>
      )}
    </div>
  );
}
