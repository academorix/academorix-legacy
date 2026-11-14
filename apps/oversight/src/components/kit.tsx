import type {
  AlertLevel,
  Band,
  BandMix,
  Count,
  InspectionStatus,
  Rate,
} from "@academorix/oversight-api";
import {
  ArrowRotateRight,
  Check,
  CircleCheck,
  CircleDashed,
  CircleExclamation,
  CircleInfo,
  Clock,
  EyeSlash,
  OctagonXmark,
  TriangleExclamation,
  ArrowUpRight,
  Xmark,
} from "@gravity-ui/icons";
import { EmptyState } from "@heroui-pro/react/empty-state";
import { Button, Chip, Skeleton } from "@heroui/react";
import { clsx } from "clsx";
import type { ComponentType, ReactNode, SVGProps } from "react";

import { useFmt } from "@/lib/format";
import { useI18n, useT } from "@/lib/i18n";

/*
 * The Oversight kit (design canvas, board CcKit, on HeroUI parts): band and level chips, the
 * privacy marks, the bands bar, initials tiles, the "worked out at" line and the page states.
 * Status and privacy marks keep the Academorix colours in every authority's brand, and each has
 * an icon or a shape and a word, never colour alone.
 */

type Icon = ComponentType<SVGProps<SVGSVGElement>>;
type Tone = "success" | "warning" | "danger" | "accent" | "default";

export function ToneChip({
  tone,
  icon: Glyph,
  label,
  size = "sm",
  children,
}: {
  tone: Tone;
  icon: Icon;
  label: string;
  size?: "sm" | "md" | "lg";
  children?: ReactNode;
}) {
  return (
    <Chip color={tone} size={size} variant="soft">
      <Glyph aria-hidden className="size-3 shrink-0" />
      <Chip.Label>{label}</Chip.Label>
      {children}
    </Chip>
  );
}

const BAND: Record<Band, { tone: Tone; icon: Icon }> = {
  meets: { tone: "success", icon: CircleCheck },
  improving: { tone: "warning", icon: ArrowUpRight },
  below: { tone: "danger", icon: Xmark },
  provisional: { tone: "default", icon: CircleDashed },
  none: { tone: "default", icon: CircleDashed },
};

/** A band with its word from the authority's set, and the score when there is one. */
export function BandChip({ band, score }: { band: Band; score?: number | null }) {
  const { band: word } = useI18n();
  const { n } = useFmt();
  return (
    <ToneChip icon={BAND[band].icon} label={word(band)} tone={BAND[band].tone}>
      {score != null ? (
        <span className="ms-1 border-s border-current ps-1.5">{n(score)}</span>
      ) : null}
    </ToneChip>
  );
}

const LEVEL: Record<AlertLevel, { tone: Tone; icon: Icon }> = {
  serious: { tone: "danger", icon: OctagonXmark },
  warning: { tone: "warning", icon: TriangleExclamation },
  info: { tone: "default", icon: CircleInfo },
};

/** An alert's level. Serious is always the red octagon, in every authority's brand. */
export function LevelChip({ level, size }: { level: AlertLevel; size?: "sm" | "md" | "lg" }) {
  const t = useT();
  return (
    <Chip
      color={LEVEL[level].tone}
      size={size ?? "sm"}
      variant={level === "serious" ? "primary" : "soft"}
    >
      {(() => {
        const Glyph = LEVEL[level].icon;
        return <Glyph aria-hidden className="size-3 shrink-0" />;
      })()}
      <Chip.Label>{t(`oversight.level.${level}`)}</Chip.Label>
    </Chip>
  );
}

const VISIT: Record<InspectionStatus, { tone: Tone; icon: Icon }> = {
  done: { tone: "success", icon: Check },
  on_site: { tone: "accent", icon: CircleExclamation },
  next: { tone: "default", icon: Clock },
  planned: { tone: "default", icon: Clock },
  cancelled: { tone: "default", icon: Xmark },
};

