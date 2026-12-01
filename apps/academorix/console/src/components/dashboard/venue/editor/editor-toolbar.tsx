import type { Building } from "@academorix/venue-geometry";
import {
  ArrowLeft,
  ArrowUturnCcwLeft,
  ArrowUturnCwRight,
  Cube,
  Ellipsis,
  Flag,
  LayoutColumns,
  LayoutSideContentLeft,
  LayoutSideContentRight,
  Magnet,
  Picture,
  Route,
  Square,
  SquareDashed,
  VectorSquare,
} from "@gravity-ui/icons";
import { Button, Dropdown, Label, Tooltip } from "@heroui/react";
import type { ComponentType, SVGProps } from "react";

import { ViewSegment } from "@/components/dashboard/layout/view-segment";
import { AiMark } from "@/components/platform/ai-mark";
import { useT } from "@/components/i18n/i18n";

import { levelOf, type BuildingLevels } from "./level-view";
import type { EditorMode, EditorTool } from "./types";
import type { SaveState } from "./use-venue-editor";

/*
 * The editor's one toolbar row (W4): 48 px at the top of the surface column. The library's toggle sits at the
 * start and the aside's at the end, never in the accent colour; between them the venue and its save state,
 * undo and redo, the four tools, the Level of the building being edited, the view (Plan, Side by side, 3D), a
 * "More" menu for what is used now and then (snapping, a tracing picture, Describe it) and the one primary,
 * Publish. No rows of chips: the reason Publish is held rides in the line under the toolbar and in the
 * button's description.
 */

const TOOL_ICON: Record<EditorTool, ComponentType<SVGProps<SVGSVGElement>>> = {
  select: SquareDashed,
  building: VectorSquare,
  gate: Flag,
  path: Route,
};
const TOOLS = ["select", "building", "gate", "path"] as const;

export function IconTip({
  label,
  icon: Icon,
  onPress,
  isDisabled,
  flip,
  testId,
  expanded,
}: {
  label: string;
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  onPress(): void;
  isDisabled?: boolean;
  /** A pointing icon: it mirrors in right-to-left. */
  flip?: boolean;
  testId?: string;
  /** A panel toggle: whether the panel it drives is open. */
  expanded?: boolean;
}) {
  return (
    <Tooltip delay={300}>
      <Button
        isIconOnly
        aria-expanded={expanded}
        aria-label={label}
        className="shrink-0"
        data-testid={testId}
        isDisabled={isDisabled}
        size="sm"
        variant="ghost"
        onPress={onPress}
      >
        <Icon aria-hidden className={`size-4 ${flip ? "rtl:-scale-x-100" : ""}`} />
      </Button>
      <Tooltip.Content>{label}</Tooltip.Content>
    </Tooltip>
  );
}

export type MoreAction = "snap" | "underlay" | "describe";

export interface EditorToolbarProps {
  venue: string;
  saveState: SaveState;
  canUndo: boolean;
  canRedo: boolean;
  onUndo(): void;
  onRedo(): void;
  onBack(): void;
  tool: EditorTool;
  onTool(tool: EditorTool): void;
  mode: EditorMode;
  onMode(mode: EditorMode): void;
  no3d: boolean;
  listOpen: boolean;
  asideOpen: boolean;
  onToggleList(): void;
  onToggleAside(): void;
  /** The building whose level the segment sets (null when no building has several levels). */
  building: Building | null;
  levels: BuildingLevels;
  /** More than one building has levels: the segment names its building. */
  nameBuilding: boolean;
  onLevel(buildingId: string, level: number): void;
  snap: boolean;
  onMore(action: MoreAction): void;
  /** Fixes still needed before Publish works (0 = it works). */
  failing: number;
  publishing: boolean;
  onPublish(): void;
}

