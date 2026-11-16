import { Xmark } from "@gravity-ui/icons";
import { Tabs } from "@heroui/react";
import type { ReactNode } from "react";

import { IconButton } from "@/components/kit-console/icon-button";

/*
 * The aside's content (UI standard W5, W7): tabs at the top when it holds more than one thing,
 * "Layers" (what belongs to the surface when nothing is chosen, with the full legend) and
 * "Details" (the chosen thing, with "Open the full record"). Choosing something moves the aside
 * to Details; Escape clears the choice (the surface listens for it). Details are never a dialog
 * or a route drawer on a work surface.
 */

export type AsideTab = "layers" | "details";

export function SelectionAside({
  tab,
  onTab,
  layersLabel,
  detailsLabel,
  tabsLabel,
  layers,
  details,
}: {
  tab: AsideTab;
  onTab: (tab: AsideTab) => void;
  layersLabel: string;
  detailsLabel: string;
  tabsLabel: string;
  layers: ReactNode;
  /** What the Details tab holds: the chosen thing, or its "choose something" state. */
  details: ReactNode;
}) {
  return (
    <Tabs
      className="flex min-h-0 flex-1 flex-col"
      selectedKey={tab}
      onSelectionChange={(key) => onTab(key === "details" ? "details" : "layers")}
    >
      <Tabs.ListContainer className="shrink-0 border-b border-separator px-3 pt-2">
        <Tabs.List aria-label={tabsLabel}>
          <Tabs.Tab id="layers">
            {layersLabel}
            <Tabs.Indicator />
          </Tabs.Tab>
          <Tabs.Tab id="details">
            {detailsLabel}
            <Tabs.Indicator />
          </Tabs.Tab>
        </Tabs.List>
      </Tabs.ListContainer>
      <Tabs.Panel className="scroll-fade-y min-h-0 flex-1 overflow-y-auto px-3 py-3" id="layers">
        {layers}
      </Tabs.Panel>
      <Tabs.Panel className="scroll-fade-y min-h-0 flex-1 overflow-y-auto px-3 py-3" id="details">
        {details}
      </Tabs.Panel>
    </Tabs>
  );
}

/** The head of the Details tab: what is chosen, and a button that clears the choice. */
export function DetailsHead({
  kicker,
  title,
  clearLabel,
  onClear,
}: {
  kicker?: string;
  title: ReactNode;
  clearLabel: string;
  onClear: () => void;
}) {
  return (
    <header className="mb-3 flex items-start justify-between gap-2">
      <div className="min-w-0">
        {kicker ? <p className="text-xs text-muted">{kicker}</p> : null}
        <h2 className="type-section-title text-lg wrap-break-word">{title}</h2>
      </div>
      <IconButton label={clearLabel} shortcut="Esc" onPress={onClear}>
        <Xmark aria-hidden className="size-4" />
      </IconButton>
    </header>
  );
}
