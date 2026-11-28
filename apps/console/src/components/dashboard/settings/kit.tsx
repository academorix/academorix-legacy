import { ChevronRight, Lock } from "@gravity-ui/icons";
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
import { Mark } from "@/components/platform/mark";
import { useFieldErrors } from "@/components/platform/use-field-errors";
import { ErrorNote } from "../ui";
import { ConfirmDialog, Field, type FieldValue, type FormField, type FormValues } from "../crud";
import { useDiscardSpec } from "../drawer";
import { useT } from "@/lib/i18n";

import type { PageEditing } from "./scope-line-model";
import { SettingsHeaderHostContext, SettingsPageHeader } from "./settings-page-header";
import { Notice } from "@/components/platform";

/*
 * Settings page kit, built on the board's primitives (SettingsAcademy): a section card (`.sheet`: surface,
 * the 6px radius, the surface shadow, a header with the title, an inline caption and an action), a row
 * (`.setrow`: a muted 18px icon, a bold title over a small muted description, the slanted "changed, not
 * saved yet" tick, a fixed-width control at the end) and the floating save bar ("3 unsaved changes",
 * Discard, Save changes) that also guards navigation away from unsaved edits.
 */

export function SettingsPage({
  title,
  description,
  actions,
  children,
  itemId,
  back,
  appliesTo,
  scopeLine,
  editing,
  wide,
}: {
  title: string;
  /** A wider column for a two-pane page (the Branding editor); outside the window only. */
  wide?: boolean;
  description?: ReactNode;
  /** Replaces the "applies to" line; `null` hides it. */
  appliesTo?: ReactNode | null;
  /** The "Editing … · Change →" line (default: a scope-level page; ACA-2645). */
  scopeLine?: boolean;
  /**
   * What the page saves to (ACA-2645 r3): `"settings-scope"` (it saves through `useScopeKey(…,
   * "scope")`), a framework selector, `"academy-wide"` or `"none"`. Required on every settings page,
   * never guessed; the guard test `scope-declarations.test.ts` checks a scope-level item's against
   * its real write target.
   */
  editing: PageEditing;
  actions?: ReactNode;
  children: ReactNode;
  /** A registry id (default: the one the URL is on): its level sets the "applies to" line. */
  itemId?: string;
  /** A back control for a sub-page of a settings section. */
  back?: { to: string; label: string };
}) {
  const t = useT();
  // In the settings window the body owns the padding and the 16px rhythm (header, banner, tabs, cards).
  const inWindow = useContext(SettingsHeaderHostContext) !== null;
  return (
    <div
      className={
        inWindow
          ? "flex w-full flex-col gap-4"
          : `mx-auto flex w-full ${wide ? "max-w-[1360px]" : "max-w-[1024px]"} flex-col gap-4 px-4 py-6 sm:px-6`
      }
    >
      <title>{t("console.settings.kit.documentTitle", { title })}</title>
      <SettingsPageHeader
        actions={actions}
        appliesTo={appliesTo}
        back={back}
        scopeLine={scopeLine}
        editing={editing}
        description={description}
        itemId={itemId}
        title={title}
      />
      {children}
    </div>
  );
}

/**
 * A section card (`.sheet` + `.card-h`): the title and, on the same line, a muted caption (`helper`:
 * "Applies to all 3 branches"); `action` sits at the end of the header ("History >").
 */
export function SettingsCard({
  title,
  helper,
  action,
  children,
  flush,
}: {
  title: string;
  /** The muted caption beside the title. */
  helper?: ReactNode;
  action?: ReactNode;
  children?: ReactNode;
  /** Children run edge to edge (tables, row lists). */
  flush?: boolean;
}) {
  return (
    <Card className="gap-0 overflow-hidden p-0">
      <div
        className={clsx(
          "flex items-center justify-between gap-3 px-4 py-3.5",
          children && "border-b border-separator",
        )}
      >
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <h2 className="type-small font-semibold">{title}</h2>
          {helper ? <span className="type-caption text-muted">{helper}</span> : null}
        </div>
        {action}
      </div>
      {children ? <div className={flush ? undefined : "px-4 py-3"}>{children}</div> : null}
    </Card>
  );
}

