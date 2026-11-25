import { ChevronRight, CircleInfo } from "@gravity-ui/icons";
import { Button, Card } from "@heroui/react";
import { useOne, useUpdate, type HttpError } from "@refinedev/core";
import { clsx } from "clsx";
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { Link, useBlocker } from "react-router";

import type { SettingsValues } from "@academorix/api";

import { ConfirmPressButton } from "@/components/platform/confirm-press-button";
import { classifyError } from "@/components/platform/errors";
import { useFieldErrors } from "@/components/platform/use-field-errors";
import { ErrorNote } from "../ui";
import { ConfirmDialog } from "../crud/confirm-dialog";
import { Field } from "../crud/resource-form";
import type { FieldValue, FormField, FormValues } from "../crud/types";
import { useDiscardSpec } from "../drawer";
import { useT } from "@/lib/i18n";

import { SettingsPageHeader } from "./settings-page-header";
import { Notice } from "@/components/platform";

/*
 * Settings page kit (Shopify-admin style): a centred narrow column, card sections with a
 * heading and helper text, clickable rows (chevron → a route drawer), inline fields, and
 * the contextual save bar ("Unsaved changes — Discard / Save") that also guards
 * navigation away from unsaved edits.
 */

export function SettingsPage({
  title,
  description,
  actions,
  children,
  itemId,
  back,
  appliesTo,
  wide,
}: {
  title: string;
  /** A wider column for a two-pane page (the Branding editor). */
  wide?: boolean;
  description?: ReactNode;
  /** Replaces the "applies to" line; `null` hides it (a page with its own scope switcher). */
  appliesTo?: ReactNode | null;
  actions?: ReactNode;
  children: ReactNode;
  /** A registry id (default: the one the URL is on): its domain sets the header's accent. */
  itemId?: string;
  /** A back control for a sub-page of a settings section. */
  back?: { to: string; label: string };
}) {
  const t = useT();
  return (
    <div
      className={`mx-auto w-full ${wide ? "max-w-[1360px]" : "max-w-[1024px]"} space-y-5 px-4 py-6 sm:px-6`}
    >
      <title>{t("console.settings.kit.documentTitle", { title })}</title>
      <SettingsPageHeader
        actions={actions}
        appliesTo={appliesTo}
        back={back}
        description={description}
        itemId={itemId}
        title={title}
      />
      {children}
    </div>
  );
}

export function SettingsCard({
  title,
  helper,
  action,
  children,
  flush,
}: {
  title: string;
  helper?: ReactNode;
  action?: ReactNode;
  children?: ReactNode;
  /** Children run edge to edge (tables, row lists). */
  flush?: boolean;
}) {
  return (
    <Card className="gap-0 p-0">
      <div className="flex items-start justify-between gap-3 px-4 pt-4 pb-3 sm:px-5">
        <div className="min-w-0">
          <h2 className="font-semibold">{title}</h2>
          {helper ? <p className="type-small mt-0.5 text-muted">{helper}</p> : null}
        </div>
        {action}
      </div>
      {children ? (
        <div
          className={
            // Flush rows run edge to edge. The card is `overflow-visible` with a 32px radius, so a
            // hovered last row painted square corners outside it: clip to the card's own bottom
            // corners (`inherit`), leaving the top edge (under the header separator) and the
            // middle rows square.
            flush
              ? "overflow-hidden rounded-b-[inherit] border-t border-separator"
              : "px-4 pb-4 sm:px-5"
          }
        >
          {children}
        </div>
      ) : null}
    </Card>
  );
}

