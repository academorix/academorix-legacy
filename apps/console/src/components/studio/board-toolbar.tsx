/**
 * BoardToolbar — the grouped studio toolbar (spec 056 §23).
 *
 * Groups: Select, Players, Draw, Equipment, History, View, Help.
 */
import { EQUIPMENT_LABEL, type ArrowType, type EquipmentKind } from "@academorix/domain";
import {
  ArrowUturnCcwLeft,
  ArrowUturnCwRight,
  Circle as CircleIcon,
  Font,
  Hand,
  HandPointUp,
  Keyboard,
  MagnifierMinus,
  MagnifierPlus,
  Pencil,
  Minus,
  Plus,
  ArrowsOppositeToDots,
  SquareDashed,
} from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { clsx } from "clsx";
import type { ReactNode } from "react";

import { useT } from "@/lib/i18n";

import type { Tool } from "./board-canvas";
import { ARROW_PAINT } from "./palette";
import { SelectInput } from "./studio-kit";

export type ToolDef = { t: Tool; label: string; key: string; icon: ReactNode };

export interface BoardToolbarProps {
  groups: { id: string; label: string; tools: ToolDef[] }[];
  tool: Tool;
  onTool: (t: Tool) => void;
  readOnly: boolean;
  /** Equipment kinds the sport offers. */
  equipment: readonly EquipmentKind[];
  equipmentValue: string;
  onEquipmentChange: (v: string) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onZoom: (factor: number) => void;
  onFit: () => void;
  showKeys: boolean;
  onToggleKeys: () => void;
}

function ToolButton({
  label,
  shortcut,
  active,
  onPress,
  children,
  disabled,
}: {
  label: string;
  shortcut?: string;
  active: boolean;
  onPress: () => void;
  children: ReactNode;
  disabled?: boolean;
}) {
  return (
    <Button
      isIconOnly
      aria-label={shortcut ? `${label} (${shortcut})` : label}
      aria-pressed={active}
      className={clsx(active && "bg-accent text-accent-foreground")}
      isDisabled={disabled}
      size="sm"
      variant={active ? "primary" : "ghost"}
      onPress={onPress}
    >
      {children}
    </Button>
  );
}

const ArrowGlyph = ({ type }: { type: ArrowType }) => (
  <svg aria-hidden className="size-4" viewBox="0 0 16 16">
    <path
      d={type === "dribble" ? "M2 12 L5 8 L7 11 L10 6 L12 5" : "M2 13 L12 4"}
      fill="none"
      stroke={
        type === "pass"
          ? "currentColor"
          : ARROW_PAINT[type].color === "#ffffff"
            ? "currentColor"
            : ARROW_PAINT[type].color
      }
      strokeDasharray={type === "run" ? "2 1.6" : undefined}
      strokeWidth={type === "shot" ? 2.4 : 1.6}
    />
    <path d="M9 3.5 L13 3.5 L13 7.5" fill="none" stroke="currentColor" strokeWidth={1.4} />
  </svg>
);

export function BoardToolbar({
  groups,
  tool,
  onTool,
  readOnly,
  equipment,
  equipmentValue,
  onEquipmentChange,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onZoom,
  onFit,
  showKeys,
  onToggleKeys,
}: BoardToolbarProps) {
  const tr = useT();

  return (
    <div
      aria-label={tr("console.studio.board.tools")}
      className="flex flex-wrap items-center gap-1 rounded-surface border border-border bg-surface p-1"
      role="toolbar"
    >
      {groups.map((group, idx) => (
        <div key={group.id} className="contents">
          {idx > 0 ? <span aria-hidden className="mx-1 h-5 w-px bg-border" /> : null}
          <div aria-label={group.label} className="flex items-center gap-1" role="group">
            {group.tools.map((x) => (
              <ToolButton
                key={x.t}
                active={tool === x.t}
                disabled={readOnly && x.t !== "select" && x.t !== "pan"}
                label={x.label}
                shortcut={x.key}
                onPress={() => onTool(x.t)}
              >
                {x.icon}
              </ToolButton>
            ))}
          </div>
        </div>
      ))}

      {/* Equipment select (always in the Draw group position) */}
      <span aria-hidden className="mx-1 h-5 w-px bg-border" />
      <SelectInput
        hideLabel
        className="w-40"
        disabled={readOnly}
        label={tr("console.studio.board.equipmentTool")}
        options={[
          { id: "", label: tr("console.studio.board.equipmentPlaceholder") },
          ...equipment.map((k) => ({ id: k as string, label: EQUIPMENT_LABEL[k] })),
        ]}
        value={equipmentValue}
        onChange={onEquipmentChange}
      />

      {/* History */}
      <span aria-hidden className="mx-1 h-5 w-px bg-border" />
      <Button
        isDisabled={!canUndo || readOnly}
        isIconOnly
        aria-label={tr("console.studio.board.undoShortcut")}
        size="sm"
        variant="ghost"
        onPress={onUndo}
      >
        <ArrowUturnCcwLeft aria-hidden className="size-4 rtl:-scale-x-100" />
      </Button>
      <Button
        isDisabled={!canRedo || readOnly}
        isIconOnly
        aria-label={tr("console.studio.board.redoShortcut")}
        size="sm"
        variant="ghost"
        onPress={onRedo}
      >
        <ArrowUturnCwRight aria-hidden className="size-4 rtl:-scale-x-100" />
      </Button>

      {/* View */}
      <span aria-hidden className="mx-1 h-5 w-px bg-border" />
      <Button
        isIconOnly
        aria-label={tr("console.studio.board.zoomOut")}
        size="sm"
        variant="ghost"
        onPress={() => onZoom(1 / 1.2)}
      >
        <MagnifierMinus aria-hidden className="size-4" />
      </Button>
      <Button
        isIconOnly
        aria-label={tr("console.studio.board.zoomIn")}
        size="sm"
        variant="ghost"
        onPress={() => onZoom(1.2)}
      >
        <MagnifierPlus aria-hidden className="size-4" />
      </Button>
      <Button size="sm" variant="ghost" onPress={onFit}>
        {tr("console.studio.board.fit")}
      </Button>

      {/* Help */}
      <span aria-hidden className="mx-1 h-5 w-px bg-border" />
      <Button
        aria-expanded={showKeys}
        className="ms-auto"
        size="sm"
        variant="ghost"
        onPress={onToggleKeys}
      >
        <Keyboard aria-hidden className="size-4" /> {tr("console.studio.board.shortcuts")}
      </Button>
    </div>
  );
}

