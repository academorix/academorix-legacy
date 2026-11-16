import type { SiteLocale, SitePageV2 } from "@academorix/domain";
import {
  ChevronDown,
  Display,
  Ellipsis,
  File,
  Funnel,
  House,
  LayoutSideContentLeft,
  LayoutSideContentRight,
  Smartphone,
} from "@gravity-ui/icons";
import { Button, Dropdown, Label } from "@heroui/react";
import { clsx } from "clsx";
import type { ReactNode, SVGProps } from "react";

import { useT } from "@/lib/i18n";

import { EditorSegment } from "./editor-bits";
import { LanguageSwitch } from "./language-switch";
import { PublishAction, type PublishGoing } from "./top-bar";
import { SECTION_FILTERS, type SectionFilter } from "./editor-filter";
import { isHome, type Device, type PreviewSurface } from "./website-model";

/*
 * The work-surface toolbar (owner rule of 16 Nov, W4): ONE 48 px row at the top of the canvas
 * column, between the two docked panels. In order: the pages and sections toggle (an icon button,
 * never the lime primary), the page picker, ONE Filter menu with a count (never a row of chips),
 * the mode switch (preview width, content language), a More menu, at most one primary action
 * (Publish, lime) and the settings toggle at the very end. Elements that do not fit hide their
 * words first (the icon and its accessible name stay); the row never wraps and never scrolls.
 * At phone width there is no width switch and Publish stays in the top bar.
 */

/** A tablet drawn from the phone glyph, turned on its side. */
function TabletIcon(props: SVGProps<SVGSVGElement>) {
  return <Smartphone {...props} className={`${props.className ?? ""} rotate-90`} />;
}

const DEVICES = ["phone", "tablet", "desktop"] as const satisfies readonly Device[];
const DEVICE_ICON = { phone: Smartphone, tablet: TabletIcon, desktop: Display } as const;

/** The pressed look of a panel toggle: the accent tint (never the lime primary). */
const TOGGLE = "aria-pressed:bg-accent-soft aria-pressed:text-accent-soft-foreground";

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
}: {
  /** Phone width: no width switch; Publish is in the top bar. */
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
  /** Publish, as the primary action (absent at phone width). */
  publish?: { canPublish: boolean; going?: PublishGoing; onPublish: () => void };
}) {
  const t = useT();
  const website = surface === "website";
  const current = pages.find((p) => p.id === pageId) ?? pages[0] ?? null;
  const startLabel = startShown
    ? t.dynamic("console.website.toolbar.startHide", "Hide pages and sections")
    : t.dynamic("console.website.toolbar.startShow", "Show pages and sections");
  const endLabel = endShown
    ? t.dynamic("console.website.toolbar.endHide", "Hide settings")
    : t.dynamic("console.website.toolbar.endShow", "Show settings");
  return (
    <div
      aria-label={t.dynamic("console.website.toolbar.label", "Editor toolbar")}
      className="@container flex h-12 shrink-0 items-center gap-2 border-b border-separator bg-surface px-2"
      data-testid="website-toolbar"
      role="toolbar"
    >
      <Button
        isIconOnly
        aria-label={startLabel}
        aria-pressed={startShown}
        className={TOGGLE}
        size="sm"
        variant="ghost"
        onPress={onToggleStart}
      >
        <LayoutSideContentLeft aria-hidden className="size-4 rtl:-scale-x-100" />
      </Button>

      {website && current ? (
        <Dropdown>
          <Button
            aria-label={t.dynamic("console.website.toolbar.page", "Page: {page}", {
              page: pageName(current),
            })}
            className="min-w-0 max-w-[240px] shrink justify-start gap-2"
            size="sm"
            variant="secondary"
          >
            {isHome(current) ? (
              <House aria-hidden className="size-4 shrink-0 text-muted" />
            ) : (
              <File aria-hidden className="size-4 shrink-0 text-muted" />
            )}
            <span className="min-w-0 truncate">{pageName(current)}</span>
            <ChevronDown aria-hidden className="ms-auto size-4 shrink-0 text-muted" />
          </Button>
          <Dropdown.Popover className="max-h-80 min-w-[240px]" offset={8} placement="bottom start">
            <Dropdown.Menu
              aria-label={t.dynamic("console.website.toolbar.pages", "Pages")}
              selectedKeys={new Set([current.id])}
              selectionMode="single"
              onAction={(key) => onPickPage(String(key))}
            >
              {pages.map((p) => (
                <Dropdown.Item key={p.id} id={p.id} textValue={pageName(p)}>
                  <Label>{pageName(p)}</Label>
                  <span className="type-caption ms-auto font-mono! text-muted" dir="ltr">
                    {p.path}
                  </span>
                  <Dropdown.ItemIndicator />
                </Dropdown.Item>
              ))}
            </Dropdown.Menu>
          </Dropdown.Popover>
        </Dropdown>
      ) : null}

      <span className="min-w-0 flex-1" />

      {website ? <FilterMenu filters={filters} onChange={onFilters} /> : null}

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

      {more.length > 0 ? <MoreMenu items={more} /> : null}

      {publish ? (
        <PublishAction
          canPublish={publish.canPublish}
          going={publish.going}
          onPublish={publish.onPublish}
        />
      ) : null}

      <Button
        isIconOnly
        aria-label={endLabel}
        aria-pressed={endShown}
        className={TOGGLE}
        size="sm"
        variant="ghost"
        onPress={onToggleEnd}
      >
        <LayoutSideContentRight aria-hidden className="size-4 rtl:-scale-x-100" />
      </Button>
    </div>
  );
}

