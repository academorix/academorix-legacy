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
import { Bars, LayoutColumns3 } from "@gravity-ui/icons";
import { Button, Checkbox, Input, Popover } from "@heroui/react";
import { clsx } from "clsx";
import { useState } from "react";

import { useT } from "@/lib/i18n";
import { OverlaySheet, ResourceDrawer } from "@/components/dashboard/drawer";
import { useMediaQuery } from "@/components/dashboard/crud/use-media-query";

/** One column as the customizer sees it, in the table's current order. */
export interface CustomizableColumn {
  id: string;
  /** The shown title (the personal rename, else the declared header). */
  label: string;
  /** The declared header, shown as the placeholder when renaming. */
  defaultLabel: string;
  visible: boolean;
  /** The primary column can't be hidden. */
  locked: boolean;
  renamable: boolean;
  /** The personal rename as typed ("" when there is none). */
  name: string;
}

/**
 * The console's one column customizer (spec 056 §8): show / hide, drag to reorder (dnd-kit,
 * pointer and keyboard), rename where the column allows it, and reset. Pure presentation — the
 * table owns the state and persists it through `table-memory`.
 *
 * Desktop: Popover. Phone: bottom sheet (below 640px).
 */
export function ColumnCustomizer({
  columns,
  isCustomized,
  onToggle,
  onReorder,
  onRename,
  onReset,
}: {
  columns: readonly CustomizableColumn[];
  isCustomized: boolean;
  onToggle: (id: string) => void;
  onReorder: (id: string, overId: string) => void;
  /** An empty label restores the declared header. */
  onRename: (id: string, label: string) => void;
  onReset: () => void;
}) {
  const t = useT();
  const phone = useMediaQuery("(max-width: 639px)");
  const [isOpen, setIsOpen] = useState(false);

  if (phone) {
    return (
      <>
        <Button
          isIconOnly
          aria-label={t("console.table.customizeColumns")}
          size="sm"
          variant="ghost"
          onPress={() => setIsOpen(true)}
        >
          <LayoutColumns3 aria-hidden className="size-4" />
        </Button>
        <OverlaySheet
          ariaLabel={t("console.table.customizeColumns")}
          isOpen={isOpen}
          size="md"
          onOpenChange={setIsOpen}
        >
          <ResourceDrawer
            hideCancel
            primary={{ label: t("console.prefs.done"), onPress: () => setIsOpen(false) }}
            title={t("console.table.customizeColumns")}
          >
            <ColumnCustomizerPanel
              columns={columns}
              isCustomized={isCustomized}
              onReorder={onReorder}
              onRename={onRename}
              onReset={onReset}
              onToggle={onToggle}
            />
          </ResourceDrawer>
        </OverlaySheet>
      </>
    );
  }

  return (
    <Popover>
      <Popover.Trigger>
        <Button
          isIconOnly
          aria-label={t("console.table.customizeColumns")}
          size="sm"
          variant="ghost"
        >
          <LayoutColumns3 aria-hidden className="size-4" />
        </Button>
      </Popover.Trigger>
      <Popover.Content className="w-80 max-w-[calc(100vw-2rem)]" placement="bottom end">
        <Popover.Dialog aria-label={t("console.table.customizeColumns")} className="space-y-3">
          <ColumnCustomizerPanel
            columns={columns}
            isCustomized={isCustomized}
            onReorder={onReorder}
            onRename={onRename}
            onReset={onReset}
            onToggle={onToggle}
          />
        </Popover.Dialog>
      </Popover.Content>
    </Popover>
  );
}

/**
 * The panel (header with reset button + DndContext list) used by both desktop Popover and phone sheet.
 */
export function ColumnCustomizerPanel({
  columns,
  isCustomized,
  onToggle,
  onReorder,
  onRename,
  onReset,
}: {
  columns: readonly CustomizableColumn[];
  isCustomized: boolean;
  onToggle: (id: string) => void;
  onReorder: (id: string, overId: string) => void;
  onRename: (id: string, label: string) => void;
  onReset: () => void;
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
              <Row key={c.id} column={c} onRename={onRename} onToggle={onToggle} />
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
}: {
  column: CustomizableColumn;
  onToggle: (id: string) => void;
  onRename: (id: string, label: string) => void;
}) {
  const t = useT();
  const s = useSortable({ id: c.id });
  return (
    <li
      ref={s.setNodeRef}
      className={clsx(
        "flex items-center gap-2 rounded-md bg-surface px-1 py-1",
        s.isDragging && "relative z-10 shadow-overlay",
      )}
      style={{ transform: CSS.Transform.toString(s.transform), transition: s.transition }}
    >
      <button
        ref={s.setActivatorNodeRef}
        aria-label={t("console.table.dragColumn", { column: c.label })}
        className="flex size-8 shrink-0 cursor-grab touch-none items-center justify-center rounded-sm text-muted outline-none focus-visible:ring-2 focus-visible:ring-focus"
        type="button"
        {...s.attributes}
        {...s.listeners}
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
        <span className="min-w-0 flex-1 truncate px-3 text-sm">{c.label}</span>
      )}
    </li>
  );
}
