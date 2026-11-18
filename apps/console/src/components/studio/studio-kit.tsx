import type { StudioPlayer, StudioSessionRef } from "@academorix/api";
import { useAdminEvents, useAttachToSession } from "@academorix/api/react";
import { eligibilityDimensions, type Id } from "@academorix/domain";
import {
  ArrowsRotateRight,
  CircleCheck,
  CircleCheckFill,
  CircleExclamationFill,
  Clock,
  HeartCrack,
  Lock,
  Pencil,
} from "@gravity-ui/icons";
import { Button, Chip } from "@heroui/react";
import { clsx } from "clsx";
import { useId, useMemo, useState, type ReactNode } from "react";
import { NavLink } from "react-router";

import { useT } from "@/lib/i18n";

import { errorMessage } from "@/components/dashboard/crud/use-resource";
import { notify } from "@/components/platform/notify";
import { formatShortDate, formatTimeRange } from "@/components/dashboard/format";
import { EnumCombobox } from "@/components/dashboard/pickers";
import { ToneChip, type ChipTone } from "@/components/dashboard/tone-chip";
import { useNow } from "@/lib/use-now";

/** Toast an API failure the console way. */
export function toastError(title: string, e: unknown) {
  notify.danger(title, { description: errorMessage(e) });
}

/*
 * Hand-rolled inputs use the shared field tokens (packages/figentra/theming semantic theme): no border, a
 * filled `bg-field` distinct from the page and the card, the field radius, and an accent focus
 * ring — the same look as HeroUI's own fields.
 */
const fieldBase =
  "rounded-control bg-field text-field-foreground placeholder:text-field-placeholder outline-none transition-colors hover:bg-field-hover focus-visible:ring-2 focus-visible:ring-focus disabled:opacity-60";

/** A regular field (forms, the plan builder). */
export const fieldClass = `w-full px-2.5 py-1.5 type-small ${fieldBase}`;

/** A compact field (toolbars such as the timeline). */
export const compactFieldClass = `px-2 py-1 type-caption ${fieldBase}`;

