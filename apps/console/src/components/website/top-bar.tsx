import type { SiteLocale } from "@academorix/domain";
import { ArrowLeft, ArrowUturnCcwLeft, ArrowUturnCwRight, Gear } from "@gravity-ui/icons";
import { Button, Spinner } from "@heroui/react";
import type { ComponentType } from "react";

import { ViewSegment } from "@/components/dashboard/layout/view-segment";
import { errorSentence, LifecycleChip } from "@/components/platform";
import { useT } from "@/lib/i18n";

import type { SaveStatus } from "./use-website-draft";
import type { Device, PreviewSurface } from "./website-model";

/*
 * The editor's top bar (ui.md §5d): Back, the academy's name, where the draft stands (a chip,
 * then the autosave state in words), the preview switcher, the device, the language being
 * written, who else is here, Undo / Redo, Settings and the one primary action, Publish. At
 * phone width only Back, the name, the chip and Publish stay.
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
  surface,
  onSurface,
  device,
  onDevice,
  lang,
  locales,
  onLang,
  Presence,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onSettings,
  onPublish,
  canPublish,
  onBack,
  compact,
}: {
  academyName: string;
  standing: DraftStanding;
  save: SaveStatus;
  onRetry: () => void;
  surface: PreviewSurface;
  onSurface: (s: PreviewSurface) => void;
  device: Device;
  onDevice: (d: Device) => void;
  lang: SiteLocale;
  locales: readonly SiteLocale[];
  onLang: (l: SiteLocale) => void;
  Presence?: ComponentType;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onSettings: () => void;
  onPublish: () => void;
  canPublish: boolean;
  onBack: () => void;
  /** Phone width: read-only preview and Publish. */
  compact: boolean;
}) {
  const t = useT();
  return (
    <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-separator bg-surface px-3 py-2">
      <Button size="sm" variant="ghost" onPress={onBack}>
        <ArrowLeft aria-hidden className="size-4 rtl:-scale-x-100" />
        {t("console.website.back")}
      </Button>
      <div className="flex min-w-0 items-center gap-2">
        <h1 className="type-body truncate font-semibold">{academyName}</h1>
        {standing.notLive ? (
          <LifecycleChip label={t("console.website.status.notLive")} status="draft" />
        ) : standing.changes > 0 ? (
          <LifecycleChip
            label={t("console.website.status.changes", { count: standing.changes })}
            status="pending"
          />
        ) : (
          <LifecycleChip label={t("console.website.status.live")} status="published" />
        )}
        {compact ? null : <SaveWords save={save} onRetry={onRetry} />}
      </div>

      {compact ? null : (
        <div className="flex flex-wrap items-center gap-2">
          <ViewSegment<PreviewSurface>
            ariaLabel={t("console.website.surface.label")}
            options={(["website", "app", "email", "invoice"] as const).map((id) => ({
              id,
              label: t.dynamic(`console.website.surface.${id}`, id),
            }))}
            value={surface}
            onChange={onSurface}
          />
          {surface === "website" ? (
            <ViewSegment<Device>
              ariaLabel={t("console.website.device.label")}
              options={(["desktop", "tablet", "phone"] as const).map((id) => ({
                id,
                label: t.dynamic(`console.website.device.${id}`, id),
              }))}
              value={device}
              onChange={onDevice}
            />
          ) : null}
          {locales.length > 1 ? (
            <ViewSegment<SiteLocale>
              ariaLabel={t("console.settings.website.language")}
              options={locales.map((id) => ({
                id,
                label: t.dynamic(`console.settings.website.lang.${id}`, id),
              }))}
              value={lang}
              onChange={onLang}
            />
          ) : null}
        </div>
      )}

      <div className="ms-auto flex items-center gap-1">
        {Presence ? <Presence /> : null}
        {compact ? null : (
          <>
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
            <Button size="sm" variant="secondary" onPress={onSettings}>
              <Gear aria-hidden className="size-4" />
              {t("console.website.settings.open")}
            </Button>
          </>
        )}
        <Button isDisabled={!canPublish} size="sm" variant="primary" onPress={onPublish}>
          {t("console.settings.website.publish")}
        </Button>
      </div>
    </header>
  );
}

/** Where the autosave is, in words (never colour alone). */
function SaveWords({ save, onRetry }: { save: SaveStatus; onRetry: () => void }) {
  const t = useT();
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
  return (
    <span
      aria-live="polite"
      className="type-small flex items-center gap-1 text-muted"
      role="status"
    >
      {save.kind === "saving" || save.kind === "connecting" || save.kind === "reconnecting" ? (
        <Spinner aria-hidden size="sm" />
      ) : null}
      <span title={save.kind === "error" ? errorSentence(save.error) : undefined}>{words}</span>
      {save.kind === "error" && !save.noRetry ? (
        <Button size="sm" variant="ghost" onPress={onRetry}>
          {t("console.website.save.retry")}
        </Button>
      ) : null}
    </span>
  );
}
