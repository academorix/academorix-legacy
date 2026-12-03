import { Kanban, useKanbanCardPlaceholder } from "@heroui-pro/react/kanban";
import { useEffect, useMemo, useRef, useState } from "react";
import { isTextDropItem, useDragAndDrop, type DropItem } from "react-aria-components";

import { notify } from "@/components/platform/notify";
import { useOptimisticOverlay } from "@/components/platform/optimistic";
import { useT } from "@/components/i18n/i18n";

import {
  BOARD_OTHER,
  boardColumns,
  boardIsReadOnly,
  planBoardMove,
  planBoardUndo,
  type BoardColumnRows,
} from "./list-layouts";
import type { BoardLayout } from "./types";

const DRAG_TYPE = "application/x-academorix-list-card";
const TONE = {
  default: "bg-default-500",
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-danger",
} as const;

/**
 * A list as a board (R1-34): a column for each value of the field the list groups by, a card per
 * row with its title and two facts. A card moves between columns only when the list declared the
 * move as a free or reversible action (it runs the list's own action through the action runner);
 * otherwise the board is read-only: no drag handle, no drop. Keyboard: Tab to a card's handle,
 * Enter, pick the column, Enter (react-aria drag and drop). A moved card shows in its new column at
 * once (the shared optimistic overlay, row 12.22) and goes back if the action fails. Once moved, a
 * "Moved · Undo" toast says where it went (board ListLayouts); Undo asks the list's own move rule
 * for the way back and runs the same action into the old column.
 */
export function BoardView<T extends object>({
  rows,
  board,
  getRowId,
  ariaLabel,
  onOpen,
}: {
  rows: readonly T[];
  board: BoardLayout<T>;
  getRowId: (row: T) => string;
  ariaLabel: string;
  onOpen?: (row: T) => void;
}) {
  const t = useT();
  const movable = !boardIsReadOnly(board.move);
  const [dragging, setDragging] = useState<string | null>(null);
  const moving = useOptimisticOverlay<string>();
  const { read } = moving;
  const serverColumnOf = board.columnOf;
  const columnOf = useMemo(
    () => (row: T) => read(getRowId(row), serverColumnOf(row)),
    [read, getRowId, serverColumnOf],
  );
  const columns = useMemo(
    () => boardColumns(rows, board.columns, columnOf, t("console.lists.r134.other")),
    [rows, board.columns, columnOf, t],
  );
  const byId = useMemo(() => new Map(rows.map((r) => [getRowId(r), r])), [rows, getRowId]);
  // Undo is pressed seconds after the move: it reads the row as the list has it then.
  const latest = useRef(byId);
  useEffect(() => {
    latest.current = byId;
  }, [byId]);
  const tones = useMemo(
    () => new Map(board.columns.map((c) => [c.id, c.tone ?? "default"])),
    [board.columns],
  );

  const drop = async (items: readonly DropItem[], to: string) => {
    const ids = await Promise.all(items.filter(isTextDropItem).map((i) => i.getText(DRAG_TYPE)));
    for (const id of ids) {
      const row = byId.get(id);
      if (!row) continue;
      const plan = planBoardMove(board.move, row, columnOf(row), to);
      if (plan.kind === "blocked") {
        notify.warning(
          t("console.lists.r134.cantMove", {
            name: board.textValue(row),
            column: columns.find((c) => c.id === to)?.label ?? to,
          }),
          { description: plan.reason },
        );
      } else if (plan.kind === "move" && board.move) {
        const { run } = board.move;
        const from = columnOf(row);
        // The action runner reports its own failure; anything else that throws is reported here.
        moving
          .run(id, to, () => run(row, to))
          .then((done) => {
            // `false`: the runner asked first, or the action failed and said so itself.
            if (done !== false) movedToast(id, row, from, to);
          })
          .catch((e: unknown) => notify.apiError(e));
      }
    }
  };

  const labelOf = (column: string) => columns.find((c) => c.id === column)?.label ?? column;

  const movedToast = (id: string, row: T, from: string, to: string) => {
    const name = board.textValue(row);
    notify.success(t("console.lists.rows.moved", { name, column: labelOf(to) }), {
      undo: {
        label: t("console.lists.rows.undoMove", { name }),
        onUndo: () => {
          const now = latest.current.get(id) ?? row;
          const back = planBoardUndo(board.move, now, from, to);
          if (back.kind === "blocked") {
            notify.warning(t("console.lists.r134.cantMove", { name, column: labelOf(from) }), {
              description: back.reason,
            });
            return;
          }
          if (back.kind !== "move" || !board.move) return;
          const { run } = board.move;
          moving
            .run(id, from, () => run(now, from))
            .then((done) => {
              if (done !== false)
                notify.info(t("console.lists.rows.movedBack", { name, column: labelOf(from) }));
            })
            .catch((e: unknown) => notify.apiError(e));
        },
      },
    });
  };

  return (
    <Kanban
      aria-label={t("console.lists.r134.boardLabel", { list: ariaLabel })}
      className="max-h-[min(70vh,760px)] items-stretch px-4 pb-4 max-sm:[--kanban-column-min-width:min(85%,300px)]"
      size="sm"
    >
      {columns.map((column) => (
        <BoardColumn<T>
          key={column.id}
          board={board}
          column={column}
          dragging={dragging}
          getRowId={getRowId}
          movable={movable && column.id !== BOARD_OTHER}
          tone={TONE[tones.get(column.id) ?? "default"]}
          onDragEnd={() => setDragging(null)}
          onDragStart={setDragging}
          onDrop={(items) => void drop(items, column.id)}
          onOpen={onOpen}
        />
      ))}
    </Kanban>
  );
}

