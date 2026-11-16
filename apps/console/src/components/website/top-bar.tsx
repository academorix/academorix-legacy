import {
  ArrowUturnCcwLeft,
  ArrowUturnCwRight,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  CircleExclamation,
  Cloud,
  EyeSlash,
  Gear,
  Lock,
  Pencil,
  TriangleExclamation,
  Xmark,
} from "@gravity-ui/icons";
import { Button, Dropdown, Label, Separator, Spinner } from "@heroui/react";
import { clsx } from "clsx";
import type { ComponentType, ReactNode } from "react";
import { Header } from "react-aria-components";

import { errorSentence, StatusChip } from "@/components/platform";
import { useT } from "@/lib/i18n";

import { EditorSegment } from "./editor-bits";
import type { SaveStatus } from "./use-website-draft";
import type { PreviewSurface } from "./website-model";

/*
 * The editor's own top bar. The editor is a focus modal over the console, so the console's top
 * bar (the place for the breadcrumb and the views, owner rule of 16 Nov, W2 and W3) is behind it:
 * this slim bar carries what that bar would. In order: Close (the draft is kept), the academy's
 * crest, the breadcrumb "Website › <page>" (the place is said once, no page header), the views as
 * ONE segmented control (Website, Mobile app, Email, Invoice), then on the end side where the
 * draft stands ("Draft · 3 unpublished changes", "Published", "Not published yet"), the autosave
 * in words, who else is here, Undo, Redo and Settings. The work-surface toolbar (pages toggle, page
 * picker, filter, width, language, More, Publish, settings toggle) is the next row, over the
 * canvas (`editor-toolbar.tsx`). At phone width only Close, the breadcrumb and Publish stay here.
 */

export interface DraftStanding {
  /** Never published. */
  notLive: boolean;
  /** Things a publish would change (0 = nothing waiting). */
  changes: number;
}

const SURFACES = [
  "website",
  "app",
  "email",
  "invoice",
] as const satisfies readonly PreviewSurface[];

export function TopBar({
  academyName,
  pageName,
  surface,
  onSurface,
  standing,
  save,
  onRetry,
  Presence,
  Crest,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onSettings,
  onPublish,
  canPublish,
  going,
  onClose,
  compact,
  schedule,
}: {
  academyName: string;
  /** The page open in the editor (the breadcrumb's last part); empty before there is one. */
  pageName: string;
  surface: PreviewSurface;
  onSurface: (s: PreviewSurface) => void;
  standing: DraftStanding;
  save: SaveStatus;
  onRetry: () => void;
  Presence?: ComponentType;
  Crest?: ComponentType<{ size: number }>;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onSettings: () => void;
  /** Phone width only: Publish sits here; on wider screens it is in the toolbar. */
  onPublish: () => void;
  canPublish: boolean;
  going?: PublishGoing;
  /** Leave the editor; the draft is kept (it saves itself). */
  onClose: () => void;
  /** Phone width: Close, the breadcrumb and Publish. */
  compact: boolean;
  /** A scheduled publish: its chip and Edit / Cancel (renders nothing when none waits). */
  schedule?: ReactNode;
}) {
  const t = useT();
  const close = (
    <Button
      isIconOnly
      aria-label={t(compact ? "console.website.closeShort" : "console.website.close")}
      size="sm"
      variant="ghost"
      onPress={onClose}
    >
      <Xmark aria-hidden className="size-4" />
    </Button>
  );
  // The place, said once: "Website › Home". The academy's name is the crest's name and the
  // dialog's label; there is no title and no subtitle line (W2).
  const crumb = (
    <nav aria-label={t.dynamic("console.website.crumb.label", "You are here")} className="min-w-0">
      <h1 className="sr-only">{t("console.website.title")}</h1>
      <ol className="flex min-w-0 items-center gap-1.5">
        {Crest && !compact ? (
          <li aria-hidden className="shrink-0" title={academyName}>
            <Crest size={22} />
          </li>
        ) : null}
        <li className="type-small shrink-0 font-semibold!">{t("console.website.title")}</li>
        {pageName ? (
          <>
            <li aria-hidden className="shrink-0 text-muted">
              <ChevronRight className="size-3.5 rtl:-scale-x-100" />
            </li>
            <li aria-current="page" className="type-small min-w-0 truncate font-medium!">
              {pageName}
            </li>
          </>
        ) : null}
      </ol>
    </nav>
  );

  if (compact)
    return (
      <header className="flex h-12 shrink-0 items-center gap-2 border-b border-separator bg-surface px-3">
        {close}
        <span className="min-w-0 flex-1">{crumb}</span>
        <PublishAction canPublish={canPublish} going={going} onPublish={onPublish} />
      </header>
    );

  return (
    <header className="flex h-12 shrink-0 items-center gap-3 border-b border-separator bg-surface ps-2 pe-3">
      {close}
      {crumb}
      <EditorSegment<PreviewSurface>
        ariaLabel={t("console.website.surface.label")}
        options={SURFACES.map((id) => ({
          id,
          label: t.dynamic(`console.website.surface.${id}`, id),
        }))}
        value={surface}
        onChange={onSurface}
      />
      <span className="min-w-0 flex-1" />
      <StandingChip standing={standing} />
      <SaveWords save={save} onRetry={onRetry} />
      {schedule}
      {Presence ? <Presence /> : null}
      <span aria-hidden className="h-6 w-px shrink-0 bg-separator" />
      <span className="flex shrink-0 items-center gap-1">
        <Button
          isIconOnly
          aria-keyshortcuts="Meta+Z"
          aria-label={t("console.website.undo")}
          isDisabled={!canUndo}
          size="sm"
          variant="ghost"
          onPress={onUndo}
        >
          <ArrowUturnCcwLeft aria-hidden className="size-4 rtl:-scale-x-100" />
        </Button>
        <Button
          isIconOnly
          aria-keyshortcuts="Meta+Shift+Z"
          aria-label={t("console.website.redo")}
          isDisabled={!canRedo}
          size="sm"
          variant="ghost"
          onPress={onRedo}
        >
          <ArrowUturnCwRight aria-hidden className="size-4 rtl:-scale-x-100" />
        </Button>
        <Button size="sm" variant="ghost" onPress={onSettings}>
          <Gear aria-hidden className="size-4" />
          {t("console.website.settings.open")}
        </Button>
      </span>
    </header>
  );
}

