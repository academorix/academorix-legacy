/**
 * Pure context menu model for the Coach Studio board editor (spec 056 §23).
 * Determines which actions each board target can perform, based on the element type,
 * its state (e.g., whether a token has an athlete), and board-level options.
 */
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import type { BoardContent } from "@academorix/domain";

/** What was right-clicked or long-pressed. */
export type MenuTarget =
  | { kind: "token"; id: string }
  | { kind: "arrow"; id: string }
  | { kind: "zone"; id: string }
  | { kind: "note"; id: string }
  | { kind: "equipment"; id: string }
  | { kind: "canvas"; at: { x: number; y: number } };

/** Every action the menu can emit (spec 056 §23). */
export type MenuActionId =
  | "assign"
  | "replace"
  | "remove-athlete"
  | "set-number"
  | "set-role"
  | "duplicate"
  | "bring-front"
  | "send-back"
  | "delete"
  | "arrow-pass"
  | "arrow-run"
  | "arrow-dribble"
  | "arrow-shot"
  | "reverse"
  | "curve"
  | "lock-layer"
  | "paste"
  | "add-player-here"
  | "select-all"
  | "comment-here";

/** One menu item to render. */
export interface MenuItem {
  id: MenuActionId;
  labelKey: AcademorixMessageKey;
  /** For `menuitemradio`, whether this is the active option. */
  checked?: boolean;
  /** Grayed out (e.g., assign when the squad is empty). */
  disabled?: boolean;
  /** Delete actions use the danger token. */
  danger?: boolean;
  /** Insert a separator before this item. */
  separatorBefore?: boolean;
}

/**
 * Returns the menu items for a target, or an empty list if:
 * - readOnly is true
 * - the element id does not exist in the board (stale selection)
 */
