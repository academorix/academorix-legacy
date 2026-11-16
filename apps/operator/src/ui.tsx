import { requestIdOf } from "@academorix/api";
import type { BrandIllustrationName } from "@academorix/brand/illustrations";
import { ArrowRotateRight, CircleCheck, CircleExclamation, Magnifier } from "@gravity-ui/icons";
import { EmptyState } from "@heroui-pro/react/empty-state";
import { Timeline } from "@heroui-pro/react/timeline";
import {
  Alert,
  AlertDialog,
  Button,
  Description,
  FieldError,
  Label,
  SearchField,
  Separator,
  Skeleton,
  Table,
  TextArea,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
} from "@heroui/react";
import { useState, type ReactNode } from "react";

import { PageActions } from "./components/page-actions";
import { Spot } from "./components/website/spot";
import { nextChoices } from "./lib/choice";
import { useT } from "./lib/i18n";

/* Page header + the three states every screen has (docs/standards/ui.md §5). */

/**
 * The page header every screen uses: title, an optional one-line description, and the page's
 * actions. `actions` render in the shell's top-bar slot (next to the breadcrumb), not in the page;
 * `badge` sits next to the title (an academy's lifecycle); `children` is for content that belongs
 * beside the title itself (a status chip, a count).
 */
export function PageHeader({
  title,
  badge,
  info,
  description,
  actions,
  children,
}: {
  title: string;
  /** Shown next to the title, e.g. an academy's lifecycle. */
  badge?: ReactNode;
  /** The info icon right after the title (boards: Website words, Starter templates). */
  info?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-3">
          <span className="flex items-center gap-2">
            <h1 className="font-heading text-[28px] leading-7 font-extrabold uppercase italic rtl:not-italic">
              {title}
            </h1>
            {info}
          </span>
          {badge}
        </div>
        {description ? <p className="max-w-4xl text-[13px] text-muted">{description}</p> : null}
      </div>
      {children}
      {actions ? <PageActions>{actions}</PageActions> : null}
    </header>
  );
}

/** The refresh button every list and board has, in the shell's action slot. */
export function RefreshAction({
  onRefresh,
  isPending,
}: {
  onRefresh: () => void;
  isPending?: boolean;
}) {
  const t = useT();
  return (
    <Button
      isIconOnly
      aria-label={t("ops.health.refresh")}
      isPending={isPending}
      size="sm"
      variant="secondary"
      onPress={onRefresh}
    >
      <ArrowRotateRight aria-hidden className="size-4 rtl:-scale-x-100" />
    </Button>
  );
}

/** A named search box for a list (the grid below filters on the value). */
export function SearchBox({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <SearchField
      aria-label={label}
      className="w-full sm:w-72"
      name="search"
      value={value}
      onChange={onChange}
    >
      <Label className="sr-only">{label}</Label>
      <SearchField.Group>
        <SearchField.SearchIcon />
        <SearchField.Input placeholder={label} />
        <SearchField.ClearButton />
      </SearchField.Group>
    </SearchField>
  );
}

/** Search and filters above a grid, in one row. */
export function Toolbar({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-end gap-x-6 gap-y-3">{children}</div>;
}

/** A page or grid loading: skeleton rows in one status region (ui.md §5; backlog T2). */
export function Loading({ rows = 6 }: { rows?: number }) {
  const t = useT();
  return (
    <div
      aria-busy="true"
      aria-label={t("ops.state.loading")}
      className="space-y-3 py-6"
      role="status"
    >
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-9 w-full rounded-control" />
      ))}
    </div>
  );
}

/**
 * A read that failed, with a retry: HeroUI Pro EmptyState (ui.md §3 empty / error). `size="sm"`
 * for a block inside a page (the dashboard), the default for a whole page or panel.
 */
