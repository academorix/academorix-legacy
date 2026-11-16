import {
  ArrowUturnCcwLeft,
  ArrowUturnCwRight,
  ChevronDown,
  ChevronLeft,
  CircleCheck,
  CircleExclamation,
  ClockArrowRotateLeft,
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

import type { SaveStatus } from "./use-website-draft";

/*
 * The editor's top bar (canvas EditorMain, ui.md §5d "Editor frame"), in the board's order:
 * Close (the draft is kept), the academy's crest with "Website" and its name, where the draft
 * stands ("Draft · 3 unpublished changes", "Published", "Not published yet"), the autosave in
 * words, then on the end side who else is here, Undo, Redo, History, Settings and the one primary
 * action, Publish. The preview switcher, the width and the language sit on the preview's own bar.
 * At phone width only Close, the name and Publish stay (the editor is a read-only preview there).
 */

export interface DraftStanding {
  /** Never published. */
  notLive: boolean;
  /** Things a publish would change (0 = nothing waiting). */
  changes: number;
}

export function TopBar({
  academyName,
  standing,
  save,
  onRetry,
  Presence,
  Crest,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  historyOpen,
  onHistory,
  onSettings,
  onPublish,
  canPublish,
  going,
  onClose,
  compact,
  schedule,
  tools,
}: {
  academyName: string;
  standing: DraftStanding;
  save: SaveStatus;
  onRetry: () => void;
  Presence?: ComponentType;
  Crest?: ComponentType<{ size: number }>;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  /** The version history is open (the button shows it pressed). */
  historyOpen: boolean;
  onHistory: () => void;
  onSettings: () => void;
  onPublish: () => void;
  canPublish: boolean;
  /**
   * The Publish menu's two actions that change what every visitor sees (canvas EditorStepUp "Opens
   * from the Publish menu"): both ask "Confirm it's you" first. Absent = a plain Publish button.
   */
  going?: {
    canOffline: boolean;
    canClassic: boolean;
    onOffline: () => void;
    onClassic: () => void;
  };
  /** Leave the editor; the draft is kept (it saves itself). */
  onClose: () => void;
  /** Phone width: read-only preview and Publish. */
  compact: boolean;
  /** A scheduled publish: its chip and Edit / Cancel (renders nothing when none waits). */
  schedule?: ReactNode;
  /** Tools before History (the Assistant's toggle). */
  tools?: ReactNode;
}) {
  const t = useT();
  const publish = going ? (
    <PublishSplit canPublish={canPublish} going={going} onPublish={onPublish} />
  ) : (
    <Button isDisabled={!canPublish} size="sm" variant="primary" onPress={onPublish}>
      {t("console.settings.website.publish")}
    </Button>
  );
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
  const name = (
    <span className="flex min-w-0 items-center gap-2">
      {Crest && !compact ? <Crest size={24} /> : null}
      <span className="flex min-w-0 flex-col">
        <h1 className="type-small truncate font-semibold!">{t("console.website.title")}</h1>
        <span className="type-caption truncate text-muted">{academyName}</span>
      </span>
    </span>
  );

  if (compact)
    return (
      <header className="flex h-14 shrink-0 items-center gap-2 border-b border-separator bg-surface px-3">
        {close}
        <span className="min-w-0 flex-1">{name}</span>
        {publish}
      </header>
    );

  return (
    <header className="flex h-14 shrink-0 items-center gap-3 border-b border-separator bg-surface ps-2.5 pe-3">
      {close}
      {name}
      <StandingChip standing={standing} />
      <SaveWords save={save} onRetry={onRetry} />
      {schedule}
      <span className="min-w-0 flex-1" />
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
      </span>
      <span className="flex shrink-0 items-center gap-2">
        {tools}
        <Button aria-pressed={historyOpen} size="sm" variant="ghost" onPress={onHistory}>
          <ClockArrowRotateLeft aria-hidden className="size-4" />
          {t("console.website.history.open")}
        </Button>
        <Button size="sm" variant="ghost" onPress={onSettings}>
          <Gear aria-hidden className="size-4" />
          {t("console.website.settings.open")}
        </Button>
        {publish}
      </span>
    </header>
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
  going: NonNullable<Parameters<typeof TopBar>[0]["going"]>;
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
