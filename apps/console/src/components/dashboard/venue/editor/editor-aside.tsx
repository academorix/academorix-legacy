import type { VenueScheduleSpace } from "@academorix/api";
import { tally, type CheckResult, type Vec2, type VenueModel } from "@academorix/venue";
import {
  CircleCheckFill,
  CircleInfo,
  CircleXmarkFill,
  TriangleExclamationFill,
} from "@gravity-ui/icons";
import { Button, Chip, Tabs } from "@heroui/react";

import { AiMark } from "@/components/platform/ai-mark";
import { useT } from "@/lib/i18n";

import { DescribePanel } from "./describe-panel";
import { AsideLayers } from "./editor-layers";
import type { PlanLayers } from "./layers";
import type { BuildingLevels } from "./level-view";
import { PropertiesPanel } from "./properties-panel";
import type { CalibrationPoints, Selection, Underlay } from "./types";
import { UnderlayPanel } from "./underlay-panel";
import type { VenueDescribe } from "./use-venue-describe";

/*
 * The aside (W5): Properties of the selection, the venue's Checks live, and the tracing Underlay. Details of a
 * chosen shape open here and never in a dialog (W7). With nothing chosen, Properties holds what belongs to the
 * surface itself: the layers of the plan, the level of each building and the full legend, then the plot's own
 * settings.
 */

export type AsideTab = "properties" | "checks" | "underlay" | "describe";

const ICON = {
  pass: CircleCheckFill,
  warn: TriangleExclamationFill,
  fail: CircleXmarkFill,
  info: CircleInfo,
} as const;
const TONE = {
  pass: "text-success",
  warn: "text-warning-text",
  fail: "text-danger",
  info: "text-muted",
} as const;

export function EditorAside(p: {
  tab: AsideTab;
  onTab(t: AsideTab): void;
  model: VenueModel;
  checks: CheckResult[];
  selection: Selection;
  schedule: VenueScheduleSpace[];
  commit(next: VenueModel, coalesce?: string): void;
  onSelect(s: Selection): void;
  underlay: Underlay | null;
  onUnderlay(u: Underlay | null): void;
  plotWidth: number;
  plotOrigin: Vec2;
  aligning: boolean;
  onAligning(on: boolean): void;
  calibrating: boolean;
  onCalibrating(on: boolean): void;
  points: CalibrationPoints;
  onApplyScale(realMetres: number): void;
  describe: VenueDescribe;
  layers: PlanLayers;
  onLayers(next: PlanLayers): void;
  levels: BuildingLevels;
  onLevel(buildingId: string, level: number): void;
}) {
  const t = useT();
  const c = tally(p.checks);
  return (
    <Tabs
      className="flex min-h-0 flex-1 flex-col"
      selectedKey={p.tab}
      onSelectionChange={(k) => p.onTab(k as AsideTab)}
    >
      <Tabs.List
        aria-label={t("console.venueEditor.aside")}
        className="h-12 shrink-0 overflow-x-auto px-2"
      >
        <Tabs.Tab id="properties">{t("console.venueEditor.tab.properties")}</Tabs.Tab>
        <Tabs.Tab id="checks">
          {t("console.venueEditor.tab.checks")}
          {c.fail ? <span className="ms-1 tabular-nums text-danger">{c.fail}</span> : null}
        </Tabs.Tab>
        <Tabs.Tab id="underlay">{t("console.venueEditor.tab.underlay")}</Tabs.Tab>
        <Tabs.Tab id="describe">
          <span className="inline-flex items-center gap-1.5">
            <AiMark size={16} />
            {t("console.venueEditor.describe.tab")}
          </span>
        </Tabs.Tab>
      </Tabs.List>
      <Tabs.Panel className="min-h-0 flex-1 overflow-y-auto px-4 pb-6" id="properties">
        {p.selection ? null : (
          <AsideLayers
            layers={p.layers}
            levels={p.levels}
            model={p.model}
            underlay={p.underlay}
            onLayers={p.onLayers}
            onLevel={p.onLevel}
            onUnderlay={p.onUnderlay}
          />
        )}
        <PropertiesPanel
          commit={p.commit}
          model={p.model}
          schedule={p.schedule}
          selection={p.selection}
          onSelect={p.onSelect}
        />
      </Tabs.Panel>
      <Tabs.Panel className="min-h-0 flex-1 overflow-y-auto px-4 pb-6" id="checks">
        <ChecksPanel checks={p.checks} onSelect={p.onSelect} />
      </Tabs.Panel>
      <Tabs.Panel className="min-h-0 flex-1 overflow-y-auto px-4 pb-6" id="underlay">
        <UnderlayPanel
          aligning={p.aligning}
          calibrating={p.calibrating}
          plotOrigin={p.plotOrigin}
          plotWidth={p.plotWidth}
          points={p.points}
          underlay={p.underlay}
          onAligning={p.onAligning}
          onApplyScale={p.onApplyScale}
          onCalibrating={p.onCalibrating}
          onChange={p.onUnderlay}
        />
      </Tabs.Panel>
      <Tabs.Panel className="min-h-0 flex-1 overflow-y-auto px-4 pb-6" id="describe">
        <DescribePanel
          describe={p.describe}
          model={p.model}
          underlay={p.underlay}
          onSelect={p.onSelect}
        />
      </Tabs.Panel>
    </Tabs>
  );
}

