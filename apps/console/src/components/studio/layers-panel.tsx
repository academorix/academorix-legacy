/**
 * Layers panel — z-ordered element list with select, hide/show, lock, reorder.
 * Brief: studio-context-panel-tabs step 1.
 */
import type { BoardCommand, BoardContent, BoardElement } from "@academorix/domain";
import { bringToFront, sendToBack } from "@academorix/domain";
import {
  Eye,
  EyeSlash,
  Lock,
  LockOpen,
  ArrowUp,
  ArrowDown,
  Person,
  Square,
  CircleDashed,
  Text,
} from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { clsx } from "clsx";
import { useT } from "@/lib/i18n";

/**
 * Icon for each element type. Matches @gravity-ui/icons naming.
 */
function ElementIcon({ el }: { el: BoardElement["el"] }) {
  const iconClass = "size-4 shrink-0";
  switch (el) {
    case "token":
      return <Person aria-hidden className={iconClass} />;
    case "arrow":
      return <ArrowUp aria-hidden className={clsx(iconClass, "rotate-45")} />;
    case "zone":
      return <Square aria-hidden className={iconClass} />;
    case "equipment":
      return <CircleDashed aria-hidden className={iconClass} />;
    case "note":
      return <Text aria-hidden className={iconClass} />;
  }
}

/**
 * Human-readable label for an element (uses athlete name, role, label, or number).
 */
function elementLabel(el: BoardElement): string {
  if (el.el === "token") {
    if (el.athleteId) return el.label || `#${el.number ?? "?"}`;
    return (
      el.label ||
      el.role ||
      (el.kind === "ball" ? "Ball" : el.kind === "coach" ? "Coach" : "Player")
    );
  }
  if (el.el === "arrow") return el.label ?? "Arrow";
  if (el.el === "zone") return el.label ?? "Zone";
  if (el.el === "equipment") return el.kind;
  return el.text.length > 20 ? el.text.slice(0, 20) + "…" : el.text;
}

/**
 * Layers panel: z-ordered list (top-most first), click to select, hide/show and lock toggles,
 * reorder via existing bringToFront/sendToBack commands.
 */
export function LayersPanelNew({
  content,
  selection,
  readOnly,
  exec,
  onSelect,
}: {
  content: BoardContent;
  selection: readonly string[];
  readOnly: boolean;
  exec: (cmd: BoardCommand) => void;
  onSelect: (id: string) => void;
}) {
  const t = useT();

  // All elements, top-most first (reverse of render order: players/arrows/zones/equipment/notes).
  // The layer system already controls visibility/lock at layer level; this list shows individuals.
  const allElements: BoardElement[] = [
    ...content.notes.map((n) => ({ el: "note" as const, ...n })),
    ...content.tokens.map((t) => ({ el: "token" as const, ...t })),
    ...content.equipment.map((e) => ({ el: "equipment" as const, ...e })),
    ...content.zones.map((z) => ({ el: "zone" as const, ...z })),
    ...content.arrows.map((a) => ({ el: "arrow" as const, ...a })),
  ].reverse();

  // Get element's layer
  const getLayer = (el: BoardElement) => content.layers.find((l) => l.id === el.layerId);

  // Hide/show toggle for individual element (not yet in schema – report if needed)
  // The schema currently has visible/locked at _layer_ level only, not element.
  // So we toggle the layer's visibility for now.
  const toggleVisible = (el: BoardElement) => {
    if (readOnly) return;
    const layer = getLayer(el);
    if (!layer) return;
    const patch = content.layers.map((l) =>
      l.id === layer.id ? { ...l, visible: !l.visible } : l,
    );
    exec({ type: "replace", content: { ...content, layers: patch } });
  };

  const toggleLock = (el: BoardElement) => {
    if (readOnly) return;
    const layer = getLayer(el);
    if (!layer) return;
    const patch = content.layers.map((l) => (l.id === layer.id ? { ...l, locked: !l.locked } : l));
    exec({ type: "replace", content: { ...content, layers: patch } });
  };

  const moveUp = (el: BoardElement) => {
    if (readOnly) return;
    // bringToFront moves to top (end of array, which we reversed, so it's index 0)
    exec({ type: "replace", content: bringToFront(content, [el.id]) });
  };

  const moveDown = (el: BoardElement) => {
    if (readOnly) return;
    // sendToBack moves to bottom
    exec({ type: "replace", content: sendToBack(content, [el.id]) });
  };

  return (
    <div className="space-y-1">
      {allElements.length === 0 ? (
        <p className="type-small text-muted">{t("console.studio.layers.empty")}</p>
      ) : (
        <ul aria-label={t("console.studio.layers.list")} className="space-y-0.5">
          {allElements.map((el) => {
            const isSelected = selection.includes(el.id);
            const layer = getLayer(el);
            if (!layer) return null;

            return (
              <li
                key={el.id}
                className={clsx(
                  "flex items-center gap-1 rounded-md px-1 py-0.5",
                  isSelected ? "bg-accent/10" : "hover:bg-surface-secondary",
                  !layer.visible && "opacity-50",
                )}
              >
                <button
                  aria-label={t("console.studio.layers.select", { name: elementLabel(el) })}
                  className="flex min-w-0 flex-1 items-center gap-1.5 truncate text-start text-sm"
                  onClick={() => onSelect(el.id)}
                  type="button"
                >
                  <ElementIcon el={el.el} />
                  <span className="truncate">{elementLabel(el)}</span>
                </button>

                <Button
                  isIconOnly
                  aria-label={
                    layer.visible
                      ? t("console.studio.layers.hide", { name: elementLabel(el) })
                      : t("console.studio.layers.show", { name: elementLabel(el) })
                  }
                  size="sm"
                  variant="ghost"
                  onPress={() => toggleVisible(el)}
                >
                  {layer.visible ? (
                    <Eye aria-hidden className="size-4" />
                  ) : (
                    <EyeSlash aria-hidden className="size-4 text-muted" />
                  )}
                </Button>

                <Button
                  isDisabled={readOnly}
                  isIconOnly
                  aria-label={
                    layer.locked
                      ? t("console.studio.layers.unlock", { name: elementLabel(el) })
                      : t("console.studio.layers.lock", { name: elementLabel(el) })
                  }
                  size="sm"
                  variant="ghost"
                  onPress={() => toggleLock(el)}
                >
                  {layer.locked ? (
                    <Lock aria-hidden className="size-4" />
                  ) : (
                    <LockOpen aria-hidden className="size-4 text-muted" />
                  )}
                </Button>

                <Button
                  isDisabled={readOnly}
                  isIconOnly
                  aria-label={t("console.studio.layers.bringToFront", { name: elementLabel(el) })}
                  size="sm"
                  variant="ghost"
                  onPress={() => moveUp(el)}
                >
                  <ArrowUp aria-hidden className="size-4" />
                </Button>

                <Button
                  isDisabled={readOnly}
                  isIconOnly
                  aria-label={t("console.studio.layers.sendToBack", { name: elementLabel(el) })}
                  size="sm"
                  variant="ghost"
                  onPress={() => moveDown(el)}
                >
                  <ArrowDown aria-hidden className="size-4" />
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
