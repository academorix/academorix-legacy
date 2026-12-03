import { ArrowLeft, Xmark } from "@gravity-ui/icons";
import { Sheet } from "@heroui-pro/react/sheet";
import { Button, Tooltip } from "@heroui/react";
import { useCan } from "@refinedev/core";
import { clsx } from "clsx";
import type { ReactNode } from "react";

import { ShortcutTip } from "@/components/platform/command-center/shortcut-tip";
import { ariaKeyShortcuts, SHORTCUTS } from "@/components/platform/command-center/shortcuts";
import { useShortcut } from "@/components/platform/command-center/use-shortcut";
import { useT } from "@/components/i18n/i18n";
import { DraftSavedNote, DrawerWidthMenu, OpenAsPageButton } from "./drawer-head";
import { offersOpenAsPage } from "./drawer-model";
import { useOverlayLayer } from "./layer";
import { useOptionalRouteOverlay } from "./route-overlay";
import { guideAttrs } from "@/components/platform/guide-anchor";

/*
 * The anatomy every drawer and focus sheet shares (spec 056 §10):
 *
 *   header     — back (stacked layers), title with "Draft saved 10:14" beside it (`draftSavedAt`),
 *                context (subtitle + meta chips), actions, "Open as a page" (a record peek, the third
 *                layer), the width menu (Narrow / Standard / Wide / Full screen), close (⌘[)
 *   sub-header — `toolbar`: tabs / steps / filter, pinned under the header
 *   body       — the only scrolling region
 *   footer  — sticky; secondaries, "Save as draft" (quiet, `saveDraft`), then ONE primary (the
 *             view's single volt action, ⌘↵)
 *
 * The primary is permission-aware: give it `access` and `useCan` decides; close goes
 * through the layer, so a dirty form asks "Discard unsaved changes?" first.
 */

export interface DrawerAccess {
  resource: string;
  action: "create" | "edit" | "delete" | (string & {});
  params?: Record<string, unknown>;
}

export type DrawerAction = (
  | { onPress: () => void; form?: never }
  | { form: string; onPress?: never }
) & {
  label: ReactNode;
  isPending?: boolean;
  isDisabled?: boolean;
  /**
   * Not now (ui.md): disabled, with this reason as the tooltip and the accessible name. The view also
   * says it in words near what caused it.
   */
  disabledReason?: string;
  /** Ask Refine's access control before enabling. */
  access?: DrawerAccess;
  variant?: "secondary" | "tertiary" | "ghost" | "danger" | "danger-soft";
  icon?: ReactNode;
};

function DisabledWithReason({
  reason,
  label,
  variant,
  icon,
}: {
  reason: string;
  label: ReactNode;
  variant: "primary" | DrawerAction["variant"];
  icon?: ReactNode;
}) {
  const t = useT();
  return (
    <Tooltip delay={200}>
      <Tooltip.Trigger
        aria-label={`${typeof label === "string" ? label : t("console.care.safety.accessLog.action")} — ${reason}`}
        className="inline-flex rounded-control focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-background"
      >
        <Button isDisabled aria-hidden excludeFromTabOrder variant={variant}>
          {icon}
          {label}
        </Button>
      </Tooltip.Trigger>
      <Tooltip.Content placement="top">{reason}</Tooltip.Content>
    </Tooltip>
  );
}