/**
 * ONE Filter menu: it narrows the section list. Checked items add up (a section is shown when it
 * matches any of them) and the button carries how many are on, in words for screen readers.
 */
function FilterMenu({
  filters,
  onChange,
}: {
  filters: ReadonlySet<SectionFilter>;
  onChange: (next: Set<SectionFilter>) => void;
}) {
  const t = useT();
  const count = filters.size;
  const words: Record<SectionFilter, string> = {
    hidden: t.dynamic("console.website.filter.hidden", "Hidden sections"),
    live: t.dynamic("console.website.filter.live", "Sections from your academy"),
    ai: t.dynamic("console.website.filter.ai", "AI drafts"),
  };
  const name = t.dynamic("console.website.toolbar.filter", "Filter");
  return (
    <Dropdown>
      <Button
        aria-label={
          count
            ? t.dynamic("console.website.toolbar.filterCount", "Filter, {count} on", { count })
            : name
        }
        className="shrink-0"
        size="sm"
        variant="secondary"
      >
        <Funnel aria-hidden className="size-4" />
        <span className="@max-[44rem]:hidden">{name}</span>
        {count ? (
          <span className="type-caption ms-0.5 rounded-control bg-accent px-1.5 leading-4 font-semibold! text-accent-foreground tabular-nums">
            {count}
          </span>
        ) : null}
      </Button>
      <Dropdown.Popover className="min-w-[240px]" offset={8} placement="bottom end">
        <Dropdown.Menu
          aria-label={t.dynamic("console.website.filter.title", "Show only")}
          selectedKeys={new Set<string>(filters)}
          selectionMode="multiple"
          onSelectionChange={(keys) => {
            if (keys === "all") return;
            onChange(new Set(Array.from(keys).map(String) as SectionFilter[]));
          }}
        >
          {SECTION_FILTERS.map((id) => (
            <Dropdown.Item key={id} id={id} textValue={words[id]}>
              <Label>{words[id]}</Label>
              <Dropdown.ItemIndicator />
            </Dropdown.Item>
          ))}
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  );
}

function MoreMenu({
  items,
}: {
  items: readonly { id: string; label: string; onAction: () => void }[];
}) {
  const t = useT();
  const label = t.dynamic("console.website.toolbar.more", "More");
  return (
    <Dropdown>
      <Button isIconOnly aria-label={label} size="sm" variant="ghost">
        <Ellipsis aria-hidden className="size-4" />
      </Button>
      <Dropdown.Popover className="min-w-[220px]" offset={8} placement="bottom end">
        <Dropdown.Menu
          aria-label={label}
          onAction={(key) => items.find((i) => i.id === String(key))?.onAction()}
        >
          {items.map((i) => (
            <Dropdown.Item key={i.id} id={i.id} textValue={i.label}>
              <Label>{i.label}</Label>
            </Dropdown.Item>
          ))}
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  );
}

/** The sidebar's head: what it lists and how many (W2: the count moves here). */
export function PanelHead({
  title,
  count,
  action,
}: {
  title: string;
  count?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className={clsx("flex h-12 shrink-0 items-center gap-2 border-b border-separator px-4")}>
      <h2 className="type-small min-w-0 truncate font-semibold!">{title}</h2>
      {count ? <span className="type-caption shrink-0 text-muted">{count}</span> : null}
      <span className="min-w-0 flex-1" />
      {action}
    </div>
  );
}
