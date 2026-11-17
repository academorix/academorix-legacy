import type {
  AlertLevel,
  Band,
  BandedCount,
  BandMix,
  Count,
  FindingSeverity,
  InspectionStatus,
  LicenceStatus,
  LiveSurface,
  PillarScore,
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
  CircleMinus,
  CirclePause,
  EyeSlash,
  FileText,
  OctagonXmark,
  TriangleExclamation,
  ArrowUpRight,
  Xmark,
} from "@gravity-ui/icons";
import { EmptyState } from "@heroui-pro/react/empty-state";
import { Button, Chip, Skeleton } from "@heroui/react";
import { clsx } from "clsx";
import type { ComponentType, ReactNode, SVGProps } from "react";

import { skeletonRows } from "@/lib/cursor-list";
import { useDensity } from "@/lib/density";
import { useFmt } from "@/lib/format";
import { ErrorState } from "@/components/kit-console/error-state";
import { StatusChip } from "@/components/kit-console/status-chip";
import { OfflineState, QueryStale } from "@/components/stale-line";
import { useI18n, useT } from "@/lib/i18n";
import { queryPhaseOf } from "@/lib/network";
import { useOnline } from "@/lib/use-online";

/*
 * The Oversight kit (design canvas, board CcKit, on HeroUI parts): band and level chips, the
 * privacy marks, the bands bar, the person avatar and the organisation tile, the "worked out at"
 * line and the page states.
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
    <StatusChip icon={Glyph} label={label} size={size} tone={tone}>
      {children}
    </StatusChip>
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
    <StatusChip
      dimension={level === "serious" ? "attention" : "status"}
      icon={LEVEL[level].icon}
      label={t(`oversight.level.${level}`)}
      size={size ?? "sm"}
      tone={LEVEL[level].tone}
    />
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
    <span className="hatch inline-flex min-h-[1.6em] max-w-full items-center gap-1 rounded-control border border-border px-1.5 align-middle text-[length:max(0.8em,12px)] font-medium text-muted">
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

/**
 * A safety count as the server sent it: the number at an office and above, a band around the
 * authority's floor below that ("None", "Fewer than 6", "6 or more").
 */
export function SafetyValue({ value }: { value: BandedCount }) {
  const t = useT();
  const { n } = useFmt();
  if (value.kind === "exact") return <>{n(value.n)}</>;
  if (value.band === "none") return <>{t("oversight.privacy.band.none")}</>;
  return (
    <Mark>
      {value.band === "under"
        ? t("oversight.privacy.band.under", { floor: value.floor })
        : t("oversight.privacy.band.atLeast", { floor: value.floor })}
    </Mark>
  );
}

/** A safety count as plain words, for a sentence. */
export function useSafetyText() {
  const t = useT();
  const { n } = useFmt();
  return (value: BandedCount) =>
    value.kind === "exact"
      ? n(value.n)
      : value.band === "none"
        ? t("oversight.privacy.band.none")
        : value.band === "under"
          ? t("oversight.privacy.band.under", { floor: value.floor })
          : t("oversight.privacy.band.atLeast", { floor: value.floor });
}

const LICENCE: Record<LicenceStatus, { tone: Tone; icon: Icon }> = {
  licensed: { tone: "success", icon: CircleCheck },
  conditions: { tone: "success", icon: CircleExclamation },
  expiring: { tone: "warning", icon: Clock },
  lapsed: { tone: "danger", icon: CircleMinus },
  paused: { tone: "warning", icon: CirclePause },
  suspended: { tone: "danger", icon: CirclePause },
  revoked: { tone: "danger", icon: Xmark },
  applicant: { tone: "default", icon: FileText },
};

const TONE_TEXT: Record<Tone, string> = {
  success: "text-success",
  warning: "text-warning",
  danger: "text-danger",
  accent: "text-mark",
  default: "text-muted",
};

/** A licence's state as its icon alone, for a mark on a map (the word is in the mark's name). */
export function LicenceMark({ status }: { status: LicenceStatus }) {
  const Glyph = LICENCE[status].icon;
  return (
    <Glyph aria-hidden className={clsx("size-3.5 shrink-0", TONE_TEXT[LICENCE[status].tone])} />
  );
}

/** A licence's state: the same icon and word in every authority's brand. */
export function LicenceChip({ status }: { status: LicenceStatus }) {
  const t = useT();
  return (
    <ToneChip
      icon={LICENCE[status].icon}
      label={t(`oversight.licence.status.${status}`)}
      tone={LICENCE[status].tone}
    />
  );
}

/** The date that goes with a licence's state: valid to, paused until, or submitted on. */
export function useLicenceLine() {
  const t = useT();
  const { date } = useFmt();
  return (licence: { status: LicenceStatus; validTo?: string; date?: string }) => {
    if (licence.status === "applicant" && licence.date)
      return t("oversight.licence.submitted", { date: date(licence.date) });
    if (licence.status === "paused" && licence.date)
      return t("oversight.licence.until", { date: date(licence.date) });
    return licence.validTo ? t("oversight.licence.validTo", { date: date(licence.validTo) }) : "";
  };
}

