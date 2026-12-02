import { Button, Kbd, Tooltip } from "@heroui/react";
import type { ComponentType, SVGProps } from "react";

import { useT } from "@/components/i18n/venue-i18n";

/*
 * The controls of a work surface (W8): one vertical stack at the bottom end corner, 40 px buttons, each with an
 * accessible name and a tooltip that repeats it (and the key, drawn with Kbd). The same stack serves the plan and
 * the 3D scene; each passes the items it can do. Floating over the surface is allowed for the controls only.
 */

export interface SurfaceControl {
  id: string;
  label: string;
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  run(): void;
  /** Keys that do the same, shown in the tooltip ("+", "-"). */
  keys?: string[];
  /** A control that only exists while it has something to do (reset north while the view is turned). */
  hidden?: boolean;
  testId?: string;
}

export function SurfaceControls({ items, label }: { items: SurfaceControl[]; label?: string }) {
  const t = useT();
  const shown = items.filter((i) => !i.hidden);
  return (
    <div
      aria-label={label ?? t("console.venueEditor.controls")}
      className="absolute bottom-3 end-3 flex flex-col gap-1 rounded-surface border border-separator bg-overlay p-1 shadow-[var(--overlay-shadow)]"
      data-testid="surface-controls"
      role="group"
    >
      {shown.map((c) => (
        <Tooltip key={c.id} delay={300}>
          <Button
            isIconOnly
            aria-keyshortcuts={c.keys?.join(" ")}
            aria-label={c.label}
            className="size-10"
            data-testid={c.testId}
            variant="ghost"
            onPress={c.run}
          >
            <c.icon aria-hidden className="size-5" />
          </Button>
          <Tooltip.Content placement="start">
            <span className="flex items-center gap-2">
              {c.label}
              {c.keys?.map((k) => (
                <Kbd key={k}>
                  <Kbd.Content>{k}</Kbd.Content>
                </Kbd>
              ))}
            </span>
          </Tooltip.Content>
        </Tooltip>
      ))}
    </div>
  );
}