export function LoadError({ onRetry, size = "lg" }: { onRetry: () => void; size?: "sm" | "lg" }) {
  const t = useT();
  return (
    <EmptyState role="alert" size={size}>
      <EmptyState.Header>
        <EmptyState.Media>
          <CircleExclamation
            aria-hidden
            className={`${size === "sm" ? "size-5" : "size-6"} text-danger`}
          />
        </EmptyState.Media>
        <EmptyState.Description className="text-foreground">
          {t("ops.state.error")}
        </EmptyState.Description>
      </EmptyState.Header>
      <EmptyState.Content>
        <Button size="sm" variant="secondary" onPress={onRetry}>
          {t("ops.state.retry")}
        </Button>
      </EmptyState.Content>
    </EmptyState>
  );
}

/**
 * Nothing to show: HeroUI Pro EmptyState with the reason as its line. `icon` is the search glass
 * (a list or filter came back empty), a success tick (nothing needs attention) or none.
 * `announce={false}` drops the status role for a block that should not be read out on load.
 */
export function Empty({
  children,
  icon = "search",
  art,
  size = "lg",
  announce = true,
}: {
  children: ReactNode;
  icon?: "search" | "ok" | "none";
  /** A brand illustration in place of the icon (the Website boards' states). */
  art?: BrandIllustrationName;
  size?: "sm" | "lg";
  announce?: boolean;
}) {
  const iconSize = size === "sm" ? "size-5" : "size-6";
  return (
    <EmptyState role={announce ? "status" : undefined} size={size}>
      <EmptyState.Header>
        {art ? (
          <EmptyState.Media>
            <Spot name={art} />
          </EmptyState.Media>
        ) : icon === "none" ? null : (
          <EmptyState.Media>
            {icon === "ok" ? (
              <CircleCheck aria-hidden className={`${iconSize} text-success`} />
            ) : (
              <Magnifier aria-hidden className={`${iconSize} text-muted`} />
            )}
          </EmptyState.Media>
        )}
        <EmptyState.Description>{children}</EmptyState.Description>
      </EmptyState.Header>
    </EmptyState>
  );
}

/**
 * A short notice in the page (a result just recorded, why a page is closed to this operator):
 * HeroUI Alert in a status region. `icon` replaces the status's default indicator.
 */
export function StatusNote({
  title,
  body,
  status = "default",
  icon,
  className,
}: {
  title: ReactNode;
  body?: ReactNode;
  status?: "default" | "accent" | "success" | "warning" | "danger";
  icon?: ReactNode;
  className?: string;
}) {
  return (
    <Alert className={className} role="status" status={status}>
      <Alert.Indicator>{icon}</Alert.Indicator>
      <Alert.Content>
        <Alert.Title>{title}</Alert.Title>
        {body ? <Alert.Description>{body}</Alert.Description> : null}
      </Alert.Content>
    </Alert>
  );
}

/** A marker tone on a `Trail` entry; the entry's words still say what happened. */
export type TrailTone = "default" | "success" | "warning" | "danger";

/**
 * A trail of events, newest or oldest first as given: HeroUI Pro Timeline (a marker and a rail
 * per entry). `render` returns one element per entry, the same content the list showed before.
 */
export function Trail<T>({
  label,
  items,
  getKey,
  tone,
  render,
}: {
  label?: string;
  items: readonly T[];
  getKey: (item: T, index: number) => string;
  tone?: (item: T) => TrailTone;
  render: (item: T) => ReactNode;
}) {
  return (
    <Timeline aria-label={label} className="text-sm" density="compact" size="sm">
      {items.map((item, i) => (
        <Timeline.Item key={getKey(item, i)} status={tone?.(item) ?? "default"}>
          <Timeline.Content className="justify-center gap-0.5">{render(item)}</Timeline.Content>
        </Timeline.Item>
      ))}
    </Timeline>
  );
}

/** A rule with a word in the middle ("or" between two ways in): HeroUI Separator either side. */
export function TextDivider({ children }: { children: ReactNode }) {
  return (
    // The row is the one separator; the two rules inside are presentational (separator children are).
    <div className="flex items-center gap-3 text-xs text-muted" role="separator">
      <Separator className="flex-1" />
      {children}
      <Separator className="flex-1" />
    </div>
  );
}