function ActionButton({ action, primary }: { action: DrawerAction; primary?: boolean }) {
  const can = useCan({
    resource: action.access?.resource ?? "",
    action: action.access?.action ?? "",
    params: action.access?.params,
    queryOptions: { enabled: Boolean(action.access) },
  });
  const variant = primary ? "primary" : (action.variant ?? "secondary");
  const denied =
    action.access && can.data && !can.data.can
      ? (can.data.reason ?? "Not allowed")
      : (action.disabledReason ?? null);
  const disabled = action.isDisabled || (Boolean(action.access) && can.isPending);
  if (denied)
    return (
      <>
        {/* Still claims ⌘↵, so it can't reach the page's Add underneath. */}
        {primary ? <PrimaryClaim /> : null}
        <DisabledWithReason
          icon={action.icon}
          label={action.label}
          reason={denied}
          variant={variant}
        />
      </>
    );
  const button = (
    <Button
      aria-keyshortcuts={primary ? ariaKeyShortcuts(SHORTCUTS.primary) : undefined}
      form={action.form}
      isDisabled={disabled}
      isPending={action.isPending}
      type={action.form ? "submit" : "button"}
      variant={variant}
      onPress={action.onPress}
    >
      {action.icon}
      {action.label}
    </Button>
  );
  if (!primary) return button;
  return (
    <>
      <PrimaryShortcut action={action} enabled={!disabled && !action.isPending} />
      <ShortcutTip label={action.label} shortcut={SHORTCUTS.primary}>
        {button}
      </ShortcutTip>
    </>
  );
}

/**
 * ⌘↵ / Ctrl+↵ presses the drawer's one primary (a form action submits its form). Rendered only
 * for the primary, inside the open sheet, so the innermost open drawer owns the key. It draws
 * nothing: the key cap is in the primary's tooltip (ui.md "Keyboard keys").
 */
function PrimaryShortcut({ action, enabled }: { action: DrawerAction; enabled: boolean }) {
  useShortcut(
    SHORTCUTS.primary,
    () => {
      if (action.form) {
        const form = document.getElementById(action.form);
        if (form instanceof HTMLFormElement) form.requestSubmit();
      } else action.onPress?.();
    },
    enabled,
  );
  return null;
}

/** A denied primary: holds ⌘↵ (does nothing) and draws no hint. */
function PrimaryClaim() {
  useShortcut(SHORTCUTS.primary, () => undefined, false);
  return null;
}

/** "Save as draft" in a drafted flow's foot: a quiet button just before the primary. */
export interface DrawerSaveDraft {
  onPress: () => void;
  isPending?: boolean;
  isDisabled?: boolean;
  /** Defaults to "Save as draft". */
  label?: ReactNode;
}

/** The close button: ⌘[ / Ctrl+[ does the same, so its tooltip shows the key. */
function CloseButton({
  label,
  className,
  onPress,
}: {
  label: string;
  className: string;
  onPress: () => void;
}) {
  return (
    <ShortcutTip label={label} shortcut={SHORTCUTS.closeLayer}>
      <Button
        isIconOnly
        aria-keyshortcuts={ariaKeyShortcuts(SHORTCUTS.closeLayer)}
        aria-label={label}
        className={className}
        size="sm"
        variant="ghost"
        onPress={onPress}
      >
        <Xmark aria-hidden className="size-4" />
      </Button>
    </ShortcutTip>
  );
}

