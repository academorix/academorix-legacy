import { isApiError, type WebsiteLocale } from "@academorix/api";
import { needsReload, writeFailureOf } from "@academorix/logic";
import {
  ArrowRotateRight,
  ChevronRight,
  CircleExclamation,
  Lock,
  ShieldKeyhole,
  TriangleExclamation,
} from "@gravity-ui/icons";
import { EmptyState } from "@heroui-pro/react/empty-state";
import {
  AlertDialog,
  Button,
  Description,
  FieldError,
  Label,
  Tabs,
  TextArea,
  TextField,
  toast,
} from "@heroui/react";
import type { UseQueryResult } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router";

import { useReasonRule } from "@/components/reason-rule";
import { ToneChip } from "@/components/tone-chip";
import {
  isRtlLocale,
  LANGUAGE_STATE,
  LOCALE_NATIVE_NAME,
  PROMOTION_STATE,
  PROVIDER_STATUS,
  reasonOk,
  SITE_STATUS,
  VERSION_STATE,
  WORDING_LOCALES,
  type ChipLook,
  type LanguageState,
} from "@/lib/website/format";
import { commonStrings, useWebsiteT } from "@/lib/website/i18n";
import { Loading, PageHeader, StatusNote, SummaryTable, type SummaryColumn } from "@/ui";

/*
 * Ops > Website: the pieces every Website screen shares, drawn from the boards (OpsApprovals,
 * OpsPromotions, OpsPromotionEditor, OpsStatusChips ...). Built on the Ops `ui.tsx` and HeroUI /
 * HeroUI Pro; colour is never the only signal (every chip has an icon and a word, a diff line
 * has a sign and a spoken word). Words come from `commonStrings` (`lib/website/i18n.ts`); a
 * screen passes its own words in as props.
 *
 *   State chips        StateChip, PromotionStateChip, VersionStateChip, SiteStatusChip,
 *                      ProviderStatusChip, LanguageChip
 *   Languages          LocaleTabs (English / العربية / Русский; Arabic is edited right to left)
 *   Changes            DiffTable (what / live now / if you approve), ReasonField
 *   Writes             ActionDialog (a reason, an optional step-up note, pending and error),
 *                      ApprovalDialog (approve / reject preset), WriteError
 *   Frames             FrameEmpty, FrameError, FrameNoPermission, ReadOnlyNote, and QueryGate,
 *                      which picks the right frame for a react-query result (loading is the
 *                      shared `Loading` of `@/ui`)
 *   Placeholder        ScreenPlaceholder (the stub every screen starts as)
 *
 * Step-up ("Confirm it's you", a passkey or app code) is NOT built here: the HTTP client asks
 * the global dialog (`components/step-up-dialog.tsx`) when the server demands it, then repeats
 * the same request. A dialog here only says it will happen (`stepUp`) and stays pending.
 */

/* ------------------------------------------------------------------------------------------ */
/* State chips                                                                                */
/* ------------------------------------------------------------------------------------------ */

/** Any chip look from `lib/website/format.ts`, with its word translated. */
export function StateChip({ look, size }: { look: ChipLook; size?: "sm" | "md" }) {
  const c = useWebsiteT(commonStrings);
  return (
    <ToneChip
      className="whitespace-nowrap"
      icon={look.icon}
      label={c(look.label)}
      size={size}
      tone={look.tone}
    />
  );
}

export function PromotionStateChip({
  state,
  size,
}: {
  state: keyof typeof PROMOTION_STATE;
  size?: "sm" | "md";
}) {
  return <StateChip look={PROMOTION_STATE[state]} size={size} />;
}

export function VersionStateChip({
  state,
  size,
}: {
  state: keyof typeof VERSION_STATE;
  size?: "sm" | "md";
}) {
  return <StateChip look={VERSION_STATE[state]} size={size} />;
}

export function SiteStatusChip({
  status,
  size,
}: {
  status: keyof typeof SITE_STATUS;
  size?: "sm" | "md";
}) {
  return <StateChip look={SITE_STATUS[status]} size={size} />;
}

export function ProviderStatusChip({
  status,
  size,
}: {
  status: keyof typeof PROVIDER_STATUS;
  size?: "sm" | "md";
}) {
  return <StateChip look={PROVIDER_STATUS[status]} size={size} />;
}