/** A clickable settings row: label, current value, chevron. `to` opens a route drawer. */
export function SettingsRow({
  label,
  value,
  description,
  to,
  icon,
  trailing,
}: {
  label: string;
  value?: ReactNode;
  description?: ReactNode;
  to?: string;
  icon?: ReactNode;
  trailing?: ReactNode;
}) {
  const body = (
    <>
      {icon ? <span className="shrink-0 text-muted">{icon}</span> : null}
      <span className="min-w-0 flex-1">
        <span className="block font-medium">{label}</span>
        {description ? <span className="type-small block text-muted">{description}</span> : null}
      </span>
      {value !== undefined ? (
        <span className="min-w-0 truncate text-end type-small text-muted">{value}</span>
      ) : null}
      {trailing}
      {to ? (
        <ChevronRight aria-hidden className="size-4 shrink-0 text-muted rtl:-scale-x-100" />
      ) : null}
    </>
  );
  const cls = "flex items-center gap-3 px-4 py-3 sm:px-5";
  return (
    <li className="border-t border-separator first:border-t-0">
      {to ? (
        <Link
          className={clsx(
            cls,
            "transition-colors hover:bg-surface-secondary focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus",
          )}
          to={to}
        >
          {body}
        </Link>
      ) : (
        <div className={cls}>{body}</div>
      )}
    </li>
  );
}

export function SettingsRows({ children }: { children: ReactNode }) {
  return <ul>{children}</ul>;
}

/** Inline fields in the shared Field component, two columns on wide screens. */
export function SettingsFields({
  fields,
  values,
  onChange,
  errors,
  disabled,
}: {
  fields: readonly FormField<FormValues>[];
  values: SettingsValues;
  onChange: (name: string, value: FieldValue) => void;
  errors?: Readonly<Record<string, string>>;
  disabled?: boolean;
}) {
  return (
    <fieldset className="grid grid-cols-1 gap-4 sm:grid-cols-2" disabled={disabled}>
      {fields
        .filter((f) => !f.hidden?.(values as FormValues))
        .map((f) => (
          <div
            key={f.name}
            className={
              f.wide || f.kind === "textarea" || f.kind === "multiselect"
                ? "sm:col-span-2"
                : undefined
            }
          >
            <Field
              error={errors?.[f.name]}
              field={f}
              value={(values[f.name] ?? null) as FieldValue}
              onBlur={() => undefined}
              onChange={(v) => onChange(f.name, v)}
            />
          </div>
        ))}
    </fieldset>
  );
}

const subscribeOnline = (cb: () => void) => {
  window.addEventListener("online", cb);
  window.addEventListener("offline", cb);
  return () => {
    window.removeEventListener("online", cb);
    window.removeEventListener("offline", cb);
  };
};

/**
 * An inline load error that tells the truth (backlog E8): a request that got no answer while
 * the browser is online is a server problem, not "You're offline". Only a browser that really
 * is offline gets the offline wording; every other category reads as the platform words it.
 */
