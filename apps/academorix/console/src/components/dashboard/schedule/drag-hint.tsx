import { CircleCheck, CircleExclamation, TriangleExclamation } from "@gravity-ui/icons";
import { createPortal } from "react-dom";

import { useT } from "@/components/i18n/i18n";

/** The reason chip that follows the pointer while dragging (red = blocked, amber = warning). */
export interface Hint {
  x: number;
  y: number;
  severity: "ok" | "warn" | "block";
  text: string;
}

export function DragHint({ hint }: { hint: Hint | null }) {
  const t = useT();
  if (!hint || typeof document === "undefined") return null;
  const Icon =
    hint.severity === "block"
      ? CircleExclamation
      : hint.severity === "warn"
        ? TriangleExclamation
        : CircleCheck;
  return createPortal(
    <div
      aria-live="polite"
      className="pointer-events-none fixed z-[100] flex max-w-72 items-start gap-1.5 rounded-surface px-2.5 py-1.5 type-caption font-medium shadow-overlay"
      role="status"
      style={{
        left: hint.x + 14,
        top: hint.y + 16,
        color: hint.severity === "ok" ? "var(--foreground)" : "white",
        background:
          hint.severity === "block"
            ? "var(--color-danger)"
            : hint.severity === "warn"
              ? "color-mix(in oklab, var(--color-warning) 85%, black)"
              : "var(--surface)",
        border: hint.severity === "ok" ? "1px solid var(--separator)" : "none",
      }}
    >
      <Icon aria-hidden className="mt-px size-3.5 shrink-0" />
      <span>
        <span className="sr-only">
          {hint.severity === "block"
            ? `${t("console.ops.schedule.cantDrop")} `
            : hint.severity === "warn"
              ? `${t("console.ops.schedule.warningPrefix")} `
              : ""}
        </span>
        {hint.text}
      </span>
    </div>,
    document.body,
  );
}