/** A page's language: "العربية · Missing" style (the language in its own script, then its state). */
export function LanguageChip({
  state,
  locale,
  size,
}: {
  state: LanguageState;
  locale?: WebsiteLocale;
  size?: "sm" | "md";
}) {
  const c = useWebsiteT(commonStrings);
  const look = LANGUAGE_STATE[state];
  const word = c(look.label);
  return (
    <ToneChip
      icon={look.icon}
      label={locale ? `${LOCALE_NATIVE_NAME[locale]} · ${word}` : word}
      size={size}
      tone={look.tone}
    />
  );
}

/* ------------------------------------------------------------------------------------------ */
/* Languages                                                                                  */
/* ------------------------------------------------------------------------------------------ */

/** `dir` and `lang` for an input holding words in this language (put them on the field). */
export const localeAttrs = (locale: WebsiteLocale): { dir: "ltr" | "rtl"; lang: string } => ({
  dir: isRtlLocale(locale) ? "rtl" : "ltr",
  lang: locale,
});

/**
 * One panel per site language (English, Arabic, Russian) for words an operator writes. The
 * panel sets `dir` and `lang`, so every field inside is edited right to left in Arabic and a
 * screen reader switches voice. `missing` marks the tabs whose words are not there yet (an
 * icon and a spoken "Missing", not only a colour). `children` draws the fields of one language.
 */