export function EditorToolbar(p: EditorToolbarProps) {
  const t = useT();
  const blocked = p.failing > 0;
  const saveText = t(`console.venueEditor.save.${p.saveState}`);
  return (
    <div
      aria-label={t("console.venueEditor.toolbar")}
      className="flex h-12 shrink-0 items-center gap-1.5 overflow-x-auto border-b border-separator px-2"
      data-testid="editor-toolbar"
      role="group"
    >
      <IconTip
        expanded={p.listOpen}
        flip
        icon={LayoutSideContentLeft} // rtl-mirrored: IconTip flips it with rtl:-scale-x-100
        label={t("console.venueEditor.toggleList")}
        testId="toggle-list"
        onPress={p.onToggleList}
      />
      <IconTip
        flip
        icon={ArrowLeft} // rtl-mirrored: IconTip flips it with rtl:-scale-x-100
        label={t("console.venueEditor.backToVenue")}
        onPress={p.onBack}
      />
      <span className="min-w-12 flex-1 truncate type-label" title={p.venue}>
        {p.venue}
      </span>
      <span
        className={`hidden shrink-0 whitespace-nowrap type-caption md:inline ${p.saveState === "failed" ? "text-danger" : "text-muted"}`}
        data-testid="save-state"
        role="status"
      >
        {saveText}
      </span>
      <IconTip
        flip
        icon={ArrowUturnCcwLeft} // rtl-mirrored: IconTip flips it with rtl:-scale-x-100
        isDisabled={!p.canUndo}
        label={t("console.venueEditor.undo")}
        testId="undo"
        onPress={p.onUndo}
      />
      <IconTip
        flip
        icon={ArrowUturnCwRight} // rtl-mirrored: IconTip flips it with rtl:-scale-x-100
        isDisabled={!p.canRedo}
        label={t("console.venueEditor.redo")}
        testId="redo"
        onPress={p.onRedo}
      />
      <div className="shrink-0">
        <ViewSegment
          ariaLabel={t("console.venueEditor.tools")}
          options={TOOLS.map((k) => ({
            id: k,
            icon: TOOL_ICON[k],
            textValue: t(`console.venueEditor.tool.${k}`),
            label: <span className="sr-only">{t(`console.venueEditor.tool.${k}`)}</span>,
          }))}
          size="sm"
          value={p.tool}
          onChange={p.onTool}
        />
      </div>
      {p.building ? (
        <div className="flex shrink-0 items-center gap-1.5" data-testid="toolbar-levels">
          {p.nameBuilding ? (
            <span className="max-w-24 truncate type-caption text-muted" title={p.building.name}>
              {p.building.name}
            </span>
          ) : null}
          <ViewSegment
            ariaLabel={t("console.venueEditor.levels.of", { building: p.building.name })}
            options={p.building.levels.map((l, k) => ({
              id: String(k),
              label: l.short,
              textValue: t("console.venueBench.levelNamed", { name: l.name }),
            }))}
            size="sm"
            value={String(levelOf(p.levels, p.building))}
            onChange={(v) => p.onLevel(p.building!.id, Number(v))}
          />
        </div>
      ) : null}
      <div className="shrink-0">
        <ViewSegment
          ariaLabel={t("console.venueEditor.mode")}
          options={[
            {
              id: "plan",
              icon: Square,
              textValue: t("console.venueEditor.modePlan"),
              label: <ModeWord>{t("console.venueEditor.modePlan")}</ModeWord>,
            },
            {
              id: "side",
              icon: LayoutColumns,
              textValue: t("console.venueEditor.modeSide"),
              label: <ModeWord>{t("console.venueEditor.modeSide")}</ModeWord>,
            },
            {
              id: "3d",
              icon: Cube,
              isDisabled: p.no3d,
              textValue: t("console.venueEditor.mode3d"),
              label: <ModeWord>{t("console.venueEditor.mode3d")}</ModeWord>,
            },
          ]}
          size="sm"
          value={p.mode}
          onChange={p.onMode}
        />
      </div>
      <Dropdown>
        <Button
          isIconOnly
          aria-label={t("console.venueEditor.more")}
          className="shrink-0"
          data-testid="editor-more"
          size="sm"
          variant="ghost"
        >
          <Ellipsis aria-hidden className="size-4" />
        </Button>
        <Dropdown.Popover placement="bottom end">
          <Dropdown.Menu
            aria-label={t("console.venueEditor.more")}
            onAction={(k) => p.onMore(String(k) as MoreAction)}
          >
            <Dropdown.Item
              id="snap"
              textValue={t(
                p.snap ? "console.venueEditor.more.snapOff" : "console.venueEditor.more.snapOn",
              )}
            >
              <Magnet aria-hidden className="size-4 shrink-0 text-muted" />
              <Label>
                {t(p.snap ? "console.venueEditor.more.snapOff" : "console.venueEditor.more.snapOn")}
              </Label>
            </Dropdown.Item>
            <Dropdown.Item id="underlay" textValue={t("console.venueEditor.more.underlay")}>
              <Picture aria-hidden className="size-4 shrink-0 text-muted" />
              <Label>{t("console.venueEditor.more.underlay")}</Label>
            </Dropdown.Item>
            <Dropdown.Item id="describe" textValue={t("console.venueEditor.describe.tab")}>
              <AiMark size={16} />
              <Label>{t("console.venueEditor.describe.tab")}</Label>
            </Dropdown.Item>
          </Dropdown.Menu>
        </Dropdown.Popover>
      </Dropdown>
      {blocked ? (
        <span className="sr-only" id="publish-reason">
          {t("console.venueEditor.publishBlocked", { n: p.failing })}
        </span>
      ) : null}
      <Button
        aria-describedby={blocked ? "publish-reason" : undefined}
        className="shrink-0"
        data-testid="publish"
        isDisabled={blocked}
        isPending={p.publishing}
        size="sm"
        variant="primary"
        onPress={p.onPublish}
      >
        {t("console.venueEditor.publish")}
      </Button>
      <IconTip
        expanded={p.asideOpen}
        flip
        icon={LayoutSideContentRight} // rtl-mirrored: IconTip flips it with rtl:-scale-x-100
        label={t("console.venueEditor.toggleAside")}
        testId="toggle-aside"
        onPress={p.onToggleAside}
      />
    </div>
  );
}

/** The word of a view: shown from the wide breakpoint, read aloud always (the icon alone otherwise). */
function ModeWord({ children }: { children: string }) {
  return <span className="max-xl:sr-only">{children}</span>;
}