export function TextInput({
  label,
  value,
  onChange,
  placeholder,
  disabled,
  className,
  hideLabel,
  maxLength,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  hideLabel?: boolean;
  maxLength?: number;
}) {
  const id = useId();
  return (
    <div className={clsx("flex min-w-0 flex-col gap-1", className)}>
      <label className={clsx("type-label text-muted", hideLabel && "sr-only")} htmlFor={id}>
        {label}
      </label>
      <input
        className={fieldClass}
        disabled={disabled}
        id={id}
        maxLength={maxLength}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

export function TextArea({
  label,
  value,
  onChange,
  rows = 3,
  disabled,
  placeholder,
  maxLength,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  rows?: number;
  disabled?: boolean;
  placeholder?: string;
  maxLength?: number;
}) {
  const id = useId();
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label className="type-label text-muted" htmlFor={id}>
        {label}
      </label>
      <textarea
        className={clsx(fieldClass, "resize-y")}
        disabled={disabled}
        id={id}
        maxLength={maxLength}
        placeholder={placeholder}
        rows={rows}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

export function NumberInput({
  label,
  value,
  onChange,
  min,
  max,
  step = 1,
  disabled,
  className,
  suffix,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean;
  className?: string;
  suffix?: string;
}) {
  const id = useId();
  return (
    <div className={clsx("flex min-w-0 flex-col gap-1", className)}>
      <label className="type-label text-muted" htmlFor={id}>
        {label}
      </label>
      <span className="flex items-center gap-1.5">
        <input
          className={clsx(fieldClass, "tabular-nums")}
          disabled={disabled}
          id={id}
          inputMode="numeric"
          max={max}
          min={min}
          step={step}
          type="number"
          value={Number.isFinite(value) ? value : ""}
          onChange={(e) => {
            const n = Number(e.target.value);
            if (Number.isFinite(n)) onChange(n);
          }}
        />
        {suffix ? <span className="type-small text-muted">{suffix}</span> : null}
      </span>
    </div>
  );
}

export function SelectInput<T extends string>({
  label,
  value,
  onChange,
  options,
  disabled,
  className,
  hideLabel,
  isLoading,
  emptyLabel,
  placeholder,
}: {
  label: string;
  value: T;
  onChange: (v: T) => void;
  options: readonly { id: T; label: string }[];
  disabled?: boolean;
  className?: string;
  hideLabel?: boolean;
  /** The picker's own loading state (spinner in the trigger and the list). */
  isLoading?: boolean;
  /** Shown in the open list when there is nothing to pick. */
  emptyLabel?: string;
  placeholder?: string;
}) {
  return (
    <EnumCombobox
      className={clsx("min-w-0", className)}
      emptyLabel={emptyLabel}
      hideLabel={hideLabel}
      isDisabled={disabled}
      isLoading={isLoading}
      label={label}
      placeholder={placeholder}
      options={options}
      value={value}
      onChange={(k) => k !== null && onChange(k as T)}
    />
  );
}

/** Section links shared by every Studio page. */
export function StudioNav() {
  const t = useT();
  const links = [
    { to: "/studio", label: t("console.studio.kit.boardsAndPlans"), end: true },
    { to: "/development/drills", label: t("console.studio.kit.drillLibrary"), end: false },
    { to: "/development/curricula", label: t("console.studio.kit.curricula"), end: false },
    { to: "/studio/event-map", label: t("console.studio.kit.eventMaps"), end: false },
  ];
  return (
    <nav aria-label={t("console.studio.kit.coachStudio")} className="flex flex-wrap gap-1">
      {links.map((l) => (
        <NavLink
          key={l.to}
          className={({ isActive }) =>
            clsx(
              "rounded-full px-3 py-1 type-small font-semibold transition-colors",
              isActive ? "bg-foreground text-background" : "text-muted hover:bg-surface-secondary",
            )
          }
          end={l.end}
          to={l.to}
        >
          {l.label}
        </NavLink>
      ))}
    </nav>
  );
}

/** RSVP / availability / eligibility for a squad member — words + icon, never colour alone. */
export function PlayerStatus({ p, compact }: { p: StudioPlayer; compact?: boolean }) {
  const t = useT();
  const items: {
    key: string;
    icon: ReactNode;
    label: string;
    tone: "danger" | "warning" | "success" | "default";
  }[] = [];
  if (p.availability === "unavailable")
    items.push({
      key: "av",
      icon: <HeartCrack aria-hidden className="size-3" />,
      label: p.availabilityNote ?? t("console.studio.kit.unavailable"),
      tone: "danger",
    });
  else if (p.availability === "doubtful")
    items.push({
      key: "av",
      icon: <CircleExclamationFill aria-hidden className="size-3" />,
      label: p.availabilityNote ?? t("console.studio.kit.doubtful"),
      tone: "warning",
    });
  // Eligibility (may they play?) and attention (must staff act?) are separate chips (spec 051 D9).
  if (p.eligibility && p.eligibility !== "eligible") {
    const { eligibility, attention } = eligibilityDimensions(p.eligibility);
    const tone = eligibility === "ineligible" ? "danger" : "warning";
    items.push({
      key: "el",
      icon: <CircleExclamationFill aria-hidden className="size-3" />,
      label: t.dynamic(`status.eligibility.${eligibility}`, eligibility),
      tone,
    });
    if (attention)
      items.push({
        key: "att",
        icon: <CircleExclamationFill aria-hidden className="size-3" />,
        label: t.dynamic(`status.attention.${attention}`, attention),
        tone,
      });
  }
  if (p.rsvp === "confirmed")
    items.push({
      key: "rsvp",
      icon: <CircleCheckFill aria-hidden className="size-3" />,
      label: t("console.studio.kit.going"),
      tone: "success",
    });
  else if (p.rsvp === "pending")
    items.push({
      key: "rsvp",
      icon: <Clock aria-hidden className="size-3" />,
      label: t("console.studio.kit.noReply"),
      tone: "default",
    });
  if (!items.length)
    return compact ? null : (
      <span className="type-small text-muted">{t("console.studio.kit.available")}</span>
    );
  return (
    <span className="flex flex-wrap gap-1">
      {items.map((i) => (
        <Chip key={i.key} color={i.tone} size="sm" variant="soft">
          {i.icon}
          <Chip.Label>{compact && i.key === "rsvp" ? i.label : i.label}</Chip.Label>
        </Chip>
      ))}
    </span>
  );
}

/** Upcoming sessions of a team (next 6 weeks), for attaching a plan or lineup. */
export function useTeamSessions(
  teamId: Id<"team"> | null | undefined,
  kind?: "match" | "training",
) {
  const openedAt = useNow();
  const range = useMemo(() => {
    const from = new Date(openedAt);
    from.setHours(0, 0, 0, 0);
    const to = new Date(from.getTime() + 42 * 86_400_000);
    return { from: from.toISOString(), to: to.toISOString() };
  }, [openedAt]);
  const q = useAdminEvents({ ...range, teamId: teamId ?? undefined });
  const sessions = (q.data ?? [])
    .map((s) => s.event)
    .filter((e) => e.status !== "cancelled" && (!kind || e.kind === kind))
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  return { ...q, sessions: teamId ? sessions : [] };
}

/** "Attach to session": pick one of the team's upcoming sessions, or detach. */
export function SessionAttach({
  kind,
  itemId,
  teamId,
  session,
  canEdit,
}: {
  kind: "plan" | "lineup";
  itemId: Id<"sessionPlan"> | Id<"lineup">;
  teamId: Id<"team"> | null;
  session: StudioSessionRef | null;
  canEdit: boolean;
}) {
  const t = useT();
  const { sessions, isLoading } = useTeamSessions(teamId, kind === "lineup" ? "match" : undefined);
  const attach = useAttachToSession();
  const [pick, setPick] = useState<string>("");
  const choose = pick || sessions.find((s) => s.id !== session?.id)?.id || "";

  if (!teamId)
    return (
      <p className="type-small text-muted">
        {kind === "lineup"
          ? t("console.studio.kit.pickTeamLineup")
          : t("console.studio.kit.pickTeamPlan")}
      </p>
    );

  const run = (eventId: Id<"event"> | null) =>
    attach.mutate(
      { kind, id: itemId, eventId },
      {
        onSuccess: () =>
          notify.success(
            eventId ? t("console.studio.kit.attached") : t("console.studio.kit.detached"),
          ),
        onError: (e) => toastError(t("console.studio.kit.attachFailed"), e),
      },
    );

  return (
    <div className="space-y-2">
      {session ? (
        <p className="type-small">
          <span className="font-semibold">{session.title}</span>
          <span className="block type-small text-muted">
            {formatShortDate(session.startsAt)} ·{" "}
            {formatTimeRange(session.startsAt, session.endsAt)} · {session.minutes} min
          </span>
        </p>
      ) : (
        <p className="type-small text-muted">{t("console.studio.kit.notAttached")}</p>
      )}
      {canEdit ? (
        <div className="flex flex-wrap items-end gap-2">
          <SelectInput
            className="min-w-52 flex-1"
            disabled={!isLoading && !sessions.length}
            emptyLabel={t("console.studio.kit.noUpcoming")}
            isLoading={isLoading}
            label={
              kind === "lineup" ? t("console.studio.kit.match") : t("console.studio.kit.session")
            }
            options={sessions.map((s) => ({
              id: s.id,
              label: `${formatShortDate(s.startsAt)} · ${s.title}${s.id === session?.id ? ` ${t("console.studio.kit.attachedSuffix")}` : ""}`,
            }))}
            placeholder={
              !isLoading && !sessions.length ? t("console.studio.kit.noUpcoming") : undefined
            }
            value={choose}
            onChange={setPick}
          />
          <Button
            isDisabled={!choose || choose === session?.id || attach.isPending}
            size="sm"
            onPress={() => run(choose as Id<"event">)}
          >
            {session ? t("console.studio.kit.moveHere") : t("console.studio.kit.attachToSession")}
          </Button>
          {session ? (
            <Button
              isDisabled={attach.isPending}
              size="sm"
              variant="secondary"
              onPress={() => run(null)}
            >
              {t("console.studio.kit.detach")}
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export type SaveState = "readOnly" | "saving" | "reconnecting" | "unsaved" | "saved";

const SAVE_STYLE: Record<SaveState, { tone: ChipTone; icon: typeof CircleCheckFill }> = {
  readOnly: { tone: "default", icon: Lock },
  saving: { tone: "default", icon: ArrowsRotateRight },
  reconnecting: { tone: "warning", icon: ArrowsRotateRight },
  unsaved: { tone: "warning", icon: Pencil },
  saved: { tone: "success", icon: CircleCheck },
};

/** The editor header's save state (board, plan): tone + icon + word, announced politely. */
export function SaveStateChip({ state, label }: { state: SaveState; label: string }) {
  return (
    <span aria-live="polite">
      <ToneChip {...SAVE_STYLE[state]} label={label} />
    </span>
  );
}

/** Minutes → "1 h 05 min" / "45 min". */
export function minutesLabel(m: number) {
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")} min`;
}
