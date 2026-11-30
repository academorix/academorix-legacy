import {
  ArrowRotateLeft,
  Bars,
  Ellipsis,
  ChevronLeft,
  ChevronRight,
  FloppyDisk,
  Pencil,
  Plus,
  TrashBin,
  TriangleExclamation,
  Xmark,
} from "@gravity-ui/icons";
import {
  Button,
  Dropdown,
  Header,
  Input,
  Label,
  ListBox,
  Popover,
  ScrollShadow,
  SearchField,
  Tag,
  TagGroup,
  TextField,
} from "@heroui/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { ContextMenu, type ContextMenuAction, type ContextMenuSpec } from "@/components/platform";
import { useT } from "@/components/i18n/i18n";

export interface ViewTab {
  id: string;
  label: string;
  /** A personal view: can be updated, renamed and deleted. */
  personal?: boolean;
  /** The view's live count (the rows it holds). Absent: the chip shows no number. */
  count?: number | null;
  /**
   * One short warning the view carries, after a divider: an icon and a few words, never colour
   * alone ("3 more than last month", "AED 775.00 overdue").
   */
  note?: { text: string; tone: "warning" | "danger" };
}

/** From this many views the strip ends with "All views", a searchable list. */
const ALL_VIEWS_FROM = 9;

/**
 * Saved views as one strip of chips (R1-12): each chip is a view with its live count and, when it
 * has one, a short warning. The first chip is every row, then the person's own views. The strip
 * scrolls sideways with a fade and an arrow at each cut edge (it starts at the right in Arabic),
 * and from nine views ends with "All views". When what is on screen no longer matches the chip, a
 * "Changed" button says so in words and offers Update view, Back to the view, or Save as a new
 * view; "New view" saves too. The chip's own menu (right-click, long-press or the menu key)
 * updates, resets, renames and deletes. The list owns the state and the address (`?view=`); this
 * only draws and reports.
 */
