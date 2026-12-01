import type { VenueScheduleSpace } from "@academorix/api";
import { KINDS, kindOf, type VenueModel } from "@academorix/venue-geometry";
import { Link as LinkIcon, Plus } from "@gravity-ui/icons";
import { Button, Label, SearchField, Tabs } from "@heroui/react";
import { useMemo, useState } from "react";

import { useT } from "@/components/i18n/i18n";

import { LIBRARY_DRAG_TYPE } from "./editor-plan";
import { useKindLabel } from "./kind-label";
import type { Selection } from "./types";

/*
 * The secondary sidebar (W5): the list twin of the plan. Three tabs: the library (every kind with its standard
 * size, searchable; a click places it at the middle of the plan, or drag it onto the plan), the spaces placed so
 * far (their count in the tab, hovering a row lights its shape and choosing one flies to it), and the schedule
 * spaces "not placed yet" (D8) with a link action. It is resizable from 280 to 420 px: every row truncates its
 * name at the end. Places only: nothing here names a person.
 */

type Tab = "library" | "placed" | "unplaced";

const GROUPS = ["outdoor", "indoor", "zone", "part"] as const;
const size = (k: string) => {
  const [w, d] = kindOf(k).standard;
  return `${w} x ${d} m`;
};

export function EditorLibrary(p: {
  model: VenueModel;
  schedule: VenueScheduleSpace[];
  selection: Selection;
  hovered: string | null;
  onHover(id: string | null): void;
  onSelect(s: Selection): void;
  onPlaceKind(kindKey: string): void;
  onLink(resourceId: string): void;
  onPlaceUnplaced(resource: VenueScheduleSpace): void;
  levelName(buildingId: string | null, level: number | null): string | null;
}) {
  const t = useT();
  const kindLabel = useKindLabel();
  const [tab, setTab] = useState<Tab>("library");
  const [query, setQuery] = useState("");
  const linked = useMemo(
    () => new Set(p.model.spaces.map((s) => s.resourceId).filter(Boolean)),
    [p.model.spaces],
  );
  const unplaced = p.schedule.filter((r) => !linked.has(r.id));
  const chosen = p.selection?.type === "space" ? p.selection.id : null;
  const chosenSpace = chosen ? p.model.spaces.find((s) => s.id === chosen) : undefined;

  const keys = [...Object.keys(KINDS), "slab"].filter((k) =>
    kindLabel(k).toLowerCase().includes(query.trim().toLowerCase()),
  );
  const groupOf = (k: string) => (k === "slab" ? "other" : KINDS[k]!.group);

  return (
    <Tabs
      className="flex min-h-0 flex-1 flex-col"
      selectedKey={tab}
      onSelectionChange={(k) => setTab(k as Tab)}
    >
      <Tabs.List
        aria-label={t("console.venueEditor.list")}
        className="h-12 shrink-0 overflow-x-auto px-2"
      >
        <Tabs.Tab id="library">{t("console.venueEditor.tab.library")}</Tabs.Tab>
        <Tabs.Tab id="placed">
          {t("console.venueEditor.tab.placed", { n: p.model.spaces.length })}
        </Tabs.Tab>
        <Tabs.Tab id="unplaced">
          {t("console.venueEditor.tab.unplaced", { n: unplaced.length })}
        </Tabs.Tab>
      </Tabs.List>

      <Tabs.Panel
        className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-3 pb-4"
        id="library"
      >
        <SearchField className="w-full" name="kind-search" value={query} onChange={setQuery}>
          <Label className="sr-only">{t("console.venueEditor.library.search")}</Label>
          <SearchField.Group>
            <SearchField.SearchIcon />
            <SearchField.Input placeholder={t("console.venueEditor.library.search")} />
            <SearchField.ClearButton />
          </SearchField.Group>
        </SearchField>
        <p className="type-small text-muted">{t("console.venueEditor.library.hint")}</p>
        {[...GROUPS, "other"].map((g) => {
          const inGroup = keys.filter((k) => groupOf(k) === g);
          if (!inGroup.length) return null;
          return (
            <section key={g} className="flex flex-col gap-1">
              <h3 className="px-1 type-label text-muted">
                {t(`console.venueEditor.group.${g as (typeof GROUPS)[number] | "other"}`)}
              </h3>
              <ul className="flex flex-col gap-0.5">
                {inGroup.map((k) => {
                  const needsWhole = kindOf(k).group === "part" && !chosenSpace;
                  return (
                    <li
                      key={k}
                      draggable={!needsWhole}
                      onDragStart={(e) => {
                        e.dataTransfer.setData(LIBRARY_DRAG_TYPE, k);
                        e.dataTransfer.effectAllowed = "copy";
                      }}
                    >
                      <Button
                        className="h-auto w-full justify-start py-2 text-start"
                        data-testid={`kind-${k}`}
                        isDisabled={needsWhole}
                        variant="ghost"
                        onPress={() => p.onPlaceKind(k)}
                      >
                        <Plus aria-hidden className="size-4 shrink-0 text-muted" />
                        <span className="flex min-w-0 flex-1 flex-col items-start">
                          <span className="truncate type-body">{kindLabel(k)}</span>
                          <span className="truncate type-caption text-muted">
                            {needsWhole ? t("console.venueEditor.library.needsWhole") : size(k)}
                          </span>
                        </span>
                      </Button>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
        {!keys.length ? (
          <p className="type-small text-muted">{t("console.venueEditor.library.none")}</p>
        ) : null}
      </Tabs.Panel>

      <Tabs.Panel className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-4" id="placed">
        {p.model.spaces.length ? (
          <ul className="flex flex-col gap-1">
            {p.model.spaces.map((s) => {
              const sel = chosen === s.id;
              const lv = p.levelName(s.buildingId, s.level);
              return (
                <li key={s.id} className={s.parentId ? "ms-4" : undefined}>
                  <Button
                    aria-current={sel ? "true" : undefined}
                    className="h-auto w-full justify-start py-2 text-start data-[current=true]:bg-[var(--surface-selected)]"
                    data-current={sel}
                    data-testid={`placed-${s.id}`}
                    variant={sel ? "secondary" : "ghost"}
                    onBlur={() => p.onHover(null)}
                    onFocus={() => p.onHover(s.id)}
                    onHoverEnd={() => p.onHover(null)}
                    onHoverStart={() => p.onHover(s.id)}
                    onPress={() => p.onSelect({ type: "space", id: s.id })}
                  >
                    <span className="flex min-w-0 flex-1 flex-col items-start">
                      <span className="truncate type-body">{s.name}</span>
                      <span className="truncate type-caption text-muted">
                        {lv ? `${lv} · ` : ""}
                        {kindLabel(s.kind)} · {s.rect[2]} x {s.rect[3]} m
                      </span>
                    </span>
                    {s.resourceId ? (
                      <LinkIcon
                        aria-label={t("console.venueEditor.linked")}
                        className="size-4 shrink-0 text-muted"
                        role="img"
                      />
                    ) : null}
                  </Button>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="px-3 pt-3 type-small text-muted">{t("console.venueEditor.placed.none")}</p>
        )}
      </Tabs.Panel>

      <Tabs.Panel className="min-h-0 flex-1 overflow-y-auto px-3 pb-4" id="unplaced">
        {unplaced.length ? (
          <>
            <p className="pb-2 type-small text-muted">{t("console.venueEditor.unplaced.hint")}</p>
            <ul className="flex flex-col gap-2">
              {unplaced.map((r) => (
                <li
                  key={r.id}
                  className="flex flex-col gap-2 rounded-surface border border-separator p-3"
                >
                  <span className="flex flex-col">
                    <span className="type-body">{r.name}</span>
                    <span className="type-caption text-muted">
                      {t(`console.venueEditor.resourceKind.${resourceKind(r.kind)}`)}
                    </span>
                  </span>
                  <span className="flex flex-wrap gap-2">
                    <Button
                      isDisabled={!chosenSpace}
                      size="sm"
                      variant="secondary"
                      onPress={() => p.onLink(r.id)}
                    >
                      <LinkIcon aria-hidden className="size-4" />
                      {t("console.venueEditor.unplaced.link")}
                    </Button>
                    <Button size="sm" variant="ghost" onPress={() => p.onPlaceUnplaced(r)}>
                      <Plus aria-hidden className="size-4" />
                      {t("console.venueEditor.unplaced.place")}
                    </Button>
                  </span>
                  {!chosenSpace ? (
                    <span className="type-caption text-muted">
                      {t("console.venueEditor.unplaced.chooseFirst")}
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="pt-3 type-small text-muted">{t("console.venueEditor.unplaced.none")}</p>
        )}
      </Tabs.Panel>
    </Tabs>
  );
}

const RESOURCE_KINDS = ["venue", "hall", "court", "pitch", "pool", "lane", "other"] as const;
export type ResourceKindKey = (typeof RESOURCE_KINDS)[number];
/** A schedule space's kind as one of the words the catalogue has. */
export const resourceKind = (kind: string): ResourceKindKey =>
  (RESOURCE_KINDS as readonly string[]).includes(kind) ? (kind as ResourceKindKey) : "other";

/** The library kind a new shape for a schedule space starts as (the person can change it). */
export const kindForResource = (kind: string): string =>
  kind === "pitch"
    ? "football"
    : kind === "pool"
      ? "pool-hall"
      : kind === "hall"
        ? "multi-use"
        : "slab";
