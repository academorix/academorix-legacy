import {
  SITE_LIMITS,
  SITE_POLICY_KINDS,
  SITE_POLICY_PATHS,
  type SiteDocumentV2,
  type SitePolicyKind,
  type SiteLocale,
  type SitePageV2,
} from "@academorix/domain";
import { Ellipsis, EyeSlash, LayoutFooter, LayoutHeader, Megaphone, Plus } from "@gravity-ui/icons";
import { Button, Dropdown, Label, Separator } from "@heroui/react";
import { clsx } from "clsx";
import type { ComponentType, ReactNode } from "react";

import { StatusChip } from "@/components/platform";
import { useT } from "@/lib/i18n";

import { SectionList, type SectionAction } from "./section-list";
import { isHome } from "./website-model";

/*
 * The Pages tab (plan §3): the site's pages (add, rename, reorder, hide, remove; the home page
 * stays), then the page being edited from top to bottom: the announcement bar and the header
 * (every page shows them), its sections, "+ Add section", and the footer.
 */

export type FramePart = "announcement" | "header" | "footer";

export type Selection =
  | { type: "section"; id: string }
  | { type: "page"; id: string }
  | { type: "frame"; part: FramePart }
  | null;

export type PageAction = "rename" | "up" | "down" | "hide" | "show" | "remove";

export function PagesTab({
  doc,
  lang,
  pageId,
  selection,
  onOpenPage,
  onSelect,
  onPageAction,
  onAddPage,
  onAddPolicy,
  onSectionAction,
  onReorder,
  onAddSection,
  Marker,
}: {
  doc: SiteDocumentV2;
  lang: SiteLocale;
  pageId: string;
  selection: Selection;
  onOpenPage: (id: string) => void;
  onSelect: (s: Selection) => void;
  onPageAction: (id: string, a: PageAction) => void;
  onAddPage: () => void;
  onAddPolicy: (kind: SitePolicyKind) => void;
  onSectionAction: (id: string, a: SectionAction) => void;
  onReorder: (id: string, overId: string) => void;
  onAddSection: () => void;
  Marker?: ComponentType<{ sectionId: string }>;
}) {
  const t = useT();
  const page = doc.pages.find((p) => p.id === pageId) ?? doc.pages[0];
  const pageName = (p: SitePageV2) => p.title[lang] || p.title[doc.defaultLocale] || p.path;
  const full = doc.pages.length >= SITE_LIMITS.pages;
  const havePolicy = SITE_POLICY_KINDS.filter((k) =>
    doc.pages.some((p) => p.path === SITE_POLICY_PATHS[k]),
  );
  return (
    <div className="grid gap-5">
      <section aria-labelledby="website-pages" className="grid gap-2">
        <div className="flex items-center gap-2">
          <h3 className="type-small min-w-0 flex-1 font-semibold" id="website-pages">
            {t("console.settings.website.pages")}
          </h3>
          <Button isDisabled={full} size="sm" variant="ghost" onPress={onAddPage}>
            <Plus aria-hidden />
            {t("console.settings.website.addPage")}
          </Button>
          <Dropdown>
            <Button
              isDisabled={full || havePolicy.length === SITE_POLICY_KINDS.length}
              size="sm"
              variant="ghost"
            >
              <Plus aria-hidden />
              {t("console.settings.website.addPolicy")}
            </Button>
            <Dropdown.Popover placement="bottom end">
              <Dropdown.Menu
                aria-label={t("console.settings.website.addPolicy")}
                disabledKeys={havePolicy}
                onAction={(k) => onAddPolicy(k as SitePolicyKind)}
              >
                {SITE_POLICY_KINDS.map((k) => (
                  <Dropdown.Item
                    key={k}
                    id={k}
                    textValue={t.dynamic(`console.settings.website.policy.${k}`, k)}
                  >
                    {t.dynamic(`console.settings.website.policy.${k}`, k)}
                  </Dropdown.Item>
                ))}
              </Dropdown.Menu>
            </Dropdown.Popover>
          </Dropdown>
        </div>
        <ul className="grid gap-1">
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
        <section aria-labelledby="website-sections" className="grid gap-2">
          <h3 className="type-small font-semibold" id="website-sections">
            {t("console.website.onThisPage", { page: pageName(page) })}
          </h3>
          <FrameRow
            icon={<Megaphone aria-hidden className="size-4" />}
            isSelected={selection?.type === "frame" && selection.part === "announcement"}
            label={t("console.website.frame.announcement")}
            note={doc.announcement ? null : t("console.website.frame.off")}
            onPress={() => onSelect({ type: "frame", part: "announcement" })}
          />
          <FrameRow
            icon={<LayoutHeader aria-hidden className="size-4" />}
            isSelected={selection?.type === "frame" && selection.part === "header"}
            label={t("console.website.frame.header")}
            onPress={() => onSelect({ type: "frame", part: "header" })}
          />
          <SectionList
            Marker={Marker}
            lang={lang}
            page={page}
            selectedId={selection?.type === "section" ? selection.id : null}
            onAction={onSectionAction}
            onReorder={onReorder}
            onSelect={(id) => onSelect({ type: "section", id })}
          />
          <Button
            className="justify-self-start"
            isDisabled={page.sections.length >= SITE_LIMITS.sectionsPerPage}
            size="sm"
            variant="secondary"
            onPress={onAddSection}
          >
            <Plus aria-hidden />
            {t("console.settings.website.addSection")}
          </Button>
          <FrameRow
            icon={<LayoutFooter aria-hidden className="size-4" />}
            isSelected={selection?.type === "frame" && selection.part === "footer"}
            label={t("console.website.frame.footer")}
            onPress={() => onSelect({ type: "frame", part: "footer" })}
          />
        </section>
      ) : null}
    </div>
  );
}