/** A titled block on a detail page. */
export function Section({
  title,
  actions,
  children,
}: {
  title: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={title}
      className="space-y-3 rounded-surface border border-separator bg-surface p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-heading text-lg font-bold uppercase">{title}</h2>
        {actions}
      </div>
      {children}
    </section>
  );
}

/** One column of a `SummaryTable`. */
export interface SummaryColumn<T> {
  id: string;
  header: ReactNode;
  /** Numbers and money: end-aligned, tabular figures. */
  align?: "start" | "end";
  cell: (row: T) => ReactNode;
}

/**
 * A small read-only table of fixed shape (a price book, the plan catalogue): HeroUI Table, no
 * search, selection or paging. The first column is the row header. A list of records an operator
 * works through is a `DataGrid`, never this (ui.md §3).
 */
export function SummaryTable<T>({
  caption,
  columns,
  rows,
  getRowId,
  minWidth = 560,
}: {
  /** The table's accessible name. */
  caption: string;
  columns: readonly SummaryColumn<T>[];
  rows: readonly T[];
  getRowId: (row: T) => string;
  /** Below this width the table scrolls sideways instead of squeezing (px). */
  minWidth?: number;
}) {
  return (
    <Table variant="secondary">
      <Table.ScrollContainer>
        <Table.Content aria-label={caption} className="text-sm" style={{ minWidth }}>
          <Table.Header>
            {columns.map((c, i) => (
              <Table.Column
                key={c.id}
                className={c.align === "end" ? "text-end" : "text-start"}
                id={c.id}
                isRowHeader={i === 0}
              >
                {c.header}
              </Table.Column>
            ))}
          </Table.Header>
          <Table.Body>
            {rows.map((r) => (
              <Table.Row key={getRowId(r)} id={getRowId(r)}>
                {columns.map((c, i) => (
                  <Table.Cell
                    key={c.id}
                    className={
                      c.align === "end"
                        ? "text-end whitespace-nowrap tabular-nums"
                        : i === 0
                          ? "font-medium"
                          : undefined
                    }
                  >
                    {c.cell(r)}
                  </Table.Cell>
                ))}
              </Table.Row>
            ))}
          </Table.Body>
        </Table.Content>
      </Table.ScrollContainer>
    </Table>
  );
}

