import {
  DockedPanel as KitDockedPanel,
  usePanel as useKitPanel,
  type DockedPanelProps,
} from "@/components/platform/work-surface";
import { useT } from "@/lib/i18n";

import type { PanelSide } from "./editor-panels-model";

/*
 * The Website editor's docked panels are the shared work-surface kit (platform/work-surface):
 * these are thin wrappers that keep the editor's own remembered widths and its spoken words.
 * The adopt step deletes them once the editor imports the kit directly.
 */

export { useElementWidth, useEscapeClears } from "@/components/platform/work-surface";

/** The key the editor has always remembered its panels under (a person's saved widths stay). */
const EDITOR_PANEL_KEY = "academorix.website.editor.panel";

/** Whether a panel is open and how wide it is, remembered per browser. */
export function usePanel(side: PanelSide, defaultOpen: boolean) {
  return useKitPanel(side, defaultOpen, EDITOR_PANEL_KEY);
}

export function DockedPanel(props: DockedPanelProps) {
  const t = useT();
  return (
    <KitDockedPanel
      resizeValueText={(width) => t("console.website.resize.value", { width })}
      {...props}
    />
  );
}