export function VisitChip({
  status,
  size = "sm",
}: {
  status: InspectionStatus;
  size?: "sm" | "lg";
}) {
  const t = useT();
  return (
    <ToneChip
      icon={VISIT[status].icon}
      label={t(`oversight.visit.status.${status}`)}
      size={size}
      tone={VISIT[status].tone}
    />
  );
}

/**
 * The suppression mark. It prints what the server sent (`Count` or `Rate` of the contract) and
 * never works a small number out itself: the floor in the words is the authority's.
 */
function Mark({ children }: { children: ReactNode }) {
  return (
    <span className="hatch inline-flex h-[1.6em] items-center gap-1 rounded-sm border border-border px-1.5 align-middle text-[0.8em] font-medium whitespace-nowrap text-muted">
      <EyeSlash aria-hidden className="size-[1em] shrink-0" />
      {children}
    </span>
  );
}

export function CountValue({ value }: { value: Count }) {
  const t = useT();
  const { n } = useFmt();
  if (value.kind === "value") return <>{n(value.n)}</>;
  return (
    <Mark>
      {value.reason === "floor" ? t("oversight.privacy.fewerThan") : t("oversight.privacy.hidden")}
    </Mark>
  );
}

export function RateValue({ value }: { value: Rate }) {
  const t = useT();
  const { pct } = useFmt();
  if (value.kind === "value") return <>{pct(value.pct)}</>;
  return <Mark>{t("oversight.privacy.tooFew")}</Mark>;
}

/** A count or a rate as plain text, for a sentence, a KPI value or an accessible name. */
export function usePrivacyText() {
  const t = useT();
  const { n, pct } = useFmt();
  return {
    count: (value: Count) =>
      value.kind === "value"
        ? n(value.n)
        : value.reason === "floor"
          ? t("oversight.privacy.fewerThan")
          : t("oversight.privacy.hidden"),
    rate: (value: Rate) =>
      value.kind === "value" ? pct(value.pct) : t("oversight.privacy.tooFew"),
  };
}

/** Initials for an adult named on their own authority's screens. Never a photograph. */
export function InitialsTile({
  initials,
  size = "md",
  tone = "default",
}: {
  initials: string;
  size?: "sm" | "md" | "lg";
  tone?: "default" | "brand";
}) {
  return (
    <span
      aria-hidden
      className={clsx(
        "inline-grid shrink-0 place-items-center rounded-md font-semibold tracking-wide",
        size === "sm" && "size-6 text-[10px]",
        size === "md" && "size-8 text-xs",
        size === "lg" && "size-12 text-base",
        tone === "brand"
          ? "bg-accent text-accent-foreground"
          : "bg-surface-tertiary text-foreground",
      )}
    >
      {initials}
    </span>
  );
}

/** The four bands as one bar, each part with its own shape in the legend beside it. */
const BAND_BAR: readonly { key: keyof BandMix; fill: string; shape: string }[] = [
  { key: "meets", fill: "bg-success", shape: "rounded-full" },
  { key: "improving", fill: "bg-warning", shape: "rounded-sm" },
  { key: "below", fill: "bg-danger", shape: "rotate-45 scale-90 rounded-sm" },
  { key: "provisional", fill: "bg-muted", shape: "rounded-full" },
];

export function BandShape({ band }: { band: keyof BandMix }) {
  const b = BAND_BAR.find((x) => x.key === band)!;
  return (
    <span
      aria-hidden
      className={clsx(
        "inline-block size-2.5 shrink-0",
        b.shape,
        band === "provisional" ? "border-[1.5px] border-dashed border-foreground" : b.fill,
      )}
    />
  );
}