/** Label / value pairs. */
export function Facts({
  items,
  single = false,
}: {
  items: readonly { label: string; value: ReactNode }[];
  /** One column at every width (inside a drawer). */
  single?: boolean;
}) {
  return (
    <dl className={`grid grid-cols-1 gap-x-6 gap-y-2 text-sm ${single ? "" : "sm:grid-cols-2"}`}>
      {items.map((i) => (
        <div key={i.label} className="flex justify-between gap-3 border-b border-separator py-1">
          <dt className="text-muted">{i.label}</dt>
          <dd className="text-end font-medium">{i.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** One choice out of a few: HeroUI ToggleButtonGroup (single), with a visible group label. */
export function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T | null;
  /** `mark` is a small picture before the word (a colour swatch): never the only signal, the word stays. */
  options: readonly { id: T; label: string; mark?: ReactNode }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="space-y-1">
      <p className="text-sm font-medium">{label}</p>
      <ToggleButtonGroup
        disallowEmptySelection
        aria-label={label}
        className="flex-wrap"
        selectedKeys={value === null ? [] : [value]}
        selectionMode="single"
        size="sm"
        onSelectionChange={(keys) => {
          const [next] = [...keys] as T[];
          if (next !== undefined && next !== value) onChange(next);
        }}
      >
        {options.map((o, i) => (
          <ToggleButton key={o.id} id={o.id}>
            {i > 0 ? <ToggleButtonGroup.Separator /> : null}
            {o.mark}
            {o.label}
          </ToggleButton>
        ))}
      </ToggleButtonGroup>
    </div>
  );
}

/** A failed write: the generic line plus the server's reason (operators read it as is). */
export function ActionError({ error }: { error: unknown }) {
  const t = useT();
  if (!error) return null;
  const detail = error instanceof Error ? error.message : null;
  const id = requestIdOf(error);
  return (
    <div className="space-y-1 text-sm text-danger" role="alert">
      <p>{t("ops.state.error")}</p>
      {detail ? (
        <p className="text-xs" dir="auto">
          {detail}
        </p>
      ) : null}
      {id ? <p className="text-xs">{t("ops.website.requestId", { id })}</p> : null}
    </div>
  );
}

/**
 * Several choices: HeroUI ToggleButtonGroup (multiple), with a visible group label. A value not in
 * `options` is kept as is (see `nextChoices`).
 */
export function MultiChoice<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: readonly T[];
  options: readonly { id: T; label: string }[];
  onChange: (v: T[]) => void;
}) {
  return (
    <div className="space-y-1">
      <p className="text-sm font-medium">{label}</p>
      <ToggleButtonGroup
        aria-label={label}
        className="flex-wrap"
        selectedKeys={value}
        selectionMode="multiple"
        size="sm"
        onSelectionChange={(keys) => {
          // Options' order, plus any value this build doesn't know (never dropped on save).
          onChange(nextChoices(value, options, keys));
        }}
      >
        {options.map((o, i) => (
          <ToggleButton key={o.id} id={o.id}>
            {i > 0 ? <ToggleButtonGroup.Separator /> : null}
            {o.label}
          </ToggleButton>
        ))}
      </ToggleButtonGroup>
    </div>
  );
}

/**
 * A confirm dialog for an operator write: optional fields, then the required reason (10–500
 * characters; the server checks again and records it in the operator trail).
 */
export function ReasonDialog({
  isOpen,
  title,
  body,
  confirmLabel,
  danger,
  isPending,
  error,
  canConfirm = true,
  onClose,
  onConfirm,
  children,
}: {
  isOpen: boolean;
  title: string;
  body?: string;
  confirmLabel: string;
  danger?: boolean;
  isPending: boolean;
  error: unknown;
  canConfirm?: boolean;
  onClose: () => void;
  onConfirm: (reason: string) => void;
  children?: ReactNode;
}) {
  const t = useT();
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const reasonOk = reason.trim().length >= 10;
  const close = () => {
    setReason("");
    setTried(false);
    onClose();
  };
  return (
    <AlertDialog.Backdrop isOpen={isOpen} onOpenChange={(o) => (o ? null : close())}>
      <AlertDialog.Container>
        <AlertDialog.Dialog className="sm:max-w-[520px]">
          <AlertDialog.Header>
            <AlertDialog.Icon status={danger ? "danger" : "accent"} />
            <AlertDialog.Heading>{title}</AlertDialog.Heading>
          </AlertDialog.Header>
          <AlertDialog.Body className="space-y-3">
            {body ? <p className="text-sm text-muted">{body}</p> : null}
            {children}
            <TextField
              isInvalid={tried && !reasonOk}
              isRequired
              name="reason"
              value={reason}
              onChange={setReason}
            >
              <Label>{t("ops.tenants.reason")}</Label>
              <TextArea maxLength={500} rows={3} />
              <Description>{t("ops.tenants.reasonHint")}</Description>
              <FieldError>{t("ops.detail.reasonShort")}</FieldError>
            </TextField>
            <ActionError error={error} />
          </AlertDialog.Body>
          <AlertDialog.Footer>
            <Button slot="close" variant="tertiary">
              {t("ops.tenants.cancel")}
            </Button>
            <Button
              isDisabled={!canConfirm}
              isPending={isPending}
              variant={danger ? "danger" : "primary"}
              onPress={() => {
                setTried(true);
                if (reasonOk) onConfirm(reason.trim());
              }}
            >
              {confirmLabel}
            </Button>
          </AlertDialog.Footer>
        </AlertDialog.Dialog>
      </AlertDialog.Container>
    </AlertDialog.Backdrop>
  );
}
