import type { SiteLocale, SitePageV2, SiteSectionV2 } from "@academorix/domain";
import {
  closestCenter,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  ChevronDown,
  ChevronUp,
  Copy,
  Ellipsis,
  Eye,
  EyeSlash,
  Grip,
  Thunderbolt,
  Xmark,
} from "@gravity-ui/icons";
import { Button, Dropdown, Label, Separator } from "@heroui/react";
import { clsx } from "clsx";
import { useCallback, useState, type ComponentType, type ReactNode } from "react";

import { ContextMenu, StatusChip, type ContextMenuAction } from "@/components/platform";
import { Pressable, usePressableState } from "@/components/platform/pressable";
import { useT } from "@/components/i18n/i18n";

import { isLiveKind, sectionActions, sectionHeading, type SectionAction } from "./website-model";

export type { SectionAction };

/*
 * The sections of one page (canvas EditorMain "Sections of Home"; ui.md §5d "Section list with
 * drag handles"): one list from the header to the footer. The header and the footer are fixed
 * rows (no handle: the frame doesn't move); each section row has its handle ("Move Hero"), its
 * kind and first heading, "Live data" and "Hidden" chips (icon and word), the co-editing marker
 * and its ••• menu. Drag by the handle (pointer, or keyboard: space lifts, arrows move, space
 * drops, Escape cancels), with the moves announced in the console's language; the row being
 * dragged lifts and its place stays outlined until it drops. Every row has the same actions in
 * its ••• menu and on right-click / long-press, so dragging is never the only way to reorder.
 * Rows never touch: 4 px apart, 6 px inside the list (ui.md "Stacked items never touch"). The
 * selected row is the accent tint plus a bar at its start edge, never the hover grey.
 */

/** A row's look, shared by the sections, the fixed frame rows and the pages list. */
export const ROW =
  "group/row relative flex min-w-0 items-center gap-1.5 rounded-control p-1 transition-colors duration-(--motion-quick) hover:bg-surface-secondary";
/** The selected row: the accent tint and its mark (never the hover look: that is a lighter grey). */
export const ROW_ON = "bg-accent-soft hover:bg-accent-soft";
/** The pressable middle of a row (its name), with the focus ring. */
export const ROW_PRESS =
  "flex min-h-8 min-w-0 flex-1 flex-col items-start justify-center gap-1 rounded-control px-1 text-start";

/** The selected row's mark (ui.md: selected is tint plus mark): a bar on the row's start edge. */
export function RowMark() {
  return (
    <span
      aria-hidden
      className="pointer-events-none absolute inset-y-2 start-0.5 w-0.5 rounded-control bg-accent"
      data-selected-mark=""
    />
  );
}