export function ViewTabs({
  tabs,
  activeId,
  changed,
  canSave,
  onApply,
  onSave,
  onUpdate,
  onReset,
  onDelete,
  onRename,
}: {
  tabs: readonly ViewTab[];
  activeId: string;
  changed: boolean;
  /** Is there anything to save as a view (something differs from the first tab)? */
  canSave: boolean;
  onApply: (id: string) => void;
  onSave: (name: string) => void;
  onUpdate: () => void;
  onReset: () => void;
  onDelete?: (id: string) => void;
  /** Rename a personal view; absent = the chip menu has no Rename. */
  onRename?: (id: string, name: string) => void;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [renaming, setRenaming] = useState<ViewTab | null>(null);
  const active = tabs.find((x) => x.id === activeId);
  const strip = useRef<HTMLDivElement>(null);

  /** What a chip can do now: its right-click menu and the visible "•••" menu share this list. */
  const actionsFor = useCallback(
    (view: ViewTab): ContextMenuAction[] => {
      const isActive = view.id === activeId;
      const actions: ContextMenuAction[] = [];
      if (isActive && changed && view.personal)
        actions.push({
          id: "update",
          label: t("console.list.updateView", { view: view.label }),
          icon: <FloppyDisk aria-hidden className="size-4" />,
        });
      if (isActive && changed)
        actions.push({
          id: "reset",
          label: t("console.list.resetView", { view: view.label }),
          icon: <ArrowRotateLeft aria-hidden className="size-4 rtl:-scale-x-100" />,
        });
      if (view.personal && onRename)
        actions.push({
          id: "rename",
          label: t("console.list.renameView"),
          icon: <Pencil aria-hidden className="size-4" />,
        });
      if (view.personal && onDelete)
        actions.push({
          id: "delete",
          label: t("console.table.deleteView", { view: view.label }),
          icon: <TrashBin aria-hidden className="size-4" />,
          tone: "danger",
        });
      return actions;
    },
    [activeId, changed, onRename, onDelete, t],
  );
  const run = useCallback(
    (view: ViewTab, key: string) => {
      if (key === "update") onUpdate();
      else if (key === "reset") onReset();
      else if (key === "rename") setRenaming(view);
      else if (key === "delete") onDelete?.(view.id);
    },
    [onUpdate, onReset, onDelete],
  );

  /** The chip's menu (right-click, long-press, the menu key on a focused chip). */
  const getMenu = useCallback(
    (el: Element): ContextMenuSpec | null => {
      // The id sits on the chip itself, so the chip's padding and the menu key both find it.
      const id = el.closest("[data-view-id]")?.getAttribute("data-view-id");
      const view = tabs.find((x) => x.id === id);
      if (!view) return null;
      const actions = actionsFor(view);
      if (!actions.length) return null;
      return {
        label: t("console.list.viewMenu", { view: view.label }),
        actions,
        onAction: (key) => run(view, key),
      };
    },
    [tabs, actionsFor, run, t],
  );
  const activeActions = active?.personal
    ? actionsFor(active).filter((a) => a.id === "rename" || a.id === "delete")
    : [];

  return (
    <div className="flex min-w-0 flex-1 items-center gap-2">
      <ContextMenu className="min-w-0 flex-1" getMenu={getMenu}>
        <ViewStrip activeId={activeId} anchorRef={strip} tabs={tabs} onApply={onApply} />
      </ContextMenu>
      {active && activeActions.length ? (
        <Dropdown>
          <Button
            isIconOnly
            aria-label={t("console.list.viewMenu", { view: active.label })}
            size="sm"
            variant="ghost"
          >
            <Ellipsis aria-hidden className="size-4" />
          </Button>
          <Dropdown.Popover className="min-w-[220px]" placement="bottom start">
            <Dropdown.Menu
              aria-label={t("console.list.viewMenu", { view: active.label })}
              onAction={(key) => run(active, String(key))}
            >
              {activeActions.map((a) => (
                <Dropdown.Item
                  key={a.id}
                  id={a.id}
                  textValue={a.label}
                  variant={a.tone === "danger" ? "danger" : undefined}
                >
                  {a.icon}
                  <Label>{a.label}</Label>
                </Dropdown.Item>
              ))}
            </Dropdown.Menu>
          </Dropdown.Popover>
        </Dropdown>
      ) : null}
      {changed ? (
        <Dropdown>
          <Button size="sm" variant="secondary">
            <span aria-hidden className="size-1.5 rounded-control bg-warning" />
            {t("console.list.changed")}
          </Button>
          <Dropdown.Popover className="min-w-[220px]" placement="bottom start">
            <Dropdown.Menu
              aria-label={t("console.list.changedMenu", { view: active?.label ?? "" })}
              onAction={(key) => {
                if (key === "update") onUpdate();
                else if (key === "reset") onReset();
                else if (key === "save") setOpen(true);
              }}
            >
              {active?.personal ? (
                <Dropdown.Item
                  id="update"
                  textValue={t("console.list.updateView", { view: active.label })}
                >
                  <FloppyDisk aria-hidden className="size-4" />
                  <Label>{t("console.list.updateView", { view: active.label })}</Label>
                </Dropdown.Item>
              ) : null}
              <Dropdown.Item id="save" textValue={t("console.list.saveAsNew")}>
                <Plus aria-hidden className="size-4" />
                <Label>{t("console.list.saveAsNew")}</Label>
              </Dropdown.Item>
              <Dropdown.Item
                id="reset"
                textValue={t("console.list.resetView", { view: active?.label ?? "" })}
              >
                <ArrowRotateLeft aria-hidden className="size-4 rtl:-scale-x-100" />
                <Label>{t("console.list.resetView", { view: active?.label ?? "" })}</Label>
              </Dropdown.Item>
            </Dropdown.Menu>
          </Dropdown.Popover>
        </Dropdown>
      ) : null}
      {tabs.length >= ALL_VIEWS_FROM ? (
        <AllViews activeId={activeId} tabs={tabs} onApply={onApply} />
      ) : null}
      <Popover isOpen={open} onOpenChange={setOpen}>
        <Button isDisabled={!canSave} size="sm" variant="ghost">
          <Plus aria-hidden className="size-4" />
          <span className="max-md:sr-only">{t("console.list.newView")}</span>
        </Button>
        <Popover.Content className="w-72" placement="bottom end">
          <Popover.Dialog aria-label={t("console.table.saveView")}>
            <form
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                if (!name.trim()) return;
                onSave(name.trim());
                setName("");
                setOpen(false);
              }}
            >
              <TextField autoFocus className="w-full" name="view" value={name} onChange={setName}>
                <Label>{t("console.table.viewName")}</Label>
                <Input className="w-full" maxLength={60} />
              </TextField>
              <div className="flex justify-end">
                <Button isDisabled={!name.trim()} size="sm" type="submit" variant="secondary">
                  {t("console.table.saveView")}
                </Button>
              </div>
            </form>
          </Popover.Dialog>
        </Popover.Content>
      </Popover>
      {renaming && onRename ? (
        <RenamePopover
          anchorRef={strip}
          view={renaming}
          onClose={() => setRenaming(null)}
          onRename={(next) => {
            onRename(renaming.id, next);
            setRenaming(null);
          }}
        />
      ) : null}
    </div>
  );
}