/**
 * The Publish menu's two actions that change what every visitor sees (canvas EditorStepUp "Opens
 * from the Publish menu"): both ask "Confirm it's you" first. Absent = a plain Publish button.
 */
export interface PublishGoing {
  canOffline: boolean;
  canClassic: boolean;
  onOffline: () => void;
  onClassic: () => void;
}

/** The one primary action: Publish, with its menu when the editor offers one. */
export function PublishAction({
  canPublish,
  going,
  onPublish,
}: {
  canPublish: boolean;
  going?: PublishGoing;
  onPublish: () => void;
}) {
  const t = useT();
  return going ? (
    <PublishSplit canPublish={canPublish} going={going} onPublish={onPublish} />
  ) : (
    <Button isDisabled={!canPublish} size="sm" variant="primary" onPress={onPublish}>
      {t("console.settings.website.publish")}
    </Button>
  );
}

/** Where the draft stands against the live website, as a chip (icon and words). */
export function StandingChip({ standing }: { standing: DraftStanding }) {
  const t = useT();
  if (standing.notLive)
    return <StatusChip icon={Pencil} label={t("console.website.status.notLive")} tone="default" />;
  if (standing.changes > 0)
    return (
      <StatusChip
        icon={Pencil}
        label={t("console.website.status.changes", { count: standing.changes })}
        tone="warning"
      />
    );
  return <StatusChip icon={CircleCheck} label={t("console.website.status.live")} tone="success" />;
}