export function SectionList({
  page,
  lang,
  selectedId,
  onSelect,
  onReorder,
  onAction,
  Marker,
  readOnly,
  top,
  bottom,
}: {
  page: SitePageV2;
  lang: SiteLocale;
  selectedId: string | null;
  onSelect: (id: string) => void;
  /** Move `id` to the place of `overId`. */
  onReorder: (id: string, overId: string) => void;
  onAction: (id: string, action: SectionAction) => void;
  Marker?: ComponentType<{ sectionId: string }>;
  readOnly?: boolean;
  /** The fixed rows above the sections (the header). */
  top?: ReactNode;
  /** The fixed rows below the sections (the footer). */
  bottom?: ReactNode;
}) {
  const t = useT();
  const [dragging, setDragging] = useState<string | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const kindName = useCallback(
    (s: SiteSectionV2) => t.dynamic(`console.website.kind.${s.kind}`, s.kind),
    [t],
  );
  /** The row's name: its kind, with its heading when another section shares the kind. */
  const nameOf = useCallback(
    (id: unknown) => {
      const s = page.sections.find((x) => x.id === id);
      if (!s) return String(id);
      const shared = page.sections.filter((x) => x.kind === s.kind).length > 1;
      const heading = sectionHeading(s, lang);
      return shared && heading ? `${kindName(s)}: ${heading}` : kindName(s);
    },
    [page.sections, lang, kindName],
  );
  const position = (id: unknown) => page.sections.findIndex((x) => x.id === id) + 1;
  // dnd-kit's own announcements are English only; these follow the console's language.
  const accessibility = {
    screenReaderInstructions: { draggable: t("console.website.dnd.instructions") },
    announcements: {
      onDragStart: ({ active }: { active: { id: unknown } }) =>
        t("console.website.dnd.pickedUp", {
          name: nameOf(active.id),
          position: position(active.id),
        }),
      onDragOver: ({ active, over }: { active: { id: unknown }; over: { id: unknown } | null }) =>
        over
          ? t("console.website.dnd.moved", { name: nameOf(active.id), position: position(over.id) })
          : undefined,
      onDragEnd: ({ active, over }: { active: { id: unknown }; over: { id: unknown } | null }) =>
        over
          ? t("console.website.dnd.dropped", {
              name: nameOf(active.id),
              position: position(over.id),
            })
          : t("console.website.dnd.cancelled", { name: nameOf(active.id) }),
      onDragCancel: ({ active }: { active: { id: unknown } }) =>
        t("console.website.dnd.cancelled", { name: nameOf(active.id) }),
    },
  };
  const actionLabel = (a: SectionAction) => t.dynamic(`console.website.sectionAction.${a}`, a);
  const onDragStart = ({ active }: DragStartEvent) => setDragging(String(active.id));
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    setDragging(null);
    if (over && active.id !== over.id) onReorder(String(active.id), String(over.id));
  };

  const getMenu = useCallback(
    (target: Element) => {
      const row = target.closest<HTMLElement>("[data-section-row]");
      const id = row?.dataset.sectionRow;
      const index = page.sections.findIndex((s) => s.id === id);
      if (readOnly || !id || index < 0) return null;
      return {
        label: t("console.website.sectionActionsFor", { name: nameOf(id) }),
        actions: sectionActions(page.sections[index]!, index, page.sections.length, actionLabel),
        onAction: (a: string) => onAction(id, a as SectionAction),
      };
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- labels follow `t`
    [page.sections, readOnly, nameOf, onAction, t],
  );

  const lifted = dragging ? page.sections.find((s) => s.id === dragging) : undefined;
  const listLabel = t("console.website.sectionsOf", {
    page: page.title[lang] || page.path,
  });

  return (
    <ContextMenu getMenu={getMenu}>
      <DndContext
        accessibility={accessibility}
        collisionDetection={closestCenter}
        sensors={sensors}
        onDragCancel={() => setDragging(null)}
        onDragEnd={onDragEnd}
        onDragStart={onDragStart}
      >
        <SortableContext
          items={page.sections.map((s) => s.id)}
          strategy={verticalListSortingStrategy}
        >
          <ul aria-label={listLabel} className="-mx-1.5 flex flex-col gap-1 p-1.5">
            {top}
            {page.sections.length === 0 ? (
              <li className="type-small px-2.5 py-2 text-muted">
                {t("console.website.noSections")}
              </li>
            ) : null}
            {page.sections.map((s, i) => (
              <SectionRow
                key={s.id}
                actions={sectionActions(s, i, page.sections.length, actionLabel)}
                heading={sectionHeading(s, lang)}
                isSelected={s.id === selectedId}
                kind={kindName(s)}
                marker={Marker ? <Marker sectionId={s.id} /> : null}
                name={nameOf(s.id)}
                readOnly={readOnly}
                section={s}
                onAction={(a) => onAction(s.id, a)}
                onSelect={() => onSelect(s.id)}
              />
            ))}
            {bottom}
          </ul>
        </SortableContext>
        <DragOverlay>
          {lifted ? (
            <div
              className={clsx(
                ROW,
                "cursor-grabbing bg-surface shadow-overlay ring-1 ring-border hover:bg-surface",
              )}
            >
              <span className="flex size-7 shrink-0 items-center justify-center text-muted">
                <Grip aria-hidden className="size-4" />
              </span>
              <RowText heading={sectionHeading(lifted, lang)} kind={kindName(lifted)} />
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>
    </ContextMenu>
  );
}

/** The kind in bold and the first heading under it, muted (cut short, never wrapped). */
function RowText({ kind, heading, dim }: { kind: string; heading: string; dim?: boolean }) {
  return (
    <span className={clsx("flex w-full min-w-0 flex-1 flex-col gap-1", dim && "opacity-60")}>
      <span className="max-w-full truncate type-small leading-tight font-semibold!">{kind}</span>
      {heading ? (
        <span className="max-w-full truncate type-caption text-muted">{heading}</span>
      ) : null}
    </span>
  );
}

/** A fixed row of the page's frame (the header, the footer): selectable, never moved. */
export function FrameRow({
  icon,
  label,
  summary,
  isSelected,
  onPress,
}: {
  icon: ReactNode;
  label: string;
  summary?: string | null;
  isSelected: boolean;
  onPress: () => void;
}) {
  return (
    <li className={clsx(ROW, "min-h-10 ps-2.5", isSelected && ROW_ON)}>
      {isSelected ? <RowMark /> : null}
      <span aria-hidden className="flex shrink-0 text-muted">
        {icon}
      </span>
      <Pressable
        aria-current={isSelected ? "true" : undefined}
        className={ROW_PRESS}
        isSelected={isSelected}
        onPress={onPress}
      >
        <span className="w-full truncate type-small leading-tight font-semibold!">{label}</span>
        {summary ? (
          <span className="w-full truncate type-caption text-muted">{summary}</span>
        ) : null}
      </Pressable>
    </li>
  );
}

function SectionRow({
  section: s,
  kind,
  heading,
  name,
  isSelected,
  actions,
  marker,
  readOnly,
  onSelect,
  onAction,
}: {
  section: SiteSectionV2;
  kind: string;
  heading: string;
  name: string;
  isSelected: boolean;
  actions: ContextMenuAction[];
  marker: ReactNode;
  readOnly?: boolean;
  onSelect: () => void;
  onAction: (a: SectionAction) => void;
}) {
  const t = useT();
  const sortable = useSortable({ id: s.id, disabled: readOnly });
  return (
    <li
      ref={sortable.setNodeRef}
      className={clsx(
        ROW,
        "min-h-10",
        isSelected && ROW_ON,
        // The place the row will drop into, outlined while the lifted copy follows the pointer.
        sortable.isDragging &&
          "bg-surface-secondary outline-2 outline-offset-0 outline-border outline-dashed [&>*]:opacity-40",
      )}
      data-dragging={sortable.isDragging || undefined}
      data-section-row={s.id}
      style={{
        transform: CSS.Transform.toString(sortable.transform),
        transition: sortable.transition,
      }}
    >
      {isSelected ? <RowMark /> : null}
      {readOnly ? (
        <span className="w-1 shrink-0" />
      ) : (
        <SortHandle
          activatorRef={sortable.setActivatorNodeRef}
          attributes={sortable.attributes}
          className="size-7 data-[hovered=true]:bg-surface-tertiary"
          label={t("console.website.dragSection", { name })}
          listeners={sortable.listeners}
        >
          <Grip aria-hidden className="size-4" />
        </SortHandle>
      )}
      <Pressable
        aria-current={isSelected ? "true" : undefined}
        className={ROW_PRESS}
        isSelected={isSelected}
        onPress={onSelect}
      >
        <RowText dim={s.hidden} heading={heading} kind={kind} />
      </Pressable>
      <span className="flex shrink-0 items-center gap-1">
        {marker}
        {isLiveKind(s.kind) ? (
          <StatusChip icon={Thunderbolt} label={t("console.website.liveData")} tone="accent" />
        ) : null}
        {s.hidden ? (
          <StatusChip icon={EyeSlash} label={t("console.website.hidden")} tone="default" />
        ) : null}
      </span>
      {readOnly ? null : (
        <ActionsMenu
          actions={actions}
          label={t("console.website.sectionActionsFor", { name })}
          onAction={(a) => onAction(a as SectionAction)}
        />
      )}
    </li>
  );
}

/** The board's menu marks each action with a line icon before its words. */
const ACTION_ICON: Record<
  string,
  ComponentType<{ className?: string; "aria-hidden"?: boolean }>
> = {
  up: ChevronUp,
  down: ChevronDown,
  duplicate: Copy,
  hide: EyeSlash,
  show: Eye,
  remove: Xmark,
};

/** A row's ••• menu: the safe actions, then the danger one apart (ui.md "Where a menu opens"). */
export function ActionsMenu({
  label,
  actions,
  onAction,
}: {
  label: string;
  actions: readonly ContextMenuAction[];
  onAction: (id: string) => void;
}) {
  const safe = actions.filter((a) => a.tone !== "danger");
  const danger = actions.filter((a) => a.tone === "danger");
  const iconOf = (id: string) => {
    const Icon = ACTION_ICON[id];
    return Icon ? <Icon aria-hidden className="size-4 shrink-0" /> : null;
  };
  const item = (a: ContextMenuAction) => (
    <Dropdown.Item
      key={a.id}
      id={a.id}
      textValue={a.label}
      variant={a.tone === "danger" ? "danger" : undefined}
    >
      {iconOf(a.id)}
      <Label>{a.label}</Label>
    </Dropdown.Item>
  );
  return (
    <Dropdown>
      <Button
        isIconOnly
        aria-label={label}
        className="size-7 min-w-7 shrink-0"
        size="sm"
        variant="ghost"
      >
        <Ellipsis aria-hidden className="size-4" />
      </Button>
      <Dropdown.Popover className="min-w-[200px]" placement="bottom end">
        <Dropdown.Menu aria-label={label} onAction={(key) => onAction(String(key))}>
          <Dropdown.Section>{safe.map(item)}</Dropdown.Section>
          {danger.length ? <Separator /> : null}
          {danger.length ? <Dropdown.Section>{danger.map(item)}</Dropdown.Section> : null}
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  );
}

type Sortable = ReturnType<typeof useSortable>;

/**
 * The drag handle of a sortable row (the section list's and the panel lists'): a plain button,
 * because dnd-kit's pointer and key listeners go on the element itself. Hover and keyboard focus
 * come from `usePressableState`; pressing is `:active` (the closed hand).
 */
export function SortHandle({
  activatorRef,
  attributes,
  listeners,
  label,
  className,
  children,
}: {
  activatorRef: Sortable["setActivatorNodeRef"];
  attributes: Sortable["attributes"];
  listeners: Sortable["listeners"];
  label: string;
  className?: string;
  children: ReactNode;
}) {
  const grip = usePressableState();
  return (
    <button
      ref={activatorRef}
      aria-label={label}
      className={clsx(
        "flex shrink-0 cursor-grab touch-none items-center justify-center rounded-control text-muted outline-none transition-colors duration-(--motion-quick) data-[hovered=true]:text-foreground data-[focus-visible=true]:outline-2 data-[focus-visible=true]:outline-offset-2 data-[focus-visible=true]:outline-focus active:cursor-grabbing",
        className,
      )}
      type="button"
      {...grip.props}
      {...attributes}
      {...listeners}
    >
      {children}
    </button>
  );
}
