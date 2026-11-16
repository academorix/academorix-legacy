import {
  SITE_LIMITS,
  type SiteDocumentV2,
  type SiteLocale,
  type SitePageV2,
} from "@academorix/domain";
import { Ellipsis, EyeSlash, File, House, Lock, Plus } from "@gravity-ui/icons";
import { Button, Dropdown, Label, Separator } from "@heroui/react";
import { clsx } from "clsx";
import type { ComponentType, ReactNode } from "react";

import { StatusChip } from "@/components/platform";
import { Pressable } from "@/components/platform/pressable";
import { useT } from "@/lib/i18n";

import { filterSections, type SectionFilter } from "./editor-filter";
import { FrameRow, ROW, ROW_ON, RowMark, SectionList, type SectionAction } from "./section-list";
import { isHome } from "./website-model";

/*
 * The Pages tab (canvas EditorMain; ui.md §5d): "Pages · 9" with Add page, one row per page (its
 * name, its address, "Hidden" when hidden, and its ••• menu: rename, move, hide, remove; the home
 * page stays), then "Sections of Home · 8 of 20": the page from top to bottom, the header as a
 * fixed row, its sections, the footer as a fixed row, and "Add section" under the list. The
 * announcement bar is added from the section library and edited from the header's settings.
 */

export type FramePart = "announcement" | "header" | "footer";

export type Selection =
  | { type: "section"; id: string }
  | { type: "page"; id: string }
  | { type: "frame"; part: FramePart }
  | null;

export type PageAction = "rename" | "up" | "down" | "hide" | "show" | "remove";

/** A page row's button: name at the start, address at the end (written out, never merged with the
 *  section rows' column layout, whose `justify-center` would win over `justify-between`). */
const PAGE_PRESS =
  "flex min-h-7 min-w-0 flex-1 flex-row items-center justify-between gap-2 rounded-control px-1 text-start";

export function PagesTab({
  doc,
  lang,
  pageId,
  selection,
  onOpenPage,
  onSelect,
  onPageAction,
  onAddPage,
  onSectionAction,
  onReorder,
  onAddSection,
  Marker,
  filters,
  aiSections,
  onClearFilters,
}: {
  doc: SiteDocumentV2;
  lang: SiteLocale;
  pageId: string;
  selection: Selection;
  onOpenPage: (id: string) => void;
  onSelect: (s: Selection) => void;
  onPageAction: (id: string, a: PageAction) => void;
  onAddPage: () => void;
  onSectionAction: (id: string, a: SectionAction) => void;
  onReorder: (id: string, overId: string) => void;
  onAddSection: () => void;
  Marker?: ComponentType<{ sectionId: string }>;
  /** The toolbar's Filter menu: what the section list is narrowed to (none: every section). */
  filters?: ReadonlySet<SectionFilter>;
  /** Sections still showing an unapproved AI draft (one of the filters). */
  aiSections?: ReadonlySet<string>;
  onClearFilters?: () => void;
}) {
  const t = useT();
  const page = doc.pages.find((p) => p.id === pageId) ?? doc.pages[0];
  const narrowed =
    page && filters && filters.size > 0
      ? { ...page, sections: filterSections(page.sections, filters, aiSections ?? new Set()) }
      : page;
  const pageName = (p: SitePageV2) => p.title[lang] || p.title[doc.defaultLocale] || p.path;
  const isFrame = (part: FramePart) => selection?.type === "frame" && selection.part === part;
  const button = doc.header.button?.label[lang] || doc.header.button?.label[doc.defaultLocale];
  const headerSummary = button
    ? t("console.website.frame.headerSummaryButton", {
        count: doc.header.links.length,
        button,
      })
    : t("console.website.frame.headerSummary", { count: doc.header.links.length });

  return (
    <div className="flex flex-col gap-3">
      <section aria-labelledby="website-pages" className="flex flex-col gap-1">
        <SubHead
          action={
            <Button
              isIconOnly
              aria-label={t("console.settings.website.addPage")}
              className="size-7 min-w-7"
              isDisabled={doc.pages.length >= SITE_LIMITS.pages}
              size="sm"
              variant="ghost"
              onPress={onAddPage}
            >
              <Plus aria-hidden className="size-4" />
            </Button>
          }
          id="website-pages"
          title={t("console.website.pagesCount", { count: doc.pages.length })}
        />
        <ul aria-labelledby="website-pages" className="-mx-1.5 flex flex-col gap-1 p-1.5">
          {doc.pages.map((p, i) => (
            <PageRow
              key={p.id}
              count={doc.pages.length}
              index={i}
              isOpen={p.id === page?.id}
              name={pageName(p)}
              page={p}
              onAction={(a) => onPageAction(p.id, a)}
              onOpen={() => onOpenPage(p.id)}
            />
          ))}
        </ul>
      </section>

      {page ? (
        <section aria-labelledby="website-sections" className="flex flex-col gap-1">
          <SubHead
            action={
              <span className="type-caption font-medium! text-muted">
                {t("console.website.sectionsCount", {
                  count: page.sections.length,
                  max: SITE_LIMITS.sectionsPerPage,
                })}
              </span>
            }
            id="website-sections"
            title={t("console.website.sectionsOf", { page: pageName(page) })}
          />
          <SectionList
            Marker={Marker}
            bottom={
              <FrameRow
                icon={<Lock aria-hidden className="size-4" />}
                isSelected={isFrame("footer")}
                label={t("console.website.frame.footer")}
                summary={t("console.website.frame.footerSummary")}
                onPress={() => onSelect({ type: "frame", part: "footer" })}
              />
            }
            lang={lang}
            page={narrowed ?? page}
            selectedId={selection?.type === "section" ? selection.id : null}
            top={
              <FrameRow
                icon={<Lock aria-hidden className="size-4" />}
                isSelected={isFrame("header") || isFrame("announcement")}
                label={t("console.website.frame.header")}
                summary={headerSummary}
                onPress={() => onSelect({ type: "frame", part: "header" })}
              />
            }
            onAction={onSectionAction}
            onReorder={onReorder}
            onSelect={(id) => onSelect({ type: "section", id })}
          />
          {narrowed && narrowed.sections.length !== page.sections.length ? (
            <p
              className="type-caption flex flex-wrap items-center gap-x-2 text-muted"
              role="status"
            >
              {t.dynamic("console.website.filter.showing", "Sections shown: {shown} of {total}", {
                shown: narrowed.sections.length,
                total: page.sections.length,
              })}
              <Button size="sm" variant="ghost" onPress={onClearFilters}>
                {t.dynamic("console.website.filter.clear", "Clear filter")}
              </Button>
            </p>
          ) : null}
          <Button
            fullWidth
            isDisabled={page.sections.length >= SITE_LIMITS.sectionsPerPage}
            size="sm"
            variant="outline"
            onPress={onAddSection}
          >
            <Plus aria-hidden className="size-4" />
            {t("console.settings.website.addSection")}
          </Button>
        </section>
      ) : null}
    </div>
  );
}