/** Where the autosave is, in words with an icon (never colour alone). */
export function SaveWords({ save, onRetry }: { save: SaveStatus; onRetry: () => void }) {
  const t = useT();
  const spin =
    save.kind === "saving" ||
    save.kind === "pending" ||
    save.kind === "connecting" ||
    save.kind === "reconnecting";
  const tone =
    save.kind === "reconnecting"
      ? "text-warning"
      : save.kind === "error" ||
          save.kind === "invalid" ||
          save.kind === "tooLarge" ||
          save.kind === "closed"
        ? "text-danger"
        : "text-muted";
  const words = (() => {
    switch (save.kind) {
      case "saved":
        return t("console.website.save.saved");
      case "pending":
      case "saving":
        return t("console.website.save.saving");
      case "invalid":
        return t("console.website.save.invalid");
      case "tooLarge":
        return t("console.website.save.tooLarge");
      case "error":
        return t("console.website.save.failed");
      // The shared live draft (sites.coedit, plan §18).
      case "connecting":
        return t("console.website.coedit.connecting");
      case "reconnecting":
        return t("console.website.coedit.reconnecting");
      case "closed":
        return t("console.website.coedit.closed");
    }
  })();
  const Icon =
    save.kind === "saved"
      ? CircleCheck
      : save.kind === "error"
        ? TriangleExclamation
        : CircleExclamation;
  return (
    <span className="flex shrink-0 items-center gap-2">
      <span
        aria-live="polite"
        className={clsx("type-caption flex items-center gap-1", tone)}
        role="status"
      >
        {spin ? (
          <Spinner aria-hidden className="size-3.5" size="sm" />
        ) : (
          <Icon aria-hidden className="size-3.5" />
        )}
        <span title={save.kind === "error" ? errorSentence(save.error) : undefined}>{words}</span>
      </span>
      {save.kind === "error" && !save.noRetry ? (
        <Button size="sm" variant="ghost" onPress={onRetry}>
          {t("console.website.save.retry")}
        </Button>
      ) : null}
    </span>
  );
}

/**
 * Publish and its menu (canvas EditorStepUp): the primary button, then a joined chevron that opens
 * "Publish…", and under "Asks you to confirm it's you" the two actions that take the live site
 * away (each with its lock). The menu opens 8 px below, aligned to the end edge.
 */
function PublishSplit({
  canPublish,
  going,
  onPublish,
}: {
  canPublish: boolean;
  going: PublishGoing;
  onPublish: () => void;
}) {
  const t = useT();
  const items: Record<string, () => void> = {
    publish: onPublish,
    offline: going.onOffline,
    classic: going.onClassic,
  };
  return (
    <span className="flex shrink-0 items-center">
      <Button
        className="rounded-e-none"
        isDisabled={!canPublish}
        size="sm"
        variant="primary"
        onPress={onPublish}
      >
        {t("console.settings.website.publish")}
      </Button>
      <Dropdown>
        <Button
          isIconOnly
          aria-label={t("console.website.publishMenu.open")}
          className="rounded-s-none border-s border-accent-foreground/25"
          size="sm"
          variant="primary"
        >
          <ChevronDown aria-hidden className="size-4" />
        </Button>
        <Dropdown.Popover className="min-w-[260px]" offset={8} placement="bottom end">
          <Dropdown.Menu
            aria-label={t("console.website.publishMenu.title")}
            disabledKeys={[
              ...(canPublish ? [] : ["publish"]),
              ...(going.canOffline ? [] : ["offline"]),
            ]}
            onAction={(key) => items[String(key)]?.()}
          >
            <Dropdown.Section>
              <Dropdown.Item id="publish" textValue={t("console.website.publishMenu.publish")}>
                <Cloud aria-hidden className="size-4 text-muted" />
                <Label>{t("console.website.publishMenu.publish")}</Label>
              </Dropdown.Item>
            </Dropdown.Section>
            <Separator />
            <Dropdown.Section>
              <Header className="type-caption px-3 py-1.5 font-semibold! text-muted">
                {t("console.website.stepUp.asks")}
              </Header>
              <Dropdown.Item id="offline" textValue={t("console.website.settings.offline")}>
                <EyeSlash aria-hidden className="size-4 text-muted" />
                <Label>{t("console.website.settings.offline")}</Label>
                <Lock aria-hidden className="ms-auto size-4 text-muted" />
              </Dropdown.Item>
              {going.canClassic ? (
                <Dropdown.Item id="classic" textValue={t("console.website.settings.classic")}>
                  <ChevronLeft aria-hidden className="size-4 text-muted rtl:-scale-x-100" />
                  <Label>{t("console.website.settings.classic")}</Label>
                  <Lock aria-hidden className="ms-auto size-4 text-muted" />
                </Dropdown.Item>
              ) : null}
            </Dropdown.Section>
          </Dropdown.Menu>
        </Dropdown.Popover>
      </Dropdown>
    </span>
  );
}