export function BandsBar({ mix, large = false }: { mix: BandMix; large?: boolean }) {
  const { band } = useI18n();
  const { n } = useFmt();
  const label = BAND_BAR.map((b) => `${band(b.key)} ${n(mix[b.key])}`).join(", ");
  return (
    <div className="space-y-3">
      <div
        aria-label={label}
        className={clsx("flex gap-[3px]", large ? "h-6" : "h-3.5")}
        role="img"
      >
        {BAND_BAR.filter((b) => mix[b.key] > 0).map((b) => (
          <span
            key={b.key}
            className={clsx(
              "min-w-1.5 rounded-sm",
              b.key === "provisional" ? "hatch border border-border" : b.fill,
            )}
            style={{ flexGrow: mix[b.key], flexBasis: 0 }}
          />
        ))}
      </div>
      <ul className="flex flex-wrap gap-x-5 gap-y-2">
        {BAND_BAR.map((b) => (
          <li key={b.key} className="flex items-center gap-2 whitespace-nowrap">
            <BandShape band={b.key} />
            <span>{band(b.key)}</span>
            <b className="font-semibold">{n(mix[b.key])}</b>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * A single-series data bar (design canvas cc-track): a share of a whole, with its accessible name.
 * Data colours are not part of an authority's brand: the bar keeps the Academorix colour.
 */
export function DataBar({ share, label }: { share: number; label: string }) {
  return (
    <span
      aria-label={label}
      className="block h-2.5 w-full overflow-hidden rounded-sm bg-surface-tertiary"
      role="img"
    >
      <span
        className="block h-full bg-(--brand-mark)"
        style={{ width: `${Math.max(0, Math.min(100, share))}%` }}
      />
    </span>
  );
}

/** "Worked out at 02:00" with the clock glyph. */
export function AsOfLine({ at, children }: { at: string; children?: ReactNode }) {
  const t = useT();
  const { time } = useFmt();
  return (
    <span className="inline-flex items-center gap-1.5 text-xs whitespace-nowrap text-muted">
      <Clock aria-hidden className="size-3" />
      {children ?? t("oversight.asOf.workedOut", { time: time(at) })}
    </span>
  );
}

/** A titled block on a page: a surface with a heading in the authority's heading face. */
export function Panel({
  title,
  aside,
  children,
  className,
}: {
  title: string;
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={clsx("min-w-0 rounded-lg bg-surface p-4 shadow-surface sm:p-5", className)}>
      <header className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="type-section-title">{title}</h2>
        {aside}
      </header>
      {children}
    </section>
  );
}

/** A figure with its label above and a line under it, inside a panel. */
export function Stat({
  label,
  value,
  hint,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
}) {
  return (
    <div className="min-w-0 space-y-1">
      <p className="text-sm text-muted">{label}</p>
      <p className="text-2xl leading-tight font-semibold">{value}</p>
      {hint ? <p className="text-xs text-muted">{hint}</p> : null}
    </div>
  );
}

/** A page or block loading: skeleton rows in one status region (ui.md §5). */
export function Loading({ rows = 6 }: { rows?: number }) {
  const t = useT();
  return (
    <div
      aria-busy="true"
      aria-label={t("oversight.state.loading")}
      className="space-y-3 py-6"
      role="status"
    >
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-9 w-full rounded-md" />
      ))}
    </div>
  );
}

/** A read that failed, with a retry (ui.md §3: HeroUI Pro EmptyState for empty and error). */
export function LoadError({ onRetry }: { onRetry: () => void }) {
  const t = useT();
  return (
    <EmptyState role="alert">
      <EmptyState.Header>
        <EmptyState.Media variant="icon">
          <CircleExclamation aria-hidden className="size-5" />
        </EmptyState.Media>
        <EmptyState.Title>{t("oversight.state.error.title")}</EmptyState.Title>
        <EmptyState.Description>{t("oversight.state.error.body")}</EmptyState.Description>
      </EmptyState.Header>
      <EmptyState.Content>
        <Button size="sm" variant="secondary" onPress={onRetry}>
          <ArrowRotateRight aria-hidden className="size-4 rtl:-scale-x-100" />
          {t("oversight.state.error.retry")}
        </Button>
      </EmptyState.Content>
    </EmptyState>
  );
}

/** Loading, failed or ready: every screen's read goes through this. */
export function QueryState<T>({
  query,
  rows,
  children,
}: {
  query: { data: T | undefined; isPending: boolean; isError: boolean; refetch: () => unknown };
  rows?: number;
  children: (data: T) => ReactNode;
}) {
  if (query.data !== undefined) return <>{children(query.data)}</>;
  if (query.isError) return <LoadError onRetry={() => void query.refetch()} />;
  return <Loading rows={rows} />;
}