function BoardColumn<T extends object>({
  board,
  column,
  dragging,
  getRowId,
  movable,
  tone,
  onDragStart,
  onDragEnd,
  onDrop,
  onOpen,
}: {
  board: BoardLayout<T>;
  column: BoardColumnRows<T>;
  dragging: string | null;
  getRowId: (row: T) => string;
  movable: boolean;
  tone: string;
  onDragStart: (id: string) => void;
  onDragEnd: () => void;
  onDrop: (items: readonly DropItem[]) => void;
  onOpen?: (row: T) => void;
}) {
  const t = useT();
  const own = dragging !== null && column.rows.some((r) => getRowId(r) === dragging);
  const { renderDropIndicator } = useKanbanCardPlaceholder({
    renderIndicator: (target) => <Kanban.DropIndicator target={target} />,
  });
  // (useDragAndDrop rebuilds its hooks from these options on every render.)
  const { dragAndDropHooks } = useDragAndDrop<T>({
    acceptedDragTypes: [DRAG_TYPE],
    getItems: (keys) => [...keys].map((k) => ({ [DRAG_TYPE]: String(k), "text/plain": String(k) })),
    getAllowedDropOperations: () => ["move"],
    getDropOperation: () => (own || !movable ? "cancel" : "move"),
    onDragStart: (e) => {
      const first = [...e.keys][0];
      if (first !== undefined) onDragStart(String(first));
    },
    onDragEnd,
    onInsert: (e) => onDrop(e.items),
    onRootDrop: (e) => onDrop(e.items),
    renderDropIndicator,
  });
  const dnd = board.move && !boardIsReadOnly(board.move);

  return (
    <Kanban.Column className="min-h-0">
      <Kanban.ColumnHeader>
        <Kanban.ColumnIndicator className={tone} />
        <Kanban.ColumnTitle>{column.label}</Kanban.ColumnTitle>
        <Kanban.ColumnCount
          aria-label={t("console.lists.r134.columnCount", {
            count: column.rows.length,
            column: column.label,
          })}
        >
          {column.rows.length}
        </Kanban.ColumnCount>
      </Kanban.ColumnHeader>
      <Kanban.ColumnBody className="min-h-0">
        <Kanban.ScrollShadow className="min-h-0">
          <Kanban.CardList
            aria-label={t("console.lists.r134.columnLabel", { column: column.label })}
            dragAndDropHooks={dnd ? dragAndDropHooks : undefined}
            items={column.rows.map((r) => ({ id: getRowId(r), row: r }))}
            renderEmptyState={() => (
              <span className="type-small px-3 text-muted">
                {dragging && movable
                  ? t("console.lists.r134.dropHere", { column: column.label })
                  : t("console.lists.r134.emptyColumn")}
              </span>
            )}
            onAction={(key) => {
              const r = column.rows.find((x) => getRowId(x) === String(key));
              if (r && onOpen) onOpen(r);
            }}
          >
            {({ id, row }) => (
              <Kanban.Card id={id} textValue={board.textValue(row)}>
                <div className="flex min-h-11 flex-col gap-1.5">
                  <div className="flex items-start gap-2">
                    <span className="min-w-0 flex-1 font-medium [overflow-wrap:anywhere]">
                      {board.title(row)}
                    </span>
                    {dnd ? (
                      <Kanban.DragHandle
                        aria-label={t("console.lists.r134.moveCard", {
                          name: board.textValue(row),
                        })}
                        className="shrink-0"
                      />
                    ) : null}
                  </div>
                  <span className="type-small min-w-0 text-muted">{board.facts[0](row)}</span>
                  <span className="type-small min-w-0 text-muted">{board.facts[1](row)}</span>
                </div>
              </Kanban.Card>
            )}
          </Kanban.CardList>
        </Kanban.ScrollShadow>
      </Kanban.ColumnBody>
    </Kanban.Column>
  );
}
