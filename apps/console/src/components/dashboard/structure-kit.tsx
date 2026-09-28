
import type { RegistrationState, SeasonStatus } from "@academorix/domain";
import {
  Archive,
  CircleCheck,
  CircleInfo,
  Clock,
  Lock,
  TriangleExclamation,
} from "@gravity-ui/icons";
import { Chip, Label, ListBox, Select } from "@heroui/react";
import type { ReactNode } from "react";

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

const SEASON: Record<SeasonStatus, { tone: Tone; icon: Icon; label: string }> = {
  upcoming: { tone: "accent", icon: Clock, label: "Upcoming" },
  active: { tone: "success", icon: CircleCheck, label: "Active" },
  closed: { tone: "default", icon: Lock, label: "Closed" },
  archived: { tone: "default", icon: Archive, label: "Archived" },
};

export const SEASON_LABEL = (s: SeasonStatus) => SEASON[s].label;

export function SeasonChip({ status }: { status: SeasonStatus }) {
  return <Soft {...SEASON[status]} />;
}

/** Verb for a transition button: "Activate", "Close", "Archive". */
export const TRANSITION_VERB: Record<SeasonStatus, string> = {
  upcoming: "Reopen",
  active: "Activate",
  closed: "Close",
  archived: "Archive",
};

const REG: Record<RegistrationState, { tone: Tone; icon: Icon; label: string }> = {
  scheduled: { tone: "accent", icon: Clock, label: "Scheduled" },
  open: { tone: "success", icon: CircleCheck, label: "Open" },
  full: { tone: "warning", icon: TriangleExclamation, label: "Full" },
  closed: { tone: "default", icon: Lock, label: "Closed" },
};

export function RegistrationChip({ state }: { state: RegistrationState | null }) {
  if (!state) return <Soft tone="default" icon={CircleInfo} label="No windows" />;
  return <Soft {...REG[state]} />;
}

export function EnabledChip({ enabled }: { enabled: boolean }) {
  return enabled ? (
    <Soft tone="success" icon={CircleCheck} label="Enabled" />
  ) : (
    <Soft tone="default" icon={CircleInfo} label="Off" />
  );
}

/** Shown instead of edit controls when the server says the caller can't manage. */
export function ViewOnlyNote({ children }: { children?: ReactNode }) {
  return (
    <p className="type-small inline-flex items-center gap-1.5 text-muted">
      <Lock aria-hidden className="size-3.5" />
      {children ?? "View only — owners and admins can make changes."}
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
    <Select
      className={className ?? "w-full"}
      isDisabled={isDisabled}
      selectedKey={value}
      onSelectionChange={(k) => k !== null && onChange(String(k))}
    >
      <Label>{label}</Label>
      <Select.Trigger>
        <Select.Value />
        <Select.Indicator />
      </Select.Trigger>
      <Select.Popover>
        <ListBox>
          {options.map((o) => (
            <ListBox.Item key={o.id} id={o.id} textValue={o.label}>
              {o.label}
              <ListBox.ItemIndicator />
            </ListBox.Item>
          ))}
        </ListBox>
      </Select.Popover>
    </Select>
  );
}