/**
 * The scorecard's pillars (design canvas cc-pillars): the track's length is the pillar's weight,
 * the fill its points. A failed gate is said in words beside the pillar, never by colour alone.
 */
export function PillarLine({ pillar: p, widest }: { pillar: PillarScore; widest: number }) {
  const t = useT();
  const { n } = useFmt();
  const name = t(`oversight.pillar.${p.key}`);
  return (
    <span className="grid w-full grid-cols-[minmax(0,1fr)_minmax(0,5rem)_auto] items-center gap-3 text-sm sm:grid-cols-[minmax(0,1fr)_minmax(0,9rem)_auto]">
      <span className="flex min-w-0 flex-wrap items-center gap-x-2 leading-tight">
        <span className="min-w-0">{name}</span>
        {p.gateFailed ? (
          <Chip color="danger" size="sm" variant="primary">
            <Chip.Label>{t("oversight.pillar.gateFailed")}</Chip.Label>
          </Chip>
        ) : null}
      </span>
      <span
        aria-label={t("oversight.pillar.points", {
          name,
          points: p.points,
          weight: p.weight,
        })}
        className="block h-2.5 overflow-hidden rounded-mark bg-surface-tertiary"
        role="img"
        style={{ width: `${(p.weight / widest) * 100}%` }}
      >
        <span
          className={clsx("block h-full", p.gateFailed ? "bg-danger" : "bg-mark")}
          style={{ width: `${(p.points / p.weight) * 100}%` }}
        />
      </span>
      <span className="whitespace-nowrap">
        <b className="font-semibold">{n(p.points)}</b>{" "}
        <span className="text-muted">{t("oversight.common.ofTotal", { total: n(p.weight) })}</span>
      </span>
    </span>
  );
}

export function PillarBars({ pillars }: { pillars: readonly PillarScore[] }) {
  const widest = Math.max(...pillars.map((p) => p.weight));
  return (
    <ul className="space-y-2">
      {pillars.map((p) => (
        <li key={p.key}>
          <PillarLine pillar={p} widest={widest} />
        </li>
      ))}
    </ul>
  );
}

/** Label and value pairs in two columns (a drawer's or a side panel's facts). */
export function Facts({ children }: { children: ReactNode }) {
  return (
    <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-sm">{children}</dl>
  );
}
export function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-muted">{label}</dt>
      <dd className="min-w-0">{children}</dd>
    </>
  );
}

/** Findings by severity as words: "1 critical, 2 minor", or "no findings". */
export function useFindingsText() {
  const t = useT();
  const { list } = useFmt();
  return (f: Partial<Record<FindingSeverity, number>>) => {
    const parts = (["critical", "major", "minor"] as const)
      .filter((s) => (f[s] ?? 0) > 0)
      .map((s) => t(`oversight.finding.count.${s}`, { count: f[s] ?? 0 }));
    return parts.length ? list(parts) : t("oversight.finding.none");
  };
}

// A person is drawn by the one shared avatar (`components/person-avatar.tsx`).
export { PersonAvatar, PersonLine } from "@/components/person-avatar";

/**
 * The initials of an organisation (the authority, an academy). A person never gets this tile:
 * a person is drawn with `PersonAvatar`.
 */
export function OrgTile({
  initials,
  size = "md",
  tone = "default",
}: {
  initials: string;
  size?: "sm" | "md" | "lg";
  /** `brand-reversed` sits on the brand colour itself (the band, the sign-in's brand panel). */
  tone?: "default" | "brand" | "brand-reversed";
}) {
  return (
    <span
      aria-hidden
      className={clsx(
        "inline-grid shrink-0 place-items-center rounded-control font-semibold tracking-wide",
        size === "sm" && "size-6 type-caption",
        size === "md" && "size-8 text-xs",
        size === "lg" && "size-14 text-lg",
        tone === "brand" && "bg-accent text-accent-foreground",
        tone === "brand-reversed" && "bg-accent-foreground text-accent",
        tone === "default" && "bg-surface-tertiary text-foreground",
      )}
    >
      {initials}
    </span>
  );
}

/** The bands in the order every figure lists them. */
export const BAND_ORDER = ["meets", "improving", "below", "provisional"] as const;

