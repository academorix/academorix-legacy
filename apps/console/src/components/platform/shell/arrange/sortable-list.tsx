import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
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
import { Bars } from "@gravity-ui/icons";
import { clsx } from "clsx";
import { DRAG_HANDLE_DRAGGING, DRAG_HANDLE_STATES } from "@/components/platform/drag-handle";
import type { ReactNode } from "react";

import { useT } from "@/components/i18n/i18n";

/*
 * One reorderable list for the Arrange screen: a handle you drag or move with the keyboard (Space to
 * lift, arrows, Space to drop, Escape to cancel), the same pattern as the column customizer. Each list
 * is its own drag context, so a page can only be dropped among the pages of its own section.
 */

export interface SortableItem {
  id: string;
  name: string;
  /** What sits beside the handle. */
  content: ReactNode;
}

export function SortableList({
  label,
  handleLabel,
  items,
  onMove,
  className,
}: {
  /** The list's accessible name. */
  label: string;
  /** The handle's accessible name for one item ("Move section Finance"). */
  handleLabel: (name: string) => string;
  items: readonly SortableItem[];
  onMove: (id: string, overId: string) => void;
  className?: string;
}) {
  const t = useT();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const nameOf = (id: unknown) => items.find((i) => i.id === id)?.name ?? String(id);
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (over && active.id !== over.id) onMove(String(active.id), String(over.id));
  };
  // dnd-kit's own announcements are English only; these follow the console's language.
  const accessibility = {
    screenReaderInstructions: { draggable: t("console.arrange.dnd.instructions") },
    announcements: {
      onDragStart: ({ active }: { active: { id: unknown } }) =>
        t("console.arrange.dnd.pickedUp", { item: nameOf(active.id) }),
      onDragOver: ({ active, over }: { active: { id: unknown }; over: { id: unknown } | null }) =>
        over
          ? t("console.arrange.dnd.moved", { item: nameOf(active.id), over: nameOf(over.id) })
          : undefined,
      onDragEnd: ({ active, over }: { active: { id: unknown }; over: { id: unknown } | null }) =>
        over
          ? t("console.arrange.dnd.dropped", { item: nameOf(active.id), over: nameOf(over.id) })
          : t("console.arrange.dnd.cancelled", { item: nameOf(active.id) }),
      onDragCancel: ({ active }: { active: { id: unknown } }) =>
        t("console.arrange.dnd.cancelled", { item: nameOf(active.id) }),
    },
  };
  return (
    <DndContext
      accessibility={accessibility}
      collisionDetection={closestCenter}
      sensors={sensors}
      onDragEnd={onDragEnd}
    >
      <SortableContext items={items.map((i) => i.id)} strategy={verticalListSortingStrategy}>
        <ul aria-label={label} className={clsx("space-y-1", className)}>
          {items.map((i) => (
            <Row key={i.id} handleLabel={handleLabel(i.name)} id={i.id}>
              {i.content}
            </Row>
          ))}
        </ul>
      </SortableContext>
    </DndContext>
  );
}

function Row({
  id,
  handleLabel,
  children,
}: {
  id: string;
  handleLabel: string;
  children: ReactNode;
}) {
  const {
    attributes,
    isDragging,
    listeners,
    setActivatorNodeRef,
    setNodeRef,
    transform,
    transition,
  } = useSortable({ id });
  return (
    <li
      ref={setNodeRef}
      className={clsx(
        "flex items-start gap-2 rounded-surface bg-surface px-1 py-1",
        isDragging && "relative z-10 shadow-overlay",
      )}
      style={{ transform: CSS.Transform.toString(transform), transition: transition }}
    >
      <button
        ref={setActivatorNodeRef}
        aria-label={handleLabel}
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
      <div className="min-w-0 flex-1">{children}</div>
    </li>
  );
}