/** A fixed row above or below the sections (no handle: the frame doesn't move). */
function FrameRow({
  icon,
  label,
  note,
  isSelected,
  onPress,
}: {
  icon: ReactNode;
  label: string;
  note?: string | null;
  isSelected: boolean;
  onPress: () => void;
}) {
  return (
    <button
      aria-current={isSelected ? "true" : undefined}
      className={clsx(
        "flex min-h-10 items-center gap-2 rounded-control border bg-surface-secondary px-2 text-start outline-none hover:bg-default focus-visible:ring-2 focus-visible:ring-focus",
        isSelected ? "border-mark" : "border-transparent",
      )}
      type="button"
      onClick={onPress}
    >
      <span className="text-muted">{icon}</span>
      <span className="type-small min-w-0 flex-1 truncate font-medium">{label}</span>
      {note ? <span className="type-small text-muted">{note}</span> : null}
    </button>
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
  return (
    <li
      className={clsx(
        "flex items-center gap-1 rounded-surface border bg-surface pe-1",
        isOpen ? "border-mark" : "border-transparent",
      )}
    >
      <button
        aria-current={isOpen ? "page" : undefined}
        className="flex min-h-10 min-w-0 flex-1 flex-col items-start justify-center rounded-control px-2 text-start outline-none hover:bg-surface-secondary focus-visible:ring-2 focus-visible:ring-focus"
        type="button"
        onClick={onOpen}
      >
        <span className="type-small w-full truncate font-medium">{name}</span>
        <span className="type-small w-full truncate text-muted" dir="ltr">
          {page.path}
        </span>
      </button>
      {home ? (
        <span className="type-small text-muted">{t("console.website.page.home")}</span>
      ) : null}
      {page.hidden ? (
        <StatusChip icon={EyeSlash} label={t("console.website.hidden")} tone="default" />
      ) : null}
      <Dropdown>
        <Button
          isIconOnly
          aria-label={t("console.website.pageActionsFor", { name })}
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