/** The slanted 6x12 tick that marks a field changed and not saved yet (`.tick.s`, in `--mark`). */
export function DirtyTick({ className }: { className?: string }) {
  const t = useT();
  return (
    <span
      aria-label={t("console.settings.kit.changedNotSaved")}
      className={clsx("inline-flex shrink-0", className)}
      role="img"
    >
      <Mark className="block h-3 w-1.5 -skew-x-12 bg-mark" />
    </span>
  );
}

/** A value that cannot be changed here (`.input.is-off`): muted, with a lock glyph and the word for it. */
export function LockedValue({ children }: { children: ReactNode }) {
  const t = useT();
  return (
    <span
      aria-disabled="true"
      className="flex h-10 w-full items-center gap-2 rounded-control border border-separator bg-surface-secondary px-3 type-small text-muted"
    >
      <span className="min-w-0 flex-1 truncate">{children}</span>
      <Lock aria-hidden className="size-3.5 shrink-0" />
      <span className="sr-only">{t("console.settings.kit.locked")}</span>
    </span>
  );
}

/**
 * One settings row (`.setrow`): a muted 18px `icon`, the `title` over a small muted `description`, the
 * `dirty` tick, then at the end either a fixed-width `control` (300px by default) or, for a read-only
 * row, the current `value` (`locked` shows it as a locked field). `to` makes the row a link to a route
 * drawer, with a chevron. `label` is the older name of `title`.
 */