/** The four bands as one bar, each part with its own shape in the legend beside it. */
const BAND_BAR: readonly { key: keyof BandMix; fill: string; shape: string }[] = [
  { key: "meets", fill: "bg-success", shape: "rounded-full" },
  { key: "improving", fill: "bg-warning", shape: "rounded-mark" },
  { key: "below", fill: "bg-danger", shape: "rotate-45 scale-90 rounded-mark" },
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

export function BandsBar({
  mix,
  large = false,
  compact = false,
}: {
  mix: BandMix;
  large?: boolean;
  /** The bar alone, named for assistive technology, with no legend (a table cell). */
  compact?: boolean;
}) {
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
              "min-w-1.5 rounded-mark",
              b.key === "provisional" ? "hatch border border-border" : b.fill,
            )}
            style={{ flexGrow: mix[b.key], flexBasis: 0 }}
          />
        ))}
      </div>
      {compact ? null : (
        <ul className="flex flex-wrap gap-x-5 gap-y-2">
          {BAND_BAR.map((b) => (
            <li key={b.key} className="flex items-center gap-2 whitespace-nowrap">
              <BandShape band={b.key} />
              <span>{band(b.key)}</span>
              <b className="font-semibold">{n(mix[b.key])}</b>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * A single-series data bar (design canvas cc-track): a share of a whole, with its accessible name.
 * Inside an authority's brand a data mark takes the authority's own colour (`--mark`, past the theme
 * engine's contrast gate in both modes), never the Academorix lime; a status uses its status colour.
 */
export function DataBar({ share, label }: { share: number; label: string }) {
  return (
    <span
      aria-label={label}
      className="block h-2.5 w-full overflow-hidden rounded-mark bg-surface-tertiary"
      role="img"
    >
      <span
        className="block h-full bg-mark"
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
    <section
      className={clsx("min-w-0 rounded-surface bg-surface p-4 shadow-surface sm:p-5", className)}
    >
      <header className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="type-section-title">{title}</h2>
        {aside}
      </header>
      {children}
    </section>
  );
}

/**
 * A page or block loading: skeleton rows in one status region (ui.md §5). With no network whatever is
 * loading is waiting for it (reads pause offline), so the region says so in words above the rows: a
 * skeleton alone would look like a page that is about to arrive.
 */
export function Loading({ rows = 6 }: { rows?: number }) {
  const t = useT();
  const online = useOnline();
  // More, thinner rows where the person chose a denser view.
  const { density } = useDensity();
  const count = Math.round((rows * skeletonRows(density)) / skeletonRows("comfortable"));
  return (
    <div
      aria-busy="true"
      aria-label={t(online ? "oversight.state.loading" : "oversight.state.offline.title")}
      className="space-y-3 py-6"
      role="status"
    >
      {online ? null : <p className="text-sm text-muted">{t("oversight.state.offline.body")}</p>}
      {Array.from({ length: count }, (_, i) => (
        <Skeleton key={i} className="h-9 w-full rounded-control" />
      ))}
    </div>
  );
}

/**
 * A read that failed, with a retry (ui.md §3: HeroUI Pro EmptyState for empty and error). Given the
 * `error` it failed with, it is the shared `ErrorState`: classed by what the server answered (no access,
 * not available, no connection, a wait to count down, a step-up to confirm) with the request id. Without
 * one it is the plain "This didn't load".
 */
export function LoadError({ onRetry, error }: { onRetry: () => void; error?: unknown }) {
  const t = useT();
  if (error !== undefined && error !== null) return <ErrorState error={error} onRetry={onRetry} />;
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

/**
 * Loading, failed or ready: every screen's read goes through this (ui.md 5g.7).
 *
 *   rows        shown, with a stale line above them when they may be old (no network, a refresh that
 *               failed, or older than the surface allows: `surface`, `staleAfterSeconds`)
 *   failed      the shared `ErrorState`, classed by the error, with its request id and next step
 *   paused      no network and nothing to show: "Waiting for a connection", never a skeleton that
 *               does not end
 *   otherwise   the skeleton
 */
export function QueryState<T>({
  query,
  rows,
  children,
  surface,
  staleAfterSeconds,
  compact = false,
}: {
  query: {
    data: T | undefined;
    isPending: boolean;
    isError: boolean;
    /** What the server answered: the state is classed by it (not found, no access, no connection). */
    error?: unknown;
    refetch: () => unknown;
    /** `paused` while the read waits for the network. */
    fetchStatus?: "fetching" | "paused" | "idle";
    /** A refresh failed while rows were on screen. */
    isRefetchError?: boolean;
    /** When the rows were last answered (ms since the epoch). */
    dataUpdatedAt?: number;
  };
  rows?: number;
  children: (data: T) => ReactNode;
  /** The live surface these rows belong to: the line reads the server's own word that it is old. */
  surface?: LiveSurface;
  /** How old the rows may get before the line says so, for a view with no live surface. */
  staleAfterSeconds?: number;
  /** A part of a page with its own read: its error is drawn at the size of the part. */
  compact?: boolean;
}) {
  const phase = queryPhaseOf({
    hasData: query.data !== undefined,
    isError: query.isError,
    paused: query.fetchStatus === "paused",
  });
  if (phase === "rows" && query.data !== undefined)
    return (
      <>
        <QueryStale query={query} staleAfterSeconds={staleAfterSeconds} surface={surface} />
        {children(query.data)}
      </>
    );
  if (phase === "error")
    return (
      <ErrorState compact={compact} error={query.error} onRetry={() => void query.refetch()} />
    );
  if (phase === "offline") return <OfflineState onRetry={() => void query.refetch()} />;
  return <Loading rows={rows} />;
}
