import { ArrowRotateRight, CircleExclamation, Magnifier } from "@gravity-ui/icons";
import {
  AlertDialog,
  Button,
  Description,
  FieldError,
  Label,
  SearchField,
  Spinner,
  TextArea,
  TextField,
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

export function Loading() {
  const t = useT();
  return (
    <div className="flex justify-center py-16">
      <Spinner aria-label={t("ops.state.loading")} />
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

/** One choice out of a few, as pressed buttons (accessible: `aria-pressed`, a group label). */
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
      <div aria-label={label} className="flex flex-wrap gap-1" role="group">
        {options.map((o) => (
          <Button
            key={o.id}
            aria-pressed={value === o.id}
            size="sm"
            variant={value === o.id ? "primary" : "secondary"}
            onPress={() => onChange(o.id)}
          >
            {o.label}
          </Button>
        ))}
      </div>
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

/** Several choices, as toggle buttons (`aria-pressed`, a group label). */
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
      <div aria-label={label} className="flex flex-wrap gap-1" role="group">
        {options.map((o) => {
          const on = value.includes(o.id);
          return (
            <Button
              key={o.id}
              aria-pressed={on}
              size="sm"
              variant={on ? "primary" : "secondary"}
              onPress={() => onChange(on ? value.filter((v) => v !== o.id) : [...value, o.id])}
            >
              {o.label}
            </Button>
          );
        })}
      </div>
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
