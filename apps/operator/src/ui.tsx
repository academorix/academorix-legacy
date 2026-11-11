import { ArrowRotateRight, CircleExclamation, Magnifier } from "@gravity-ui/icons";
import {
  AlertDialog,
  Button,
  Description,
  FieldError,
  Label,
  SearchField,
  Skeleton,
  Table,
  TextArea,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
} from "@heroui/react";
import { useState, type ReactNode } from "react";

import { PageActions } from "./components/page-actions";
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
  description,
  actions,
  children,
}: {
  title: string;
  /** Shown next to the title, e.g. an academy's lifecycle. */
  badge?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-heading text-3xl font-extrabold uppercase">{title}</h1>
          {badge}
        </div>
        {description ? <p className="max-w-3xl text-sm text-muted">{description}</p> : null}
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
        <Skeleton key={i} className="h-9 w-full rounded-md" />
      ))}
    </div>
  );
}

export function LoadError({ onRetry }: { onRetry: () => void }) {
  const t = useT();
  return (
    <div className="flex flex-col items-center gap-3 py-16 text-center" role="alert">
      <CircleExclamation aria-hidden className="size-6 text-danger" />
      <p className="text-sm">{t("ops.state.error")}</p>
      <Button size="sm" variant="secondary" onPress={onRetry}>
        {t("ops.state.retry")}
      </Button>
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 py-16 text-center" role="status">
      <Magnifier aria-hidden className="size-6 text-muted" />
      <p className="text-sm text-muted">{children}</p>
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
      className="space-y-3 rounded-lg border border-separator bg-surface p-4"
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
  options: readonly { id: T; label: string }[];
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
  return (
    <div className="space-y-1 text-sm text-danger" role="alert">
      <p>{t("ops.state.error")}</p>
      {detail ? (
        <p className="text-xs" dir="auto">
          {detail}
        </p>
      ) : null}
    </div>
  );
}

/** Several choices: HeroUI ToggleButtonGroup (multiple), with a visible group label. */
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
          // Keep the options' order, so the saved list does not depend on press order.
          const on = new Set(keys);
          onChange(options.filter((o) => on.has(o.id)).map((o) => o.id));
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
