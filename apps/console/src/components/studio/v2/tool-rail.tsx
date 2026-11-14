import { Button, Tooltip } from "@heroui/react";
import { clsx } from "clsx";
import type { ReactNode } from "react";

import { useT } from "@/lib/i18n";

import type { Tool } from "../board-canvas";
import { RAIL_DRAG_TYPE, encodeRailDrag, type RailGroup, type RailTool } from "./tool-rail-model";

/*
 * Coach Studio v2 tool rail (plan §13): the board tools grouped by kind down the left edge,
 * the AI tool at the bottom on the AiAction edge. Things that sit at a point (people, the ball,
 * equipment, text, markers) can be dragged onto the board; the keyboard alternative is to
 * activate one with Enter or Space, which places it at the board's focus (the selection, else
 * the last pointer position, else the centre). A pointer press picks the tool as before.
 */
export function ToolRail({
  groups,
  tool,
  readOnly,
  icons,
  onTool,
  onPlaceAtFocus,
  ai,
}: {
  groups: readonly RailGroup[];
  tool: Tool;
  readOnly: boolean;
  /** The icon per tool (the old toolbar's glyphs). */
  icons: (t: RailTool) => ReactNode;
  onTool: (t: Tool) => void;
  /** Keyboard alternative to dragging: place this tool's element at the board's focus. */
  onPlaceAtFocus: (t: RailTool) => void;
  /** The AI tool (an AiAction), pinned to the bottom of the rail. */
  ai?: ReactNode;
}) {
  const tr = useT();
  return (
    <nav
      aria-label={tr("console.studio.v2.rail.label")}
      className="flex h-full w-14 shrink-0 flex-col items-center gap-1 overflow-y-auto border-e border-separator bg-surface py-2"
      data-slot="studio-tool-rail"
    >
      <div
        role="toolbar"
        aria-orientation="vertical"
        aria-label={tr("console.studio.board.tools")}
        className="flex flex-col items-center gap-1"
      >
        {groups
          .filter((g) => g.items.length)
          .map((g, gi) => (
            <div
              key={g.id}
              aria-label={tr(g.label)}
              className="flex flex-col items-center gap-1"
              role="group"
            >
              {gi > 0 ? <span aria-hidden className="my-1 h-px w-7 bg-separator" /> : null}
              {g.items.map((i) => {
                const active = tool === i.tool;
                const disabled = readOnly && i.tool !== "select" && i.tool !== "pan";
                const name = tr(i.label);
                const label = i.key ? `${name} (${i.key})` : name;
                return (
                  <span
                    key={i.tool}
                    className="inline-flex"
                    data-rail-tool={i.tool}
                    draggable={i.draggable && !disabled}
                    onDragStart={(e) => {
                      e.dataTransfer.setData(RAIL_DRAG_TYPE, encodeRailDrag(i.tool));
                      e.dataTransfer.effectAllowed = "copy";
                    }}
                  >
                    <Tooltip delay={300}>
                      <Button
                        isIconOnly
                        aria-description={
                          i.draggable ? tr("console.studio.v2.rail.dragHint") : undefined
                        }
                        aria-label={label}
                        aria-pressed={active}
                        className={clsx(active && "bg-accent text-accent-foreground")}
                        isDisabled={disabled}
                        size="sm"
                        variant={active ? "primary" : "ghost"}
                        onPress={(e) => {
                          onTool(i.tool as Tool);
                          if (i.draggable && e.pointerType === "keyboard") onPlaceAtFocus(i.tool);
                        }}
                      >
                        {icons(i.tool)}
                      </Button>
                      <Tooltip.Content placement="end">{label}</Tooltip.Content>
                    </Tooltip>
                  </span>
                );
              })}
            </div>
          ))}
      </div>
      {ai ? <div className="mt-auto flex flex-col items-center pt-2">{ai}</div> : null}
    </nav>
  );
}