export function SettingsErrorNote({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const online = useSyncExternalStore(
    subscribeOnline,
    () => navigator.onLine,
    () => true,
  );
  const shown = useMemo(
    () =>
      classifyError(error) === "network" && online
        ? Object.assign(new Error("server unreachable"), { name: "ServerError", statusCode: 500 })
        : error,
    [error, online],
  );
  return <ErrorNote error={shown} onRetry={onRetry} />;
}

export function ReadOnlyNote({ children }: { children?: ReactNode }) {
  const t = useT();
  return <Notice kind="info">{children ?? t("console.settings.kit.readOnly")}</Notice>;
}

/**
 * Where the contextual save bar draws. Null (the default) is the top of the page; the settings window
 * (R1-06) gives it a slot inside its dialog, so the bar stays above the scrim, over the window.
 */
export const SaveBarHostContext = createContext<HTMLElement | null>(null);

/**
 * The contextual save bar: appears over the top bar while there are unsaved edits,
 * and asks before navigating away from them.
 */
export function ContextualSaveBar({
  dirty,
  saving,
  onDiscard,
  onSave,
}: {
  dirty: boolean;
  saving?: boolean;
  onDiscard: () => void;
  onSave: () => void;
}) {
  const t = useT();
  const discardSpec = useDiscardSpec();
  const host = useContext(SaveBarHostContext);
  const proceeding = useRef(false);
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      dirty && !saving && currentLocation.pathname !== nextLocation.pathname,
  );

  useEffect(() => {
    if (!dirty) return;
    const onUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", onUnload);
    return () => window.removeEventListener("beforeunload", onUnload);
  }, [dirty]);

  return (
    <>
      {dirty
        ? createPortal(
            <div
              aria-label={t("console.settings.kit.unsavedChanges")}
              className="fixed inset-x-0 top-0 z-40 flex min-h-14 items-center gap-3 border-b border-separator bg-night px-4 pt-[env(safe-area-inset-top)] text-chalk shadow-lg sm:px-6"
              role="region"
            >
              <CircleInfo aria-hidden className="size-4 shrink-0" />
              <p className="flex-1 font-medium">{t("console.settings.kit.unsavedChanges")}</p>
              {/* Retyping edits is cheap: press twice, no dialog (ui.md, "Confirming"). */}
              <ConfirmPressButton
                armedLabel={t("console.confirmPress.discard")}
                className="text-chalk"
                label={t("console.settings.kit.discard")}
                size="sm"
                variant="ghost"
                onConfirm={onDiscard}
              />
              <Button isPending={saving} size="sm" onPress={onSave}>
                {t("console.settings.kit.save")}
              </Button>
            </div>,
            host ?? document.body,
          )
        : null}
      <ConfirmDialog
        isOpen={blocker.state === "blocked"}
        spec={discardSpec}
        onConfirm={() => {
          proceeding.current = true;
          onDiscard();
          blocker.proceed?.();
        }}
        onOpenChange={(open) => {
          if (open) return;
          if (!proceeding.current) blocker.reset?.();
          proceeding.current = false;
        }}
      />
    </>
  );
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * A settings page's values: stored values over `defaults`, a local draft on top, and
 * save / discard through Refine (`scope-settings`, key `<scope|tenant>:<page>`).
 */
export function useSettingsDraft(key: string | null, defaults: SettingsValues) {
  const { query, result } = useOne<{ id: string; values: SettingsValues }, HttpError>({
    resource: "scope-settings",
    id: key ?? "",
    queryOptions: { enabled: Boolean(key) },
    errorNotification: false,
  });
  const t = useT();
  const update = useUpdate<{ id: string; values: SettingsValues }, HttpError>();
  const [draft, setDraft] = useState<SettingsValues>({});
  const fe = useFieldErrors();

  // A different scope / page starts clean.
  const [seenKey, setSeenKey] = useState(key);
  if (seenKey !== key) {
    setSeenKey(key);
    setDraft({});
  }

  const defaultsKey = JSON.stringify(defaults);
  const baseline = useMemo<SettingsValues>(
    () => ({ ...(JSON.parse(defaultsKey) as SettingsValues), ...result?.values }),
    [defaultsKey, result],
  );
  const values = useMemo(() => ({ ...baseline, ...draft }), [baseline, draft]);
  const dirty = Object.keys(draft).some((k) => !same(draft[k], baseline[k]));

  return {
    loaded: Boolean(result) || !key,
    isError: query.isError,
    error: query.error,
    refetch: () => void query.refetch(),
    values,
    baseline,
    dirty,
    saving: update.mutation.isPending,
    errors: fe.errors,
    set: (name: string, value: FieldValue) => {
      setDraft((d) => ({ ...d, [name]: value as SettingsValues[string] }));
      fe.clear(name);
    },
    discard: () => {
      setDraft({});
      fe.clear();
    },
    save: async (message = t("console.settings.kit.saved")) => {
      if (!key) return;
      try {
        await update.mutateAsync({
          resource: "scope-settings",
          id: key,
          values: { values: { ...draft } },
          successNotification: () => ({ type: "success", message }),
        });
        setDraft({});
      } catch (e) {
        fe.capture(e);
        throw e;
      }
    },
  };
}