function ChecksPanel({
  checks,
  onSelect,
}: {
  checks: CheckResult[];
  onSelect(s: Selection): void;
}) {
  const t = useT();
  const c = tally(checks);
  const shown = (["fail", "warn"] as const).flatMap((l) => checks.filter((r) => r.level === l));
  const rest = checks.filter((r) => r.level === "info");
  return (
    <div className="flex flex-col gap-4 pt-3" data-testid="editor-checks">
      <div className="flex flex-wrap gap-2" data-testid="check-tally">
        {(["pass", "warn", "fail", "info"] as const).map((l) => (
          <Chip
            key={l}
            color={
              l === "pass"
                ? "success"
                : l === "fail"
                  ? "danger"
                  : l === "warn"
                    ? "warning"
                    : "default"
            }
            size="sm"
            variant="soft"
          >
            <Chip.Label>{t(`console.venueEditor.level.${l}`, { n: c[l] })}</Chip.Label>
          </Chip>
        ))}
      </div>
      {shown.length ? (
        <section className="flex flex-col gap-1">
          <h3 className="type-label">{t("console.venueEditor.checks.toFix")}</h3>
          <ul className="flex flex-col gap-1">
            {shown.map((r, i) => (
              <CheckRow key={`${r.level}-${i}`} r={r} onSelect={onSelect} />
            ))}
          </ul>
        </section>
      ) : (
        <p className="flex items-center gap-2 type-small" role="status">
          <CircleCheckFill aria-hidden className="size-4 text-success" />
          {t("console.venueEditor.checks.allClear")}
        </p>
      )}
      {rest.length ? (
        <section className="flex flex-col gap-1">
          <h3 className="type-label text-muted">{t("console.venueEditor.checks.notes")}</h3>
          <ul className="flex flex-col gap-1">
            {rest.map((r, i) => (
              <CheckRow key={`i-${i}`} r={r} onSelect={onSelect} />
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

function CheckRow({ r, onSelect }: { r: CheckResult; onSelect(s: Selection): void }) {
  const t = useT();
  const Icon = ICON[r.level];
  const body = (
    <span className="flex items-start gap-2 text-start">
      <Icon aria-hidden className={`mt-0.5 size-4 shrink-0 ${TONE[r.level]}`} />
      <span className="type-small">
        <span className="sr-only">{t(`console.venueEditor.level.${r.level}`, { n: 1 })}: </span>
        {r.message}
      </span>
    </span>
  );
  return (
    <li>
      {r.spaceId ? (
        <Button
          className="h-auto w-full justify-start py-1.5"
          size="sm"
          variant="ghost"
          onPress={() => onSelect({ type: "space", id: r.spaceId! })}
        >
          {body}
        </Button>
      ) : (
        <div className="px-3 py-1.5">{body}</div>
      )}
    </li>
  );
}