export function LocaleTabs({
  value,
  onChange,
  children,
  locales = WORDING_LOCALES,
  missing = [],
  label,
}: {
  value: WebsiteLocale;
  onChange: (locale: WebsiteLocale) => void;
  children: (locale: WebsiteLocale) => ReactNode;
  locales?: readonly WebsiteLocale[];
  missing?: readonly WebsiteLocale[];
  /** The tab list's accessible name (default: "Language"). */
  label?: string;
}) {
  const c = useWebsiteT(commonStrings);
  return (
    <Tabs
      selectedKey={value}
      onSelectionChange={(k) => {
        const next = String(k) as WebsiteLocale;
        if (locales.includes(next)) onChange(next);
      }}
    >
      <Tabs.ListContainer>
        <Tabs.List aria-label={label ?? c("localeTabs")}>
          {locales.map((l) => (
            <Tabs.Tab key={l} id={l}>
              <span {...localeAttrs(l)}>{LOCALE_NATIVE_NAME[l]}</span>
              {missing.includes(l) ? (
                <>
                  <TriangleExclamation aria-hidden className="size-3.5 text-warning-text" />
                  <span className="sr-only">{c("langMissing")}</span>
                </>
              ) : null}
              <Tabs.Indicator />
            </Tabs.Tab>
          ))}
        </Tabs.List>
      </Tabs.ListContainer>
      {locales.map((l) => (
        <Tabs.Panel key={l} className="space-y-3 pt-3" id={l}>
          {isRtlLocale(l) ? <p className="text-xs text-muted">{c("rightToLeft")}</p> : null}
          <div className="space-y-3" {...localeAttrs(l)}>
            {children(l)}
          </div>
        </Tabs.Panel>
      ))}
    </Tabs>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* Changes                                                                                    */
/* ------------------------------------------------------------------------------------------ */

export interface DiffRow {
  id: string;
  /** The thing that changes ("English", "Ends", "Own domain, a month"). */
  label: ReactNode;
  /** The live value; null = nothing before (a new thing). */
  before: ReactNode | null;
  /** The new value; null = removed. */
  after: ReactNode | null;
  /** The words are in this site language: shown with its direction. */
  locale?: WebsiteLocale;
}

function DiffCell({
  sign,
  children,
  locale,
}: {
  sign: "removed" | "added";
  children: ReactNode;
  locale?: WebsiteLocale;
}) {
  const c = useWebsiteT(commonStrings);
  if (children === null || children === undefined) return <span className="text-muted">{"—"}</span>;
  const removed = sign === "removed";
  return (
    <div
      className={`flex items-start gap-2 rounded-control px-2 py-1 ${
        removed
          ? "bg-danger-soft text-danger-soft-foreground"
          : "bg-success-soft text-success-soft-foreground"
      }`}
      {...(locale ? localeAttrs(locale) : { dir: "auto" as const })}
    >
      <span aria-hidden className="shrink-0 font-semibold">
        {removed ? "−" : "+"}
      </span>
      <span className="sr-only">{removed ? c("diffRemoved") : c("diffAdded")}</span>
      <span className="min-w-0 [overflow-wrap:anywhere]">{children}</span>
    </div>
  );
}

/**
 * Before and after, only what changes (board OpsApprovals): What · Live now · If you approve. A
 * removed value carries a minus and a green one a plus, both spoken, so colour is never the
 * only signal. `unchanged` is one line naming what stays the same.
 */
export function DiffTable({
  caption,
  rows,
  unchanged,
  beforeLabel,
  afterLabel,
}: {
  caption: string;
  rows: readonly DiffRow[];
  unchanged?: ReactNode;
  beforeLabel?: ReactNode;
  afterLabel?: ReactNode;
}) {
  const c = useWebsiteT(commonStrings);
  if (rows.length === 0 && !unchanged) return <p className="text-sm text-muted">{c("diffNone")}</p>;
  const columns: SummaryColumn<DiffRow>[] = [
    { id: "what", header: c("diffWhat"), cell: (r) => r.label },
    {
      id: "before",
      header: beforeLabel ?? c("diffBefore"),
      cell: (r) => (
        <DiffCell locale={r.locale} sign="removed">
          {r.before}
        </DiffCell>
      ),
    },
    {
      id: "after",
      header: afterLabel ?? c("diffAfter"),
      cell: (r) => (
        <DiffCell locale={r.locale} sign="added">
          {r.after}
        </DiffCell>
      ),
    },
  ];
  return (
    <div className="space-y-2">
      <SummaryTable
        caption={caption}
        columns={columns}
        getRowId={(r) => r.id}
        minWidth={360}
        rows={rows}
      />
      {unchanged ? (
        <p className="text-xs text-muted">
          <span className="font-medium">{c("diffUnchanged")}</span> {"·"} {unchanged}
        </p>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* Reasons                                                                                    */
/* ------------------------------------------------------------------------------------------ */

/**
 * The reason (or note) field: 10 to 500 characters, with the count. `required` (default) marks
 * it so and shows the error once `showError` is set (after the first try to confirm).
 */
export function ReasonField({
  value,
  onChange,
  required = true,
  showError = false,
  label,
  name = "reason",
  rows = 3,
  isDisabled,
}: {
  value: string;
  onChange: (v: string) => void;
  required?: boolean;
  showError?: boolean;
  /** Default: "Reason". */
  label?: string;
  name?: string;
  rows?: number;
  isDisabled?: boolean;
}) {
  const c = useWebsiteT(commonStrings);
  const rule = useReasonRule();
  const invalid = showError && (required ? !reasonOk(value, rule) : value.trim().length > rule.max);
  return (
    <TextField
      isDisabled={isDisabled}
      isInvalid={invalid}
      isRequired={required}
      name={name}
      value={value}
      onChange={onChange}
    >
      <Label>
        {label ?? c("reasonLabel")}
        <span className="font-normal text-muted">
          {" · "}
          {required ? c("reasonRequired") : c("reasonOptional")}
        </span>
      </Label>
      <TextArea dir="auto" maxLength={rule.max} rows={rows} />
      <Description>
        {c("reasonHint", { min: rule.min, max: rule.max })} {"·"}{" "}
        {c("reasonCount", { count: value.trim().length, max: rule.max })}
      </Description>
      <FieldError>{c("reasonShort", { min: rule.min, max: rule.max })}</FieldError>
    </TextField>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* Writes                                                                                     */
/* ------------------------------------------------------------------------------------------ */

/** The words for a failed write: the server's own reason, or a line for the known cases. */
export function useWriteErrorText(): (error: unknown) => string | null {
  const c = useWebsiteT(commonStrings);
  return (error) => {
    if (!error) return null;
    // One reading of a refused write (@academorix/logic): a cancelled call says nothing.
    const failure = writeFailureOf(error);
    if (failure === null) return null;
    if (failure.kind === "step_up_declined") return c("stepUpDeclined");
    // A change made by someone else at the same moment: the screen should reload.
    if (needsReload(failure)) return c("errorAborted");
    if (isApiError(error)) return error.message || c("errorGeneric");
    return error instanceof Error && error.message ? error.message : c("errorGeneric");
  };
}

/** A write went through (AGENTS.md rule 4): the toast says it; the screen's own notice keeps it. */
export function toastDone(text: string): void {
  toast.success(text);
}

/** A failed write as a toast (AGENTS.md rule 4): the server's own reason, once per failure. */
export function toastFailed(text: string | null): void {
  if (text) toast.danger(text);
}

/**
 * A failed write, in place (a dialog body, under a form): an alert with the reason. It also raises
 * the danger toast once per failure, as the other Ops screens do (`components/module-flags.tsx`),
 * so a failure under a long form is not missed; `aborted` reads "reload".
 */
export function WriteError({ error }: { error: unknown }) {
  const text = useWriteErrorText()(error);
  useEffect(() => {
    if (error) toastFailed(text);
    // Once per failure (a new error object), not on every render or language change.
    // oxlint-disable-next-line react/exhaustive-deps
  }, [error]);
  if (!text) return null;
  return (
    <p className="flex items-start gap-2 text-sm text-danger" dir="auto" role="alert">
      <CircleExclamation aria-hidden className="mt-0.5 size-4 shrink-0" />
      <span>{text}</span>
    </p>
  );
}

/**
 * A confirm dialog for a Website write. Kept beside the shared `ReasonDialog` (`@/ui`) for real
 * differences: the reason may be required, optional or absent, a "you will be asked to confirm
 * it's you" note (`stepUp`), a subject line, a wide size, the ApiError-aware `WriteError` (aborted,
 * step-up declined) and the Website bundle's words. Same behaviour otherwise: an optional body (a
 * diff, the words), the reason (`required` 10 to 500, `optional`, or `none`), and the confirm
 * button; it stays open and pending while the request runs (a step-up dialog may open over it) and
 * the caller closes it from the mutation's `onSuccess`.
 */
export function ActionDialog({
  isOpen,
  onClose,
  title,
  subject,
  body,
  confirmLabel,
  tone = "primary",
  reason = "required",
  reasonLabel,
  stepUp = false,
  isPending,
  error,
  canConfirm = true,
  size = "md",
  onConfirm,
  children,
}: {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  /** What the change is about ("Open week for swim schools"): a line under the title. */
  subject?: string;
  body?: ReactNode;
  confirmLabel: string;
  tone?: "primary" | "danger";
  reason?: "required" | "optional" | "none";
  reasonLabel?: string;
  /** The server will ask for a fresh second factor: say so. */
  stepUp?: boolean;
  isPending: boolean;
  error: unknown;
  canConfirm?: boolean;
  size?: "md" | "lg";
  onConfirm: (reason: string) => void;
  children?: ReactNode;
}) {
  const c = useWebsiteT(commonStrings);
  const rule = useReasonRule();
  const [text, setText] = useState("");
  const [tried, setTried] = useState(false);
  const valid =
    reason === "required"
      ? reasonOk(text, rule)
      : reason === "optional"
        ? text.trim().length <= rule.max
        : true;
  const close = () => {
    setText("");
    setTried(false);
    onClose();
  };
  return (
    // HeroUI's AlertDialog turns Escape off by default (`isKeyboardDismissDisabled`): a Website
    // dialog is a reason form, so Escape cancels it, except while the request is running.
    <AlertDialog.Backdrop
      isKeyboardDismissDisabled={isPending}
      isOpen={isOpen}
      onOpenChange={(o) => (o ? null : close())}
    >
      <AlertDialog.Container>
        <AlertDialog.Dialog className={size === "lg" ? "sm:max-w-[720px]" : "sm:max-w-[520px]"}>
          <AlertDialog.Header>
            <AlertDialog.Icon status={tone === "danger" ? "danger" : "accent"} />
            <AlertDialog.Heading>{title}</AlertDialog.Heading>
          </AlertDialog.Header>
          <AlertDialog.Body className="space-y-3">
            {subject ? (
              <p className="text-sm font-medium" dir="auto">
                {subject}
              </p>
            ) : null}
            {body ? <div className="text-sm text-muted">{body}</div> : null}
            {children}
            {reason === "none" ? null : (
              <ReasonField
                required={reason === "required"}
                label={reasonLabel}
                showError={tried}
                value={text}
                onChange={setText}
              />
            )}
            {stepUp ? (
              <p className="flex items-start gap-2 text-xs text-muted">
                <ShieldKeyhole aria-hidden className="mt-0.5 size-4 shrink-0" />
                <span>{c("stepUpHint")}</span>
              </p>
            ) : null}
            <WriteError error={error} />
          </AlertDialog.Body>
          <AlertDialog.Footer>
            <Button slot="close" variant="tertiary">
              {c("cancel")}
            </Button>
            <Button
              isDisabled={!canConfirm}
              isPending={isPending}
              variant={tone === "danger" ? "danger" : "primary"}
              onPress={() => {
                setTried(true);
                if (valid) onConfirm(text.trim());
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

/**
 * Approve or reject a change (promotions and price versions): the preset of `ActionDialog` the
 * Approvals, Promotions and Prices screens share. Approving needs a fresh second factor and a
 * reason (the server asks; `stepUp` says so first); rejecting needs the reason the asker will
 * read, and no second factor. Pass the diff as `children`.
 */
export function ApprovalDialog({
  mode,
  subject,
  title,
  body,
  confirmLabel,
  ...rest
}: {
  mode: "approve" | "reject";
  isOpen: boolean;
  onClose: () => void;
  /** The change: "Catalogue version 2", "Open week for swim schools". */
  subject: string;
  title?: string;
  body?: ReactNode;
  confirmLabel?: string;
  isPending: boolean;
  error: unknown;
  canConfirm?: boolean;
  size?: "md" | "lg";
  onConfirm: (reason: string) => void;
  children?: ReactNode;
}) {
  const c = useWebsiteT(commonStrings);
  const approve = mode === "approve";
  return (
    <ActionDialog
      {...rest}
      body={body ?? (approve ? c("approveBody") : c("rejectBody"))}
      confirmLabel={confirmLabel ?? (approve ? c("approve") : c("reject"))}
      reason="required"
      stepUp={approve}
      subject={subject}
      title={title ?? (approve ? c("approveTitle") : c("rejectTitle"))}
      tone={approve ? "primary" : "danger"}
    />
  );
}

/* ------------------------------------------------------------------------------------------ */
/* Frames: loading, empty, error, no permission                                               */
/* ------------------------------------------------------------------------------------------ */

/**
 * Nothing here yet: a title, the sentence that says what it is for, and the first action. Kept
 * beside the shared `Empty` (`@/ui`) because that one is a single line with a fixed icon; the
 * boards give every Website list a title, a sentence and a first action (or an illustration).
 */
export function FrameEmpty({
  title,
  body,
  action,
  icon,
}: {
  title: string;
  body?: string;
  action?: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <EmptyState role="status">
      <EmptyState.Header>
        {icon ? <EmptyState.Media>{icon}</EmptyState.Media> : null}
        <EmptyState.Title>{title}</EmptyState.Title>
        {body ? <EmptyState.Description>{body}</EmptyState.Description> : null}
      </EmptyState.Header>
      {action ? <EmptyState.Content>{action}</EmptyState.Content> : null}
    </EmptyState>
  );
}

/**
 * A read that failed (board "did not load"): says what, that nothing was changed, the server's
 * own line when it gave one, Try again and a way to Health. Kept beside the shared `LoadError`
 * (`@/ui`), which is one generic line in the `ops.*` catalogue and has no `what`, no server line
 * and no Health link; this one speaks the Website bundle's words (en / ar) like its siblings here.
 */
export function FrameError({
  what,
  error,
  onRetry,
}: {
  /** What did not load, as the start of the sentence: "The queue", "Promotions". */
  what: string;
  error?: unknown;
  onRetry: () => void;
}) {
  const c = useWebsiteT(commonStrings);
  const detail = isApiError(error) && error.message ? error.message : null;
  return (
    <EmptyState role="alert">
      <EmptyState.Header>
        <EmptyState.Media>
          <CircleExclamation aria-hidden className="size-6 text-danger" />
        </EmptyState.Media>
        <EmptyState.Title>{c("loadErrorTitle", { what })}</EmptyState.Title>
        <EmptyState.Description>{c("loadErrorBody")}</EmptyState.Description>
        {detail ? (
          <EmptyState.Description className="text-xs" dir="auto">
            {detail}
          </EmptyState.Description>
        ) : null}
      </EmptyState.Header>
      <EmptyState.Content>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <Button size="sm" variant="secondary" onPress={onRetry}>
            <ArrowRotateRight aria-hidden className="size-4 rtl:-scale-x-100" />
            {c("retry")}
          </Button>
          <Link
            className="inline-flex items-center gap-1 text-sm font-medium text-link"
            to="/health"
          >
            {c("openHealth")}
            <ChevronRight aria-hidden className="size-3.5 rtl:-scale-x-100" />
          </Link>
        </div>
      </EmptyState.Content>
    </EmptyState>
  );
}

/**
 * The spoken half of the new-tab mark (ui.md 5e): put it last inside a link that opens a new tab
 * (the arrow icon is the seen half). `label` is for an icon-only link: the accessible name.
 */
export function NewTabNote() {
  const c = useWebsiteT(commonStrings);
  return <span className="sr-only">({c("newTab")})</span>;
}

/** An icon-only link's accessible name with the new-tab words. */
export function useNewTabLabel(): (name: string) => string {
  const c = useWebsiteT(commonStrings);
  return (name) => `${name} (${c("newTab")})`;
}

/** The operator lacks the `website` capability (the server answered `not_found` to a write). */
export function FrameNoPermission({ onAskOwner }: { onAskOwner?: () => void }) {
  const c = useWebsiteT(commonStrings);
  return (
    <EmptyState role="status">
      <EmptyState.Header>
        <EmptyState.Media>
          <Lock aria-hidden className="size-6 text-muted" />
        </EmptyState.Media>
        <EmptyState.Title>{c("noPermissionTitle")}</EmptyState.Title>
        <EmptyState.Description>{c("noPermissionBody")}</EmptyState.Description>
      </EmptyState.Header>
      {onAskOwner ? (
        <EmptyState.Content>
          <Button size="sm" variant="secondary" onPress={onAskOwner}>
            {c("askOwner")}
          </Button>
        </EmptyState.Content>
      ) : null}
    </EmptyState>
  );
}

/** A line above a readable page for an operator who cannot change it (board "read only"). */
export function ReadOnlyNote({ className }: { className?: string }) {
  const c = useWebsiteT(commonStrings);
  return (
    <StatusNote
      body={c("readOnlyBody")}
      className={className}
      icon={<Lock aria-hidden className="size-4" />}
      title={c("readOnlyTitle")}
    />
  );
}

/** The server answered "you may not" (a missing capability answers `not_found`; no existence leak). */
export const isNoPermission = (error: unknown): boolean =>
  isApiError(error, "not_found") || isApiError(error, "permission_denied");

/**
 * The right frame for a react-query read: loading while it loads, no-permission or error (with
 * Try again) when it fails, `empty` when `isEmpty(data)` says so, else `children(data)`.
 * `what` starts the error sentence ("The queue", "Promotions").
 */
export function QueryGate<T>({
  query,
  what,
  isEmpty,
  empty,
  rows,
  onAskOwner,
  children,
}: {
  query: UseQueryResult<T, unknown>;
  what: string;
  isEmpty?: (data: T) => boolean;
  empty?: ReactNode;
  rows?: number;
  onAskOwner?: () => void;
  children: (data: T) => ReactNode;
}) {
  if (query.isPending) return <Loading rows={rows} />;
  if (query.isError)
    return isNoPermission(query.error) ? (
      <FrameNoPermission onAskOwner={onAskOwner} />
    ) : (
      <FrameError error={query.error} what={what} onRetry={() => void query.refetch()} />
    );
  if (isEmpty?.(query.data) && empty) return empty;
  return <>{children(query.data)}</>;
}

/* ------------------------------------------------------------------------------------------ */
/* The stub every screen starts as                                                            */
/* ------------------------------------------------------------------------------------------ */

/** A screen that is not built yet: its title (a shared nav label) and one line. Replace it. */
export function ScreenPlaceholder({ title, description }: { title: string; description?: string }) {
  const c = useWebsiteT(commonStrings);
  return (
    <div className="space-y-6">
      <PageHeader description={description ?? c("placeholder")} title={title} />
    </div>
  );
}
