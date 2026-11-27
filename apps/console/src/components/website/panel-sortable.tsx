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
import { Bars } from "@gravity-ui/icons";
import { clsx } from "clsx";
import type { ReactNode } from "react";

import { usePressableState } from "@/components/platform/pressable";
import { useT } from "@/lib/i18n";

/*
 * The end panel's short lists you reorder by dragging (canvas EditorLiveSection "Programmes
 * shown", EditorImages, CoachConsent): rows with a drag handle ("Move <name>"), the row's words,
 * then its own buttons at the end. Pointer or keyboard (space lifts, arrows move, space drops,
 * Escape cancels), announced in the console's language; every row also has its own buttons, so
 * dragging is never the only way. The list keeps a 4 px gap and 6 px padding (ui.md "Stacked
 * items never touch"); a row being dragged is lifted and its place stays outlined.
 */

export interface SortableRow {
  id: string;
  /** The row's name: the handle's accessible name and the announcements use it. */
  name: string;
  content: ReactNode;
  /** The row's own buttons (remove, a menu), at the end. */
  end?: ReactNode;
  /** The row being edited: a tint and a mark, never the look of a hovered row. */
  selected?: boolean;
}

export function SortableRows({
  rows,
  label,
  onMove,
  readOnly,
}: {
  rows: readonly SortableRow[];
  /** The list's accessible name. */
  label: string;
  /** Move `id` to the place of `overId`. */
  onMove: (id: string, overId: string) => void;
  readOnly?: boolean;
}) {
  const t = useT();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const nameOf = (id: unknown) => rows.find((r) => r.id === id)?.name ?? String(id);
  const position = (id: unknown) => rows.findIndex((r) => r.id === id) + 1;
  const accessibility = {
    screenReaderInstructions: { draggable: t("console.website.panel.dndInstructions") },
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
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (over && active.id !== over.id) onMove(String(active.id), String(over.id));
  };
  if (!rows.length) return null;
  return (
    <DndContext
      accessibility={accessibility}
      collisionDetection={closestCenter}
      sensors={sensors}
      onDragEnd={onDragEnd}
    >
      <SortableContext items={rows.map((r) => r.id)} strategy={verticalListSortingStrategy}>
        <ul
          aria-label={label}
          className="grid gap-1 rounded-surface border border-separator bg-surface-secondary p-1.5"
        >
          {rows.map((r) => (
            <Row key={r.id} readOnly={readOnly} row={r} />
          ))}
        </ul>
      </SortableContext>
    </DndContext>
  );
}

function Row({ row, readOnly }: { row: SortableRow; readOnly?: boolean }) {
  const t = useT();
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: row.id, disabled: readOnly });
  const grip = usePressableState();
  return (
    <li
      ref={setNodeRef}
      className={clsx(
        "flex min-h-11 items-center gap-2 rounded-control bg-surface px-1.5 py-1.5 transition-shadow",
        row.selected && "bg-accent-soft/50 inset-ring-2 inset-ring-mark",
        isDragging && "relative shadow-overlay ring-2 ring-accent/40",
      )}
      aria-current={row.selected || undefined}
      data-dragging={isDragging || undefined}
      style={{ transform: CSS.Transform.toString(transform), transition }}
    >
      {readOnly ? null : (
        // A native button: dnd-kit's pointer and key listeners need the element's own events
        // (the section list's handle does the same). Every state is drawn here.
        <button
          ref={setActivatorNodeRef}
          aria-label={t("console.website.panel.moveNamed", { name: row.name })}
          className="flex size-8 shrink-0 cursor-grab touch-none items-center justify-center rounded-control text-muted outline-none transition-colors duration-(--motion-quick) data-[hovered=true]:bg-surface-secondary data-[hovered=true]:text-foreground data-[focus-visible=true]:outline-2 data-[focus-visible=true]:outline-offset-2 data-[focus-visible=true]:outline-focus active:cursor-grabbing"
          type="button"
          {...grip.props}
          {...attributes}
          {...listeners}
        >
          <Bars aria-hidden className="size-4" />
        </button>
      )}
      <div className="min-w-0 flex-1">{row.content}</div>
      {row.end ? <div className="flex shrink-0 items-center gap-1">{row.end}</div> : null}
    </li>
  );
}