export function menuItems(
  target: MenuTarget,
  content: BoardContent,
  o: { readOnly: boolean; canPaste: boolean; squadAvailable: boolean },
): MenuItem[] {
  if (o.readOnly) return [];

  switch (target.kind) {
    case "token": {
      const token = content.tokens.find((t) => t.id === target.id);
      if (!token) return [];

      const layer = content.layers.find((l) => l.id === token.layerId);
      const hasAthlete = token.athleteId !== null;

      if (hasAthlete) {
        return [
          { id: "replace", labelKey: "console.studio.menu.replace" },
          { id: "remove-athlete", labelKey: "console.studio.menu.removeAthlete" },
          { id: "set-number", labelKey: "console.studio.menu.setNumber" },
          { id: "set-role", labelKey: "console.studio.menu.setRole" },
          { id: "duplicate", labelKey: "console.studio.menu.duplicate" },
          { id: "bring-front", labelKey: "console.studio.menu.bringFront" },
          {
            id: "delete",
            labelKey: "console.studio.menu.removeFromBoard",
            danger: true,
            separatorBefore: true,
          },
        ];
      } else {
        return [
          {
            id: "assign",
            labelKey: "console.studio.menu.assign",
            disabled: !o.squadAvailable,
          },
          { id: "set-number", labelKey: "console.studio.menu.setNumber" },
          { id: "set-role", labelKey: "console.studio.menu.setRole" },
          { id: "duplicate", labelKey: "console.studio.menu.duplicate" },
          { id: "bring-front", labelKey: "console.studio.menu.bringFront" },
          {
            id: "delete",
            labelKey: "console.studio.menu.delete",
            danger: true,
            separatorBefore: true,
          },
        ];
      }
    }

    case "arrow": {
      const arrow = content.arrows.find((a) => a.id === target.id);
      if (!arrow) return [];

      const types: MenuActionId[] = ["arrow-pass", "arrow-run", "arrow-dribble", "arrow-shot"];
      const hasCurve = arrow.points.length === 6;

      return [
        ...types.map((id, i) => ({
          id,
          labelKey: `console.studio.menu.${id.replace("arrow-", "arrow")}` as AcademorixMessageKey,
          checked: arrow.type === types[i]?.replace("arrow-", ""),
        })),
        { id: "reverse", labelKey: "console.studio.menu.reverse" as AcademorixMessageKey },
        {
          id: "curve",
          labelKey: (hasCurve
            ? "console.studio.menu.straighten"
            : arrow.points.length === 4
              ? "console.studio.menu.curve"
              : "console.studio.menu.curve") as AcademorixMessageKey,
          disabled: arrow.points.length !== 4 && arrow.points.length !== 6,
        },
        {
          id: "delete",
          labelKey: "console.studio.menu.delete" as AcademorixMessageKey,
          danger: true,
          separatorBefore: true,
        },
      ];
    }

    case "zone": {
      const zone = content.zones.find((z) => z.id === target.id);
      if (!zone) return [];
      const layer = content.layers.find((l) => l.id === zone.layerId);
      const isLocked = layer?.locked ?? false;

      return [
        { id: "duplicate", labelKey: "console.studio.menu.duplicate" as AcademorixMessageKey },
        {
          id: "lock-layer",
          labelKey: (isLocked
            ? "console.studio.menu.unlockLayer"
            : "console.studio.menu.lockLayer") as AcademorixMessageKey,
        },
        { id: "bring-front", labelKey: "console.studio.menu.bringFront" as AcademorixMessageKey },
        { id: "send-back", labelKey: "console.studio.menu.sendBack" as AcademorixMessageKey },
        {
          id: "delete",
          labelKey: "console.studio.menu.delete" as AcademorixMessageKey,
          danger: true,
          separatorBefore: true,
        },
      ];
    }

    case "note": {
      const note = content.notes.find((n) => n.id === target.id);
      if (!note) return [];
      const layer = content.layers.find((l) => l.id === note.layerId);
      const isLocked = layer?.locked ?? false;

      return [
        { id: "duplicate", labelKey: "console.studio.menu.duplicate" as AcademorixMessageKey },
        {
          id: "lock-layer",
          labelKey: (isLocked
            ? "console.studio.menu.unlockLayer"
            : "console.studio.menu.lockLayer") as AcademorixMessageKey,
        },
        { id: "bring-front", labelKey: "console.studio.menu.bringFront" as AcademorixMessageKey },
        { id: "send-back", labelKey: "console.studio.menu.sendBack" as AcademorixMessageKey },
        {
          id: "delete",
          labelKey: "console.studio.menu.delete" as AcademorixMessageKey,
          danger: true,
          separatorBefore: true,
        },
      ];
    }

    case "equipment": {
      const eq = content.equipment.find((e) => e.id === target.id);
      if (!eq) return [];
      const layer = content.layers.find((l) => l.id === eq.layerId);
      const isLocked = layer?.locked ?? false;

      return [
        { id: "duplicate", labelKey: "console.studio.menu.duplicate" as AcademorixMessageKey },
        {
          id: "lock-layer",
          labelKey: (isLocked
            ? "console.studio.menu.unlockLayer"
            : "console.studio.menu.lockLayer") as AcademorixMessageKey,
        },
        { id: "bring-front", labelKey: "console.studio.menu.bringFront" as AcademorixMessageKey },
        { id: "send-back", labelKey: "console.studio.menu.sendBack" as AcademorixMessageKey },
        {
          id: "delete",
          labelKey: "console.studio.menu.delete" as AcademorixMessageKey,
          danger: true,
          separatorBefore: true,
        },
      ];
    }

    case "canvas": {
      return [
        { id: "paste", labelKey: "console.studio.menu.paste", disabled: !o.canPaste },
        { id: "add-player-here", labelKey: "console.studio.menu.addPlayerHere" },
        { id: "select-all", labelKey: "console.studio.menu.selectAll" },
        // Board comments (X.76): pin a new comment at this point.
        { id: "comment-here", labelKey: "console.studio.menu.commentHere", separatorBefore: true },
      ];
    }

    default:
      return [];
  }
}