export function SettingsRow({
  title,
  label,
  value,
  description,
  to,
  icon,
  trailing,
  control,
  controlWidth = 300,
  dirty,
  locked,
}: {
  title?: string;
  /** Same as `title`. */
  label?: string;
  value?: ReactNode;
  description?: ReactNode;
  to?: string;
  icon?: ReactNode;
  trailing?: ReactNode;
  /** The control at the end of the row, in a fixed-width slot. */
  control?: ReactNode;
  /** The control slot's width in px (default 300). */
  controlWidth?: number;
  /** The value was changed and not saved yet. */
  dirty?: boolean;
  /** The value cannot be changed here: shown as a locked field. */
  locked?: boolean;
}) {
  const body = (
    <>
      {icon ? (
        <span
          aria-hidden
          className="grid size-[18px] shrink-0 place-items-center text-muted [&>svg]:size-full"
        >
          {icon}
        </span>
      ) : null}
      <span className="min-w-40 flex-1">
        <span className="block font-semibold">{title ?? label}</span>
        {description ? <span className="type-small block text-muted">{description}</span> : null}
      </span>
      {dirty ? <DirtyTick /> : null}
      {locked && value !== undefined ? (
        <span className="max-w-full shrink-0" style={{ width: controlWidth }}>
          <LockedValue>{value}</LockedValue>
        </span>
      ) : null}
      {control !== undefined ? (
        <span className="max-w-full shrink-0" style={{ width: controlWidth }}>
          {control}
        </span>
      ) : null}
      {value !== undefined && !locked ? (
        <span className="min-w-0 truncate text-end type-small text-muted">{value}</span>
      ) : null}
      {trailing}
      {to ? (
        <ChevronRight aria-hidden className="size-4 shrink-0 text-muted rtl:-scale-x-100" />
      ) : null}
    </>
  );
  const cls = "flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5";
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
 * Where the contextual save bar draws. Null (the default) is a floating card at the foot of the page;
 * the settings window (R1-06) gives it a slot at the foot of its scrolling body, so the bar floats
 * over the content instead of pushing the layout, above the scrim.
 */
export const SaveBarHostContext = createContext<HTMLElement | null>(null);

/*
 * How many fields the page's drafts have changed. `useSettingsDraft` reports its own count to the store
 * the settings window provides (one per window, so it never mixes with another screen), and the bar reads
 * it to say "3 unsaved changes" without every page passing it (a page may still pass `count`). Without a
 * store the bar says "Unsaved changes" with no number.
 */
export interface DraftCountStore {
  report: (id: symbol, n: number) => void;
  subscribe: (cb: () => void) => () => void;
  total: () => number;
}
export function createDraftCountStore(): DraftCountStore {
  const counts = new Map<symbol, number>();
  const listeners = new Set<() => void>();
  let total = 0;
  return {
    report(id, n) {
      if (n > 0) counts.set(id, n);
      else counts.delete(id);
      let sum = 0;
      for (const v of counts.values()) sum += v;
      if (sum === total) return;
      total = sum;
      listeners.forEach((l) => l());
    },
    subscribe(cb) {
      listeners.add(cb);
      return () => void listeners.delete(cb);
    },
    total: () => total,
  };
}
export const DraftCountContext = createContext<DraftCountStore | null>(null);
const noSubscribe = () => () => {};

/**
 * The contextual save bar (`.savebar`): a floating card with the slanted tick, the count of unsaved
 * changes, a line saying nothing is saved yet, Discard and Save changes. It appears while there are
 * unsaved edits and asks before navigating away from them. Discard keeps the press-again button
 * (ui.md, "Confirming": edits you can retype), drawn as the quiet button.
 */
export function ContextualSaveBar({
  dirty,
  saving,
  onDiscard,
  onSave,
  count,
  helper,
}: {
  dirty: boolean;
  saving?: boolean;
  onDiscard: () => void;
  onSave: () => void;
  /** The number of changed fields; default: what the page's `useSettingsDraft` reports. */
  count?: number;
  /** The line beside the count; default: "Nothing is saved until you press Save." */
  helper?: ReactNode;
}) {
  const t = useT();
  const discardSpec = useDiscardSpec();
  const host = useContext(SaveBarHostContext);
  const store = useContext(DraftCountContext);
  const reported = useSyncExternalStore(
    store ? store.subscribe : noSubscribe,
    () => store?.total() ?? 0,
    () => 0,
  );
  const changes = count ?? reported;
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
              className={clsx(
                "flex w-full flex-wrap items-center gap-x-3 gap-y-2 rounded-surface bg-overlay py-2.5 ps-4 pe-3 text-foreground shadow-overlay",
                !host && "fixed inset-x-4 bottom-4 mx-auto w-auto max-w-[620px]",
              )}
              role="region"
            >
              <Mark className="block h-3 w-1.5 shrink-0 -skew-x-12 bg-mark" />
              <b className="font-semibold whitespace-nowrap tabular-nums">
                {changes > 0
                  ? t("console.settings.kit.unsavedCount", { count: changes })
                  : t("console.settings.kit.unsavedChanges")}
              </b>
              <span className="type-small min-w-40 flex-1 text-muted">
                {helper ?? t("console.settings.kit.saveHelper")}
              </span>
              {/* Retyping edits is cheap: press twice, no dialog (ui.md, "Confirming"). */}
              <ConfirmPressButton
                armedLabel={t("console.confirmPress.discard")}
                label={t("console.settings.kit.discard")}
                size="sm"
                variant="ghost"
                onConfirm={onDiscard}
              />
              <Button isPending={saving} size="sm" onPress={onSave}>
                {t("console.settings.kit.saveChanges")}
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
  const dirtyCount = Object.keys(draft).filter((k) => !same(draft[k], baseline[k])).length;
  const dirty = dirtyCount > 0;
  // The save bar's count: what this draft has changed (and none once it unmounts).
  const counts = useContext(DraftCountContext);
  const countId = useRef<symbol>(Symbol("settings-draft"));
  useEffect(() => counts?.report(countId.current, dirtyCount), [counts, dirtyCount]);
  useEffect(() => {
    const id = countId.current;
    return () => counts?.report(id, 0);
  }, [counts]);

  return {
    loaded: Boolean(result) || !key,
    isError: query.isError,
    error: query.error,
    refetch: () => void query.refetch(),
    values,
    baseline,
    dirty,
    dirtyCount,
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