/**
 * Builds the toolbar groups for a board editor.
 */
export function buildToolGroups(
  tr: ReturnType<typeof useT>,
): { id: string; label: string; tools: ToolDef[] }[] {
  return [
    {
      id: "select",
      label: tr("console.studio.board.group.select"),
      tools: [
        {
          t: "select",
          label: tr("console.studio.board.tool.select"),
          key: "V",
          icon: <HandPointUp aria-hidden className="size-4" />,
        },
        {
          t: "pan",
          label: tr("console.studio.board.tool.pan"),
          key: "H",
          icon: <Hand aria-hidden className="size-4" />,
        },
      ],
    },
    {
      id: "players",
      label: tr("console.studio.board.group.players"),
      tools: [
        {
          t: "player",
          label: tr("console.studio.inspector.ourPlayer"),
          key: "P",
          icon: (
            <span aria-hidden className="size-3.5 rounded-full bg-accent ring-1 ring-black/50" />
          ),
        },
        {
          t: "opponent",
          label: tr("console.studio.inspector.opponent"),
          key: "O",
          icon: (
            <span aria-hidden className="size-3.5 rounded-full bg-danger ring-1 ring-black/50" />
          ),
        },
        {
          t: "ball",
          label: tr("console.studio.inspector.ball"),
          key: "B",
          icon: <CircleIcon aria-hidden className="size-3" />,
        },
      ],
    },
    {
      id: "draw",
      label: tr("console.studio.board.group.draw"),
      tools: [
        {
          t: "arrow:pass",
          label: tr("console.studio.board.tool.passArrow"),
          key: "1",
          icon: <ArrowGlyph type="pass" />,
        },
        {
          t: "arrow:run",
          label: tr("console.studio.board.tool.runArrow"),
          key: "2",
          icon: <ArrowGlyph type="run" />,
        },
        {
          t: "arrow:dribble",
          label: tr("console.studio.board.tool.dribbleArrow"),
          key: "3",
          icon: <ArrowGlyph type="dribble" />,
        },
        {
          t: "arrow:shot",
          label: tr("console.studio.board.tool.shotArrow"),
          key: "4",
          icon: <ArrowGlyph type="shot" />,
        },
        {
          t: "zone-rect",
          label: tr("console.studio.board.tool.rectZone"),
          key: "R",
          icon: <SquareDashed aria-hidden className="size-4" />,
        },
        {
          t: "zone-ellipse",
          label: tr("console.studio.board.tool.ellipseZone"),
          key: "E",
          icon: <CircleIcon aria-hidden className="size-4 opacity-70" />,
        },
        {
          t: "text",
          label: tr("console.studio.inspector.text"),
          key: "T",
          icon: <Font aria-hidden className="size-4" />,
        },
        {
          t: "draw",
          label: tr("console.studio.board.tool.draw"),
          key: "D",
          icon: <Pencil aria-hidden className="size-4" />,
        },
        {
          t: "line",
          label: tr("console.studio.board.tool.line"),
          key: "L",
          icon: <Minus aria-hidden className="size-4" />,
        },
        {
          t: "marker",
          label: tr("console.studio.board.tool.marker"),
          key: "M",
          icon: <Plus aria-hidden className="size-4" />,
        },
        {
          t: "measure",
          label: tr("console.studio.board.tool.measure"),
          key: "U",
          icon: <ArrowsOppositeToDots aria-hidden className="size-4" />,
        },
      ],
    },
  ];
}
