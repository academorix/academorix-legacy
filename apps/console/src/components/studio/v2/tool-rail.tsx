import { ToggleButton, ToggleButtonGroup, Tooltip } from "@heroui/react";
import type { ReactNode } from "react";

import { useT } from "@/components/i18n/i18n";

import type { Tool } from "../board-canvas";
import { RAIL_DRAG_TYPE, encodeRailDrag, type RailGroup, type RailTool } from "./tool-rail-model";

/*
 * Coach Studio v2 tool rail (plan §13): the board tools grouped by kind down the left edge,
 * the AI tool at the bottom on the AiAction edge. Things that sit at a point (people, the ball,
 * equipment, text, markers) can be dragged onto the board; the keyboard alternative is to
 * activate one with Enter or Space, which places it at the board's focus (the selection, else
 * the last pointer position, else the centre). A pointer press picks the tool as before.
 *
 * Each group is a vertical HeroUI ToggleButtonGroup (single selection, the current tool selected;
 * arrow keys move within it), every tool a ToggleButton with its name and key in a Tooltip.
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
            <div key={g.id} className="flex flex-col items-center gap-1">
              {gi > 0 ? <span aria-hidden className="my-1 h-px w-7 bg-separator" /> : null}
              <ToggleButtonGroup
                aria-label={tr(g.label)}
                className="flex-col"
                isDetached
                orientation="vertical"
                selectedKeys={g.items.some((i) => i.tool === tool) ? [tool] : []}
                selectionMode="single"
                size="sm"
                onSelectionChange={(keys) => {
                  const next = [...keys][0];
                  const item = g.items.find((i) => i.tool === next);
                  if (item) onTool(item.tool as Tool);
                }}
              >
                {g.items.map((i) => {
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
                        <ToggleButton
                          isIconOnly
                          aria-description={
                            i.draggable ? tr("console.studio.v2.rail.dragHint") : undefined
                          }
                          aria-keyshortcuts={i.key ?? undefined}
                          aria-label={label}
                          id={i.tool}
                          isDisabled={disabled}
                          onPress={(e) => {
                            // Enter / Space on a thing that sits at a point places it too.
                            if (i.draggable && e.pointerType === "keyboard") onPlaceAtFocus(i.tool);
                          }}
                        >
                          {icons(i.tool)}
                        </ToggleButton>
                        <Tooltip.Content placement="end">{label}</Tooltip.Content>
                      </Tooltip>
                    </span>
                  );
                })}
              </ToggleButtonGroup>
            </div>
          ))}
      </div>
      {ai ? <div className="mt-auto flex flex-col items-center pt-2">{ai}</div> : null}
    </nav>
  );
}
