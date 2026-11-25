import type { SiteLocale, SitePageV2, SiteSectionV2 } from "@academorix/domain";
import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Bars, Database, Ellipsis, EyeSlash } from "@gravity-ui/icons";
import { Button, Dropdown, Label, Separator } from "@heroui/react";
import { clsx } from "clsx";
import { DRAG_HANDLE_DRAGGING, DRAG_HANDLE_STATES } from "@/components/platform/drag-handle";
import { useCallback, type ComponentType, type ReactNode } from "react";

import { ContextMenu, StatusChip, type ContextMenuAction } from "@/components/platform";
import { useT } from "@/lib/i18n";

import { isLiveKind, sectionActions, sectionHeading, type SectionAction } from "./website-model";

export type { SectionAction };

/*
 * The sections of one page (plan §3; ui.md §5d "Section list with drag handles"): drag by the
 * handle (pointer, or keyboard: space lifts, arrows move, space drops, Escape cancels), with the
 * moves announced in the console's language. Every row has the same actions in its ••• menu and
 * on right-click / long-press, so dragging is never the only way to reorder.
 */

export function SectionList({
  page,
  lang,
  selectedId,
  onSelect,
  onReorder,
  onAction,
  Marker,
  readOnly,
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
}) {
  const t = useT();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const kindName = useCallback(
    (s: SiteSectionV2) => t.dynamic(`console.website.kind.${s.kind}`, s.kind),
    [t],
  );
  const nameOf = useCallback(
    (id: unknown) => {
      const s = page.sections.find((x) => x.id === id);
      if (!s) return String(id);
      const heading = sectionHeading(s, lang);
      return heading ? `${kindName(s)}: ${heading}` : kindName(s);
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
  const onDragEnd = ({ active, over }: DragEndEvent) => {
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

  if (page.sections.length === 0)
    return <p className="type-small px-1 py-2 text-muted">{t("console.website.noSections")}</p>;

  return (
    <ContextMenu getMenu={getMenu}>
      <DndContext
        accessibility={accessibility}
        collisionDetection={closestCenter}
        sensors={sensors}
        onDragEnd={onDragEnd}
      >
        <SortableContext
          items={page.sections.map((s) => s.id)}
          strategy={verticalListSortingStrategy}
        >
          <ul
            aria-label={t("console.website.sectionsOf", { page: page.title[lang] || page.path })}
            className="grid gap-1"
          >
            {page.sections.map((s, i) => (
              <SectionRow
                key={s.id}
                actions={sectionActions(s, i, page.sections.length, actionLabel)}
                isSelected={s.id === selectedId}
                kind={kindName(s)}
                marker={Marker ? <Marker sectionId={s.id} /> : null}
                name={nameOf(s.id)}
                readOnly={readOnly}
                section={s}
                heading={sectionHeading(s, lang)}
                onAction={(a) => onAction(s.id, a)}
                onSelect={() => onSelect(s.id)}
              />
            ))}
          </ul>
        </SortableContext>
      </DndContext>
    </ContextMenu>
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
  const {
    attributes,
    isDragging,
    listeners,
    setActivatorNodeRef,
    setNodeRef,
    transform,
    transition,
  } = useSortable({ id: s.id, disabled: readOnly });
  const safe = actions.filter((a) => a.tone !== "danger");
  const danger = actions.filter((a) => a.tone === "danger");
  const item = (a: ContextMenuAction) => (
    <Dropdown.Item
      key={a.id}
      id={a.id}
      textValue={a.label}
      variant={a.tone === "danger" ? "danger" : undefined}
    >
      <Label>{a.label}</Label>
    </Dropdown.Item>
  );
  return (
    <li
      ref={setNodeRef}
      className={clsx(
        "flex items-center gap-1 rounded-surface border bg-surface pe-1",
        isSelected ? "border-mark" : "border-transparent",
        isDragging && "relative z-10 shadow-overlay",
      )}
      data-section-row={s.id}
      style={{
        transform: CSS.Transform.toString(transform),
        transition: transition,
      }}
    >
      {readOnly ? (
        <span className="w-2 shrink-0" />
      ) : (
        <button
          ref={setActivatorNodeRef}
          aria-label={t("console.website.dragSection", { name })}
          className={clsx(
            "flex size-8 shrink-0 items-center justify-center",
            DRAG_HANDLE_STATES,
            isDragging && DRAG_HANDLE_DRAGGING,
          )}
          type="button"
          {...attributes}
          {...listeners}
        >
          <Bars aria-hidden className="size-4" />
        </button>
      )}
      <button
        aria-current={isSelected ? "true" : undefined}
        className="flex min-h-10 min-w-0 flex-1 flex-col items-start justify-center rounded-control px-1 text-start outline-none hover:bg-surface-secondary focus-visible:ring-2 focus-visible:ring-focus"
        type="button"
        onClick={onSelect}
      >
        <span className="type-small w-full truncate font-medium">{kind}</span>
        {heading ? <span className="type-small w-full truncate text-muted">{heading}</span> : null}
      </button>
      <span className="flex shrink-0 items-center gap-1">
        {marker}
        {isLiveKind(s.kind) ? (
          <StatusChip icon={Database} label={t("console.website.liveData")} tone="accent" />
        ) : null}
        {s.hidden ? (
          <StatusChip icon={EyeSlash} label={t("console.website.hidden")} tone="default" />
        ) : null}
      </span>
      {readOnly ? null : (
        <Dropdown>
          <Button
            isIconOnly
            aria-label={t("console.website.sectionActionsFor", { name })}
            size="sm"
            variant="ghost"
          >
            <Ellipsis aria-hidden className="size-4" />
          </Button>
          <Dropdown.Popover className="min-w-[200px]" placement="bottom end">
            <Dropdown.Menu
              aria-label={t("console.website.sectionActionsFor", { name })}
              onAction={(key) => onAction(String(key) as SectionAction)}
            >
              <Dropdown.Section>{safe.map(item)}</Dropdown.Section>
              {danger.length ? <Separator /> : null}
              {danger.length ? <Dropdown.Section>{danger.map(item)}</Dropdown.Section> : null}
            </Dropdown.Menu>
          </Dropdown.Popover>
        </Dropdown>
      )}
    </li>
  );
}