export function ResourceDrawer({
  title,
  subtitle,
  meta,
  headerActions,
  children,
  primary,
  secondary,
  footerStart,
  footerEnd,
  hideCancel,
  cancelLabel,
  bodyClassName,
  toolbar,
  hero,
  backLabel,
  closeLabel,
  onBack,
  guideId,
  draftSavedAt,
  saveDraft,
  openAsPage,
}: {
  /** The drawer header's guide anchor (plan ai-full-scope §15). */
  guideId?: string;
  title: ReactNode;
  subtitle?: ReactNode;
  /** Chips under the title (status, programme, counts). */
  meta?: ReactNode;
  headerActions?: ReactNode;
  children: ReactNode;
  primary?: DrawerAction;
  secondary?: readonly DrawerAction[];
  /** Left side of the footer (e.g. "Step 2 of 4", Back). */
  footerStart?: ReactNode;
  /** Custom buttons before the primary. */
  footerEnd?: ReactNode;
  hideCancel?: boolean;
  cancelLabel?: string;
  bodyClassName?: string;
  /** Pinned under the header, above the scrolling body (progress tabs, a filter bar). */
  toolbar?: ReactNode;
  /**
   * A People 360 header (cover, avatar, name — it renders the `Sheet.Heading` itself). Replaces
   * the title block; Back and Close float over its corners.
   */
  hero?: ReactNode;
  backLabel?: string;
  closeLabel?: string;
  /** Header back for in-drawer steps. A stacked layer gets a back (to the layer below) anyway. */
  onBack?: () => void;
  /** When the flow last kept its draft (ISO): "Draft saved 10:14" beside the title. */
  draftSavedAt?: string | null;
  /** A flow that keeps drafts: "Save as draft", quiet, before the primary. */
  saveDraft?: DrawerSaveDraft;
  /**
   * Where "Open as a page" goes. A route drawer showing a record offers its own page without this;
   * the third layer offers it only when given one.
   */
  openAsPage?: string;
}) {
  const layer = useOverlayLayer();
  const route = useOptionalRouteOverlay();
  const t = useT();
  const stacked = layer.depth > 1;
  // Drawn as a page (R1-116): the page bar above carries Back, so no Close here.
  const page = layer.presentation === "page";
  const pageLink = openAsPage ?? (layer.depth === 1 ? (route?.pageView ?? null) : null);
  const showOpenAsPage =
    pageLink !== null &&
    offersOpenAsPage({
      depth: layer.depth,
      presentation: layer.presentation,
      recordPeek: layer.depth === 1,
      hasHref: true,
      phone: layer.placement === "bottom",
    });
  const headTools = (
    <>
      {showOpenAsPage && pageLink ? <OpenAsPageButton href={pageLink} /> : null}
      {page ? null : <DrawerWidthMenu />}
    </>
  );
  const draftButton = saveDraft ? (
    <ActionButton
      action={{
        onPress: saveDraft.onPress,
        isPending: saveDraft.isPending,
        isDisabled: saveDraft.isDisabled,
        label: saveDraft.label ?? t("console.drawer.shell.saveDraft"),
        variant: "ghost",
      }}
    />
  ) : null;
  const hasFooter = Boolean(
    primary || secondary?.length || footerStart || footerEnd || saveDraft || !hideCancel,
  );
  if (hero)
    return (
      <>
        <Sheet.Header
          className="relative block border-b border-separator p-0"
          {...guideAttrs(guideId)}
        >
          {hero}
          <div className="absolute inset-x-2 top-[max(0.5rem,env(safe-area-inset-top))] flex items-center justify-between">
            {page || !(stacked || onBack) ? (
              // A first-level drawer has nothing to go back to: Close (beside it) only.
              <span />
            ) : (
              <Button
                isIconOnly
                aria-label={backLabel ?? t("console.drawer.back")}
                className="bg-surface"
                size="sm"
                variant="ghost"
                onPress={() => (onBack ? onBack() : layer.requestClose())}
              >
                <ArrowLeft aria-hidden className="size-4 rtl:-scale-x-100" />
              </Button>
            )}
            <div className="flex items-center gap-1.5">
              {headerActions}
              {headTools}
              {page ? null : (
                <CloseButton
                  className="bg-surface"
                  label={closeLabel ?? t("console.drawer.close")}
                  onPress={() => layer.requestClose()}
                />
              )}
            </div>
          </div>
        </Sheet.Header>
        {toolbar ? (
          <div className="shrink-0 border-b border-separator px-5 py-3">{toolbar}</div>
        ) : null}
        <Sheet.Body
          className={clsx(
            "min-h-0 flex-1 overflow-y-auto py-4 [scrollbar-gutter:stable]",
            bodyClassName,
          )}
        >
          {children}
        </Sheet.Body>
        {hasFooter ? (
          <Sheet.Footer className="flex flex-wrap items-center gap-2 border-t border-separator pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
            <div className="me-auto flex items-center gap-2">{footerStart}</div>
            {!hideCancel ? (
              <Button variant="tertiary" onPress={() => layer.requestClose()}>
                {cancelLabel ?? t("console.drawer.cancel")}
              </Button>
            ) : null}
            {secondary?.map((a, i) => (
              <ActionButton key={i} action={a} />
            ))}
            {footerEnd}
            {draftButton}
            {primary ? <ActionButton primary action={primary} /> : null}
          </Sheet.Footer>
        ) : null}
      </>
    );
  return (
    <>
      <Sheet.Header
        className="flex flex-row items-start gap-3 border-b border-separator pb-3 pt-[max(1rem,env(safe-area-inset-top))]"
        {...guideAttrs(guideId)}
      >
        {stacked || onBack ? (
          // Back: the previous step, or the drawer below (asks first when this layer is dirty).
          <Button
            isIconOnly
            aria-label={t("console.drawer.back")}
            className="-ms-1.5 shrink-0"
            size="sm"
            variant="ghost"
            onPress={() => (onBack ? onBack() : layer.requestClose())}
          >
            <ArrowLeft aria-hidden className="size-4 rtl:rotate-180" />
          </Button>
        ) : null}
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-baseline gap-2">
            <Sheet.Heading className="type-h3 min-w-0 truncate">{title}</Sheet.Heading>
            {draftSavedAt ? <DraftSavedNote at={draftSavedAt} /> : null}
          </div>
          {subtitle ? <div className="type-small mt-0.5 text-muted">{subtitle}</div> : null}
          {meta ? <div className="mt-2 flex flex-wrap items-center gap-1.5">{meta}</div> : null}
        </div>
        {headerActions ? (
          <div className="flex shrink-0 items-center gap-1.5">{headerActions}</div>
        ) : null}
        {headTools}
        {page ? null : (
          <CloseButton
            className="-me-1.5 shrink-0"
            label={closeLabel ?? t("console.drawer.close")}
            onPress={() => layer.requestClose()}
          />
        )}
      </Sheet.Header>
      {toolbar ? (
        <div className="shrink-0 border-b border-separator px-5 py-3">{toolbar}</div>
      ) : null}
      <Sheet.Body className={clsx("min-h-0 flex-1 overflow-y-auto py-4", bodyClassName)}>
        {children}
      </Sheet.Body>
      {hasFooter ? (
        <Sheet.Footer className="flex flex-wrap items-center gap-2 border-t border-separator pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <div className="me-auto flex items-center gap-2">{footerStart}</div>
          {!hideCancel ? (
            <Button variant="tertiary" onPress={() => layer.requestClose()}>
              {cancelLabel ?? t("console.drawer.cancel")}
            </Button>
          ) : null}
          {secondary?.map((a, i) => (
            <ActionButton key={i} action={a} />
          ))}
          {footerEnd}
          {draftButton}
          {primary ? <ActionButton primary action={primary} /> : null}
        </Sheet.Footer>
      ) : null}
    </>
  );
}

/** A labelled section inside a drawer body. */
export function DrawerSection({
  title,
  action,
  children,
  className,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section aria-label={title} className={clsx("space-y-2", className)}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="type-label text-muted">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

/** Label/value facts in a two-column grid. */
export function DrawerFacts({
  items,
}: {
  items: readonly { label: string; value: ReactNode; wide?: boolean }[];
}) {
  return (
    <dl className="grid grid-cols-2 gap-3">
      {items.map((f) => (
        <div
          key={f.label}
          className={clsx(
            "rounded-surface border border-separator bg-surface p-3",
            f.wide && "col-span-2",
          )}
        >
          <dt className="type-label text-muted">{f.label}</dt>
          <dd className="mt-1 type-small font-medium [overflow-wrap:anywhere]">{f.value}</dd>
        </div>
      ))}
    </dl>
  );
}
