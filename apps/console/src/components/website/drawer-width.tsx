import { ArrowsExpandHorizontal } from "@gravity-ui/icons";
import { Button, Tooltip } from "@heroui/react";
import type { ReactNode } from "react";

import type { OverlaySize } from "@/components/dashboard/drawer";
import { usePersistentFlag } from "@/components/dashboard/layout";
import { useT } from "@/lib/i18n";

/*
 * The Website editor drawers' width button (canvas EditorSettings, EditorHistory, EditorForms,
 * EditorImages, EditorLiveSection: "Width: narrow. Change width" beside Close). Each drawer has
 * its board's width and one other; the button switches between them and the choice is remembered
 * in this browser (a convenience only). The words say the current width, the icon is decorative.
 */

export type DrawerWidth = "narrow" | "standard" | "wide";

const SIZE: Record<DrawerWidth, Exclude<OverlaySize, "full">> = {
  narrow: "md",
  standard: "lg",
  wide: "xl",
};

/** The drawer's size now and its header button. */
export function useDrawerWidth(
  id: string,
  base: DrawerWidth,
  other: DrawerWidth,
): { size: Exclude<OverlaySize, "full">; button: ReactNode } {
  const t = useT();
  const [flipped, setFlipped] = usePersistentFlag(`academorix.website.drawerWidth.${id}`, false);
  const width = flipped ? other : base;
  const label = t.dynamic(`console.website.drawerWidth.${width}`, width);
  return {
    size: SIZE[width],
    button: (
      <Tooltip delay={300}>
        <Button
          isIconOnly
          aria-label={label}
          className="shrink-0"
          size="sm"
          variant="ghost"
          onPress={() => setFlipped(!flipped)}
        >
          <ArrowsExpandHorizontal aria-hidden className="size-4" />
        </Button>
        <Tooltip.Content placement="bottom">{label}</Tooltip.Content>
      </Tooltip>
    ),
  };
}
