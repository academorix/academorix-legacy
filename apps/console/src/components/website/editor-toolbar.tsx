import type { SiteLocale, SitePageV2 } from "@academorix/domain";
import {
  ArrowUturnCcwLeft,
  ArrowUturnCwRight,
  Display,
  File,
  Gear,
  House,
  Smartphone,
} from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import type { ReactNode, SVGProps } from "react";

import {
  ToolbarPicker,
  WorkSurfaceToolbar,
  type FilterOption,
} from "@/components/platform/work-surface";
import { useT } from "@/components/i18n/i18n";

import { EditorSegment } from "./editor-bits";
import { LanguageSwitch } from "./language-switch";
import { PublishAction, type PublishGoing } from "./top-bar";
import { SECTION_FILTERS, type SectionFilter } from "./editor-filter";
import { isHome, type Device, type PreviewSurface } from "./website-model";

/*
 * The Website editor's toolbar: the shared work-surface toolbar (platform/work-surface, rule W4)
 * with the editor's pieces in its slots: the page picker, Undo and Redo with where the draft
 * stands (the editor has no bar of its own: the console's top bar carries the breadcrumb and the
 * views), the width switch, the content language, Settings, the More menu and Publish as the one
 * primary action. At phone width there is no width switch, no Undo or Redo and no status (the
 * editor shows the status in a strip under the toolbar).
 */

/** A tablet drawn from the phone glyph, turned on its side. */
function TabletIcon(props: SVGProps<SVGSVGElement>) {
  return <Smartphone {...props} className={`${props.className ?? ""} rotate-90`} />;
}

const DEVICES = ["phone", "tablet", "desktop"] as const satisfies readonly Device[];
const DEVICE_ICON = { phone: Smartphone, tablet: TabletIcon, desktop: Display } as const;

export function EditorToolbar({
  compact,
  startShown,
  onToggleStart,
  endShown,
  onToggleEnd,
  pages,
  pageId,
  pageName,
  onPickPage,
  filters,
  onFilters,
  surface,
  device,
  onDevice,
  locales,
  lang,
  onLang,
  more,
  publish,
  history,
  status,
  onSettings,
}: {
  /** Phone width: no width switch. */
  compact: boolean;
  startShown: boolean;
  onToggleStart: () => void;
  endShown: boolean;
  onToggleEnd: () => void;
  pages: readonly SitePageV2[];
  pageId: string;
  pageName: (p: SitePageV2) => string;
  onPickPage: (id: string) => void;
  filters: ReadonlySet<SectionFilter>;
  onFilters: (next: Set<SectionFilter>) => void;
  /** The website is what the width and the page picker are about; the samples are one size. */
  surface: PreviewSurface;
  device: Device;
  onDevice: (d: Device) => void;
  locales: readonly SiteLocale[];
  lang: SiteLocale;
  onLang: (l: SiteLocale) => void;
  /** The More menu's items (history, words, policies); nothing renders without any. */
  more: readonly { id: string; label: string; onAction: () => void }[];
  /** Publish, as the one primary action. */
  publish?: { canPublish: boolean; going?: PublishGoing; onPublish: () => void };
  /** Undo and Redo (shown beside the picker; absent at phone width). */
  history?: { canUndo: boolean; canRedo: boolean; onUndo: () => void; onRedo: () => void };
  /** Where the draft stands and who else is here (shown from a roomy toolbar). */
  status?: ReactNode;
  /** Opens the site's settings. */
  onSettings: () => void;
}) {
  const t = useT();
  const website = surface === "website";
  const current = pages.find((p) => p.id === pageId) ?? pages[0] ?? null;
  const filterWords: Record<SectionFilter, string> = {
    hidden: t("console.website.filter.hidden"),
    live: t("console.website.filter.live"),
    ai: t("console.website.filter.ai"),
  };
  const filterOptions: FilterOption<SectionFilter>[] = SECTION_FILTERS.map((id) => ({
    id,
    label: filterWords[id],
  }));
  return (
    <WorkSurfaceToolbar<SectionFilter>
      end={{
        shown: endShown,
        onToggle: onToggleEnd,
        label: endShown
          ? t("console.website.toolbar.endHide")
          : t("console.website.toolbar.endShow"),
      }}
      filter={
        website
          ? {
              options: filterOptions,
              checked: filters,
              onChange: onFilters,
              label: t("console.website.toolbar.filter"),
              countLabel: (count) => t("console.website.toolbar.filterCount", { count }),
              menuLabel: t("console.website.filter.title"),
            }
          : undefined
      }
      label={t("console.website.toolbar.label")}
      mode={
        <>
          {website && !compact ? (
            <EditorSegment<Device>
              ariaLabel={t("console.website.device.label")}
              options={DEVICES.map((id) => ({
                id,
                icon: DEVICE_ICON[id],
                label: null,
                textValue: t.dynamic(`console.website.device.${id}`, id),
              }))}
              value={device}
              onChange={onDevice}
            />
          ) : null}
          {locales.length > 1 ? (
            <LanguageSwitch
              asMenu
              ariaLabel={t("console.settings.website.language")}
              className="h-8"
              locales={locales}
              value={lang}
              onChange={(l) => onLang(l as SiteLocale)}
            />
          ) : null}
          <Button
            isIconOnly
            aria-label={t("console.website.settings.open")}
            size="sm"
            variant="ghost"
            onPress={onSettings}
          >
            <Gear aria-hidden className="size-4" />
          </Button>
        </>
      }
      more={{ label: t("console.website.toolbar.more"), items: more }}
      scope={
        history ? (
          <>
            <Button
              isIconOnly
              aria-keyshortcuts="Meta+Z"
              aria-label={t("console.website.undo")}
              isDisabled={!history.canUndo}
              size="sm"
              variant="ghost"
              onPress={history.onUndo}
            >
              <ArrowUturnCcwLeft aria-hidden className="size-4 rtl:-scale-x-100" />
            </Button>
            <Button
              isIconOnly
              aria-keyshortcuts="Meta+Shift+Z"
              aria-label={t("console.website.redo")}
              isDisabled={!history.canRedo}
              size="sm"
              variant="ghost"
              onPress={history.onRedo}
            >
              <ArrowUturnCwRight aria-hidden className="size-4 rtl:-scale-x-100" />
            </Button>
            {status}
          </>
        ) : null
      }
      picker={
        website && current ? (
          <ToolbarPicker
            icon={isHome(current) ? House : File}
            label={t("console.website.toolbar.page", { page: pageName(current) })}
            menuLabel={t("console.website.toolbar.pages")}
            options={pages.map((p) => ({ id: p.id, label: pageName(p), hint: p.path }))}
            value={current.id}
            onPick={onPickPage}
          />
        ) : null
      }
      primary={
        publish ? (
          <PublishAction
            canPublish={publish.canPublish}
            going={publish.going}
            onPublish={publish.onPublish}
          />
        ) : null
      }
      start={{
        shown: startShown,
        onToggle: onToggleStart,
        label: startShown
          ? t("console.website.toolbar.startHide")
          : t("console.website.toolbar.startShow"),
      }}
      testId="website-toolbar"
    />
  );
}
