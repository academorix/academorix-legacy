import { ChevronRight, CircleInfo } from "@gravity-ui/icons";
import { Button, Card } from "@heroui/react";
import { useOne, useUpdate, type HttpError } from "@refinedev/core";
import { clsx } from "clsx";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Link, useBlocker } from "react-router";

import type { SettingsValues } from "@academorix/api";

import { useFieldErrors } from "@/components/platform/use-field-errors";
import { ConfirmDialog } from "../crud/confirm-dialog";
import { Field } from "../crud/resource-form";
import type { FieldValue, FormField, FormValues } from "../crud/types";
import { useDiscardSpec } from "../drawer";
import { TitleWithHelp } from "../help/page-help";
import { useT } from "@/lib/i18n";

import { SETTINGS_HELP } from "./registry-help";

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
  hero,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  itemId?: string;
  hero?: { illustration?: ReactNode; helpHref?: string; videoHref?: string };
}) {
  const t = useT();
  const help = itemId ? SETTINGS_HELP[itemId] : undefined;

  return (
    <div className="mx-auto w-full max-w-[720px] space-y-5 px-4 py-6 sm:px-6">
      <title>{t("console.settings.kit.documentTitle", { title })}</title>
      {help ? (
        <div className="overflow-hidden rounded-xl border border-separator bg-surface">
          {/* 4px accent bar */}
          <div
            className="h-1"
            style={{ backgroundColor: `var(--settings-accent-${help.domain})` }}
          />
          <div className="flex items-start gap-4 p-4 sm:p-5">
            <div className="min-w-0 flex-1">
              <header className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <TitleWithHelp>
                    <h1 className="type-h2">{title}</h1>
                  </TitleWithHelp>
                  {description ? <p className="type-small mt-1 text-muted">{description}</p> : null}
                </div>
                {actions}
              </header>
              {/* Learn more / Watch video links */}
              <div className="mt-3 flex flex-wrap gap-3">
                {help.helpPath ? (
                  <a
                    className="type-small text-link hover:underline focus-visible:outline-2 focus-visible:outline-focus"
                    href={hero?.helpHref ?? help.helpPath}
                    rel="noopener noreferrer"
                    target="_blank"
                  >
                    {t("console.settings.hero.learnMore")}
                  </a>
                ) : null}
                {(hero?.videoHref ?? help.videoUrl) ? (
                  <a
                    className="type-small text-link hover:underline focus-visible:outline-2 focus-visible:outline-focus"
                    href={hero?.videoHref ?? help.videoUrl}
                    rel="noopener noreferrer"
                    target="_blank"
                  >
                    {t("console.settings.hero.watchVideo")}
                  </a>
                ) : null}
              </div>
            </div>
            {/* Illustration slot */}
            <div
              aria-hidden
              className="hidden size-20 shrink-0 items-center justify-center rounded-lg sm:flex"
              style={{
                backgroundColor: `color-mix(in oklab, var(--settings-accent-${help.domain}) 10%, var(--background))`,
              }}
            >
              {hero?.illustration ? (
                hero.illustration
              ) : (
                /* Placeholder: domain monogram (first 1–2 letters, capitalized) until real illustrations */
                <span
                  className="type-title"
                  style={{
                    color: `var(--settings-accent-${help.domain})`,
                    opacity: 0.7,
                  }}
                >
                  {help.domain.charAt(0).toUpperCase()}
                </span>
              )}
            </div>
          </div>
        </div>
      ) : (
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <TitleWithHelp>
              <h1 className="type-h2">{title}</h1>
            </TitleWithHelp>
            {description ? <p className="type-small mt-1 text-muted">{description}</p> : null}
          </div>
          {actions}
        </header>
      )}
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
        <div className={flush ? "border-t border-separator" : "px-4 pb-4 sm:px-5"}>{children}</div>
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
        <span className="min-w-0 truncate text-end text-sm text-muted">{value}</span>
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
            "hover:bg-surface-secondary focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus",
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

export function ReadOnlyNote({ children }: { children?: ReactNode }) {
  const t = useT();
  return (
    <p className="type-small flex items-center gap-1.5 rounded-md bg-surface-secondary px-3 py-2 text-muted">
      <CircleInfo aria-hidden className="size-3.5 shrink-0" />
      {children ?? t("console.settings.kit.readOnly")}
    </p>
  );
}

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
              <Button className="text-chalk" size="sm" variant="ghost" onPress={onDiscard}>
                {t("console.settings.kit.discard")}
              </Button>
              <Button isPending={saving} size="sm" onPress={onSave}>
                {t("console.settings.kit.save")}
              </Button>
            </div>,
            document.body,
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
  useEffect(() => setDraft({}), [key]);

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
