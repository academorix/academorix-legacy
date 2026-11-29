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
import { Bars, Pin, PinFill } from "@gravity-ui/icons";
import { Button, Checkbox, Input } from "@heroui/react";
import { clsx } from "clsx";
import { DRAG_HANDLE_DRAGGING, DRAG_HANDLE_STATES } from "@/components/platform/drag-handle";

import { useT } from "@/components/i18n/i18n";
import type { CustomizableColumn } from "./column-customizer";

/**
 * The panel (header with reset button + DndContext list) used by both desktop Popover and phone sheet.
 * Its own chunk: dnd-kit loads when the customizer first opens, not with the console shell.
 */
export function ColumnCustomizerPanel({
  columns,
  isCustomized,
  onToggle,
  onReorder,
  onRename,
  onReset,
  onPin,
}: {
  columns: readonly CustomizableColumn[];
  isCustomized: boolean;
  onToggle: (id: string) => void;
  onReorder: (id: string, overId: string) => void;
  onRename: (id: string, label: string) => void;
  onReset: () => void;
  onPin?: (id: string) => void;
}) {
  const t = useT();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (over && active.id !== over.id) onReorder(String(active.id), String(over.id));
  };
  const nameOf = (id: unknown) => columns.find((c) => c.id === id)?.label ?? String(id);
  // dnd-kit's built-in announcements are English only; these follow the console's locale.
  const accessibility = {
    screenReaderInstructions: { draggable: t("console.table.dnd.instructions") },
    announcements: {
      onDragStart: ({ active }: { active: { id: unknown } }) =>
        t("console.table.dnd.pickedUp", { column: nameOf(active.id) }),
      onDragOver: ({ active, over }: { active: { id: unknown }; over: { id: unknown } | null }) =>
        over
          ? t("console.table.dnd.moved", { column: nameOf(active.id), over: nameOf(over.id) })
          : undefined,
      onDragEnd: ({ active, over }: { active: { id: unknown }; over: { id: unknown } | null }) =>
        over
          ? t("console.table.dnd.dropped", { column: nameOf(active.id), over: nameOf(over.id) })
          : t("console.table.dnd.cancelled", { column: nameOf(active.id) }),
      onDragCancel: ({ active }: { active: { id: unknown } }) =>
        t("console.table.dnd.cancelled", { column: nameOf(active.id) }),
    },
  };
  return (
    <>
      <div className="flex items-center justify-between gap-2">
        <h3 className="type-label">{t("console.table.columns")}</h3>
        <Button isDisabled={!isCustomized} size="sm" variant="ghost" onPress={onReset}>
          {t("console.table.resetColumns")}
        </Button>
      </div>
      <DndContext
        accessibility={accessibility}
        collisionDetection={closestCenter}
        sensors={sensors}
        onDragEnd={onDragEnd}
      >
        <SortableContext items={columns.map((c) => c.id)} strategy={verticalListSortingStrategy}>
          <ul aria-label={t("console.table.columns")} className="max-h-80 space-y-1 overflow-auto">
            {columns.map((c) => (
              <Row key={c.id} column={c} onPin={onPin} onRename={onRename} onToggle={onToggle} />
            ))}
          </ul>
        </SortableContext>
      </DndContext>
    </>
  );
}

function Row({
  column: c,
  onToggle,
  onRename,
  onPin,
}: {
  column: CustomizableColumn;
  onToggle: (id: string) => void;
  onRename: (id: string, label: string) => void;
  onPin?: (id: string) => void;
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
  } = useSortable({ id: c.id });
  return (
    <li
      ref={setNodeRef}
      className={clsx(
        "flex items-center gap-2 rounded-surface bg-surface px-1 py-1",
        isDragging && "relative z-10 shadow-overlay",
      )}
      style={{ transform: CSS.Transform.toString(transform), transition: transition }}
    >
      <button
        ref={setActivatorNodeRef}
        aria-label={t("console.table.dragColumn", { column: c.label })}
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
      <Checkbox
        aria-label={t("console.table.showColumn", { column: c.label })}
        isDisabled={c.locked}
        isSelected={c.visible}
        variant="secondary"
        onChange={() => onToggle(c.id)}
      >
        <Checkbox.Content>
          <Checkbox.Control>
            <Checkbox.Indicator />
          </Checkbox.Control>
        </Checkbox.Content>
      </Checkbox>
      {c.renamable ? (
        <Input
          aria-label={t("console.table.renameColumn", { column: c.defaultLabel })}
          className="min-w-0 flex-1"
          maxLength={40}
          placeholder={c.defaultLabel}
          value={c.name}
          variant="secondary"
          onChange={(e) => onRename(c.id, e.target.value)}
        />
      ) : (
        <span className="min-w-0 flex-1 truncate px-3 type-small">{c.label}</span>
      )}
      {onPin ? (
        <Button
          isIconOnly
          aria-label={t(c.pinned ? "console.table.unpinColumn" : "console.table.pinColumn", {
            column: c.label,
          })}
          aria-pressed={Boolean(c.pinned)}
          size="sm"
          variant="ghost"
          onPress={() => onPin(c.id)}
        >
          {c.pinned ? (
            <PinFill aria-hidden className="size-4" />
          ) : (
            <Pin aria-hidden className="size-4 text-muted" />
          )}
        </Button>
      ) : null}
    </li>
  );
}