/** One chip's words, for its accessible name: "Owing fees, 3, AED 775.00 overdue". */
function chipText(v: ViewTab): string {
  return [v.label, v.count ?? null, v.note?.text ?? null].filter((x) => x !== null).join(", ");
}

/** The chips, scrolling sideways with a fade and an arrow at each cut edge. */
function ViewStrip({
  tabs,
  activeId,
  anchorRef,
  onApply,
}: {
  tabs: readonly ViewTab[];
  activeId: string;
  anchorRef: React.RefObject<HTMLDivElement | null>;
  onApply: (id: string) => void;
}) {
  const t = useT();
  const scroller = useRef<HTMLDivElement>(null);
  const [cut, setCut] = useState({ start: false, end: false });

  const measure = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    // Scroll offsets are negative in a right-to-left strip: the distance is what matters.
    const from = Math.abs(el.scrollLeft);
    // Room left before each edge (1px of slack for subpixel widths).
    const before = from - 1;
    const after = el.scrollWidth - el.clientWidth - from - 1;
    const next = { start: before > 0, end: after > 0 };
    setCut((c) => (c.start === next.start && c.end === next.end ? c : next));
  }, []);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    return () => ro.disconnect();
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- `tabs` re-measures the cut edges when the chips change; the effect body reads only the strip
  }, [measure, tabs]);

  // The chosen chip stays in view (a link opened on the twelfth view, the next-view key).
  useEffect(() => {
    scroller.current
      ?.querySelector('[data-selected="true"]')
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- `activeId` brings the chosen chip into view when the view changes; the body reads the DOM only
  }, [activeId]);

  const scrollBy = (dir: 1 | -1) => {
    const el = scroller.current;
    if (!el) return;
    const rtl = getComputedStyle(el).direction === "rtl";
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollBy({
      left: (rtl ? -dir : dir) * Math.max(160, el.clientWidth * 0.6),
      behavior: calm ? "auto" : "smooth",
    });
  };

  const chosen = tabs.some((v) => v.id === activeId) ? [activeId] : [];
  return (
    <div ref={anchorRef} className="relative min-w-0">
      <ScrollShadow
        ref={scroller}
        hideScrollBar
        orientation="horizontal"
        size={96}
        onScroll={measure}
      >
        <TagGroup
          aria-label={t("console.table.views")}
          disallowEmptySelection
          selectedKeys={chosen}
          selectionMode="single"
          onSelectionChange={(keys) => {
            const k = [...keys][0];
            if (k !== undefined && String(k) !== activeId) onApply(String(k));
          }}
        >
          <TagGroup.List className="w-max flex-nowrap gap-2 p-0.5">
            {tabs.map((v) => (
              <Tag
                key={v.id}
                className="group h-8 gap-2 rounded-full border border-separator bg-surface px-3 whitespace-nowrap data-[selected=true]:bg-default data-[selected=true]:font-bold"
                data-view-id={v.id}
                id={v.id}
                textValue={chipText(v)}
              >
                <span className="inline-flex items-center gap-2">
                  <span
                    aria-hidden
                    className="hidden h-3.5 w-[3px] -skew-x-12 rounded-control bg-accent group-data-[selected=true]:block"
                  />
                  {/* The hidden bold twin reserves the width, so choosing a chip moves no other. */}
                  <span
                    className="type-small inline-flex flex-col items-center after:invisible after:h-0 after:overflow-hidden after:font-bold after:content-[attr(data-text)]"
                    data-text={v.label}
                  >
                    {v.label}
                  </span>
                  {v.count != null ? (
                    <span className="type-small font-normal text-muted tabular-nums">
                      {v.count}
                    </span>
                  ) : null}
                  {v.note ? (
                    <>
                      <span aria-hidden className="h-4 w-px bg-separator" />
                      <span
                        className={`type-caption inline-flex items-center gap-1 font-medium ${
                          v.note.tone === "danger" ? "text-danger" : "text-warning-text"
                        }`}
                      >
                        {v.note.tone === "danger" ? (
                          <Xmark aria-hidden className="size-3.5" />
                        ) : (
                          <TriangleExclamation aria-hidden className="size-3.5" />
                        )}
                        {v.note.text}
                      </span>
                    </>
                  ) : null}
                </span>
              </Tag>
            ))}
          </TagGroup.List>
        </TagGroup>
      </ScrollShadow>
      {cut.start ? (
        <Button
          isIconOnly
          aria-label={t("console.list.viewsEarlier")}
          className="absolute start-0 top-1/2 size-7 min-w-7 -translate-y-1/2 rounded-full"
          size="sm"
          variant="secondary"
          onPress={() => scrollBy(-1)}
        >
          <ChevronLeft aria-hidden className="size-4 rtl:-scale-x-100" />
        </Button>
      ) : null}
      {cut.end ? (
        <Button
          isIconOnly
          aria-label={t("console.list.viewsMore")}
          className="absolute end-0 top-1/2 size-7 min-w-7 -translate-y-1/2 rounded-full"
          size="sm"
          variant="secondary"
          onPress={() => scrollBy(1)}
        >
          <ChevronRight aria-hidden className="size-4 rtl:-scale-x-100" />
        </Button>
      ) : null}
    </div>
  );
}

