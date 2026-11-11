import { CircleExclamation } from "@gravity-ui/icons";
import {
  AlertDialog,
  Button,
  Description,
  FieldError,
  Label,
  Spinner,
  TextArea,
  TextField,
} from "@heroui/react";
import { useState, type ReactNode } from "react";

import { useT } from "./lib/i18n";

/* Page header + the three states every screen has (docs/standards/ui.md §5). */

export function PageHeader({
  title,
  badge,
  children,
}: {
  title: string;
  /** Shown next to the title, e.g. an academy's lifecycle. */
  badge?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="font-heading text-3xl font-extrabold uppercase">{title}</h1>
        {badge}
      </div>
      {children}
    </header>
  );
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
  return <p className="py-16 text-center text-sm text-muted">{children}</p>;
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
export function Facts({ items }: { items: readonly { label: string; value: ReactNode }[] }) {
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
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