/** A list's head: the label in small capitals and what sits on its end (a button, a count). */
function SubHead({ id, title, action }: { id: string; title: string; action: ReactNode }) {
  return (
    <div className="flex min-h-7 items-center justify-between gap-2">
      <h2
        className="type-caption font-semibold! tracking-[0.06em] text-muted uppercase rtl:tracking-normal"
        id={id}
      >
        {title}
      </h2>
      {action}
    </div>
  );
}

function PageRow({
  page,
  name,
  index,
  count,
  isOpen,
  onOpen,
  onAction,
}: {
  page: SitePageV2;
  name: string;
  index: number;
  count: number;
  isOpen: boolean;
  onOpen: () => void;
  onAction: (a: PageAction) => void;
}) {
  const t = useT();
  const home = isHome(page);
  const actions: PageAction[] = [
    "rename",
    ...(index > 0 ? (["up"] as const) : []),
    ...(index < count - 1 ? (["down"] as const) : []),
    ...(home ? [] : ([page.hidden ? "show" : "hide"] as const)),
  ];
  const label = (a: PageAction) => t.dynamic(`console.website.pageAction.${a}`, a);
  const Icon = home ? House : File;
  return (
    <li className={clsx(ROW, "min-h-8 py-0.5 ps-2", isOpen && ROW_ON)}>
      {isOpen ? <RowMark /> : null}
      <Icon aria-hidden className="size-4 shrink-0 text-muted" />
      <Pressable
        aria-current={isOpen ? "page" : undefined}
        className={PAGE_PRESS}
        isSelected={isOpen}
        onPress={onOpen}
      >
        <span
          className={clsx(
            "truncate type-small leading-tight font-semibold!",
            page.hidden && "opacity-60",
          )}
        >
          {name}
        </span>
        <span className="shrink-0 font-mono! type-caption text-muted" dir="ltr">
          {page.path}
        </span>
      </Pressable>
      {page.hidden ? (
        <StatusChip icon={EyeSlash} label={t("console.website.hidden")} tone="default" />
      ) : null}
      <Dropdown>
        <Button
          isIconOnly
          aria-label={t("console.website.pageActionsFor", { name })}
          className="size-7 min-w-7 shrink-0"
          size="sm"
          variant="ghost"
        >
          <Ellipsis aria-hidden className="size-4" />
        </Button>
        <Dropdown.Popover className="min-w-[200px]" placement="bottom end">
          <Dropdown.Menu
            aria-label={t("console.website.pageActionsFor", { name })}
            onAction={(key) => onAction(String(key) as PageAction)}
          >
            <Dropdown.Section>
              {actions.map((a) => (
                <Dropdown.Item key={a} id={a} textValue={label(a)}>
                  <Label>{label(a)}</Label>
                </Dropdown.Item>
              ))}
            </Dropdown.Section>
            {home ? null : <Separator />}
            {home ? null : (
              <Dropdown.Section>
                <Dropdown.Item id="remove" textValue={label("remove")} variant="danger">
                  <Label>{label("remove")}</Label>
                </Dropdown.Item>
              </Dropdown.Section>
            )}
          </Dropdown.Menu>
        </Dropdown.Popover>
      </Dropdown>
    </li>
  );
}