/** "All views": every view in a searchable list, built in first, then the person's own. */
function AllViews({
  tabs,
  activeId,
  onApply,
}: {
  tabs: readonly ViewTab[];
  activeId: string;
  onApply: (id: string) => void;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return needle ? tabs.filter((v) => v.label.toLowerCase().includes(needle)) : tabs;
  }, [tabs, q]);
  const builtIn = shown.filter((v) => !v.personal);
  const mine = shown.filter((v) => v.personal);
  const item = (v: ViewTab) => (
    <ListBox.Item key={v.id} id={v.id} textValue={v.label}>
      <Label className="min-w-0 flex-1 truncate">{v.label}</Label>
      {v.count != null ? (
        <span className="type-small text-muted tabular-nums">{v.count}</span>
      ) : null}
      <ListBox.ItemIndicator />
    </ListBox.Item>
  );
  return (
    <Popover
      isOpen={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) setQ("");
      }}
    >
      <Button size="sm" variant="secondary">
        <Bars aria-hidden className="size-4" />
        {t("console.list.allViews")}
        <span className="type-small text-muted tabular-nums">{tabs.length}</span>
      </Button>
      <Popover.Content className="w-72" placement="bottom end">
        <Popover.Dialog aria-label={t("console.list.allViews")} className="space-y-2">
          <SearchField
            autoFocus
            aria-label={t("console.list.findView")}
            className="w-full"
            name="find-view"
            value={q}
            onChange={setQ}
          >
            <SearchField.Group>
              <SearchField.SearchIcon />
              <SearchField.Input placeholder={t("console.list.findView")} />
              <SearchField.ClearButton />
            </SearchField.Group>
          </SearchField>
          <ListBox
            aria-label={t("console.table.views")}
            className="max-h-80 overflow-y-auto"
            renderEmptyState={() => (
              <p className="type-small px-3 py-2 text-muted" role="status">
                {t("console.list.viewsNoMatch")}
              </p>
            )}
            selectedKeys={new Set([activeId])}
            selectionMode="single"
            onAction={(key) => {
              onApply(String(key));
              setOpen(false);
            }}
          >
            {builtIn.length ? (
              <ListBox.Section>
                <Header>{t("console.table.viewsBuiltIn")}</Header>
                {builtIn.map(item)}
              </ListBox.Section>
            ) : null}
            {mine.length ? (
              <ListBox.Section>
                <Header>{t("console.table.viewsMine")}</Header>
                {mine.map(item)}
              </ListBox.Section>
            ) : null}
          </ListBox>
        </Popover.Dialog>
      </Popover.Content>
    </Popover>
  );
}

/** Rename in a small popover under the strip, like the save form. */
function RenamePopover({
  view,
  anchorRef,
  onClose,
  onRename,
}: {
  view: ViewTab;
  anchorRef: React.RefObject<HTMLDivElement | null>;
  onClose: () => void;
  onRename: (name: string) => void;
}) {
  const t = useT();
  const [name, setName] = useState(view.label);
  const ok = name.trim().length > 0;
  return (
    <Popover.Content
      isOpen
      className="w-72"
      placement="bottom start"
      triggerRef={anchorRef}
      onOpenChange={(o) => {
        if (!o) onClose();
      }}
    >
      <Popover.Dialog aria-label={t("console.list.renameView")}>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (ok) onRename(name.trim());
          }}
        >
          <TextField autoFocus className="w-full" name="view-name" value={name} onChange={setName}>
            <Label>{t("console.table.viewName")}</Label>
            <Input className="w-full" maxLength={60} />
          </TextField>
          <div className="flex justify-end gap-2">
            <Button size="sm" type="button" variant="tertiary" onPress={onClose}>
              {t("console.records.cancel")}
            </Button>
            <Button isDisabled={!ok} size="sm" type="submit" variant="secondary">
              {t("console.list.renameView")}
            </Button>
          </div>
        </form>
      </Popover.Dialog>
    </Popover.Content>
  );
}
