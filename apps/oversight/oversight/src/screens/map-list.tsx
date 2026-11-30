import type {
  MapAcademiesView,
  OversightSession,
  RegisterRow,
  RegisterSortKey,
} from "@academorix/oversight-api";
import { ArrowsOppositeToDots } from "@gravity-ui/icons";
import { Button, Dropdown, ListBox } from "@heroui/react";
import { clsx } from "clsx";

import {
  BandChip,
  AsOfLine,
  CountValue,
  LicenceChip,
  QueryState,
  SafetyValue,
} from "@/components/kit/kit";
import { MenuButton } from "@/components/menu-button/menu-button";
import { LoadMoreFoot } from "@/components/kit-console/load-more-foot";
import type { CursorPaging } from "@/components/kit-console/use-cursor-list";
import { Notice } from "@/components/notice/notice";
import { ActionLink } from "@/components/pressable/pressable";
import { useLightUp, useLit } from "@/components/work-surface/hover";
import { pressedKey } from "@/functions/pressed-key.function";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { inBounds, registerLink, type MapView } from "@/functions/map-view.function";
import { useNames } from "@/functions/names.function";
import { markKey, type Selection } from "@/functions/work-surface.function";

import { Block } from "./map-parts";

/*
 * The secondary sidebar of the map (UI standard W5, W9): the list twin of what is on the map.
 * Its head says how many academies are in view and in reach, and sorts them; below it the
 * academies in view (lowest band first by default), the note about those that are not on the map,
 * and the offices and areas as groups that filter the map and fly it there. Pointing at a row
 * lights its pin and the other way round; choosing a row flies to its pin and selects it, so
 * the list is the keyboard and screen-reader way to everything the map shows.
 */

/** The two orders the sidebar offers; the register has more, with their own columns. */
export type ListSort = Extract<RegisterSortKey, "band" | "name">;
export const SORTS: readonly ListSort[] = ["band", "name"];

export interface ListRead {
  /** The rows loaded so far, in the server's order. */
  data: readonly RegisterRow[] | undefined;
  isPending: boolean;
  isError: boolean;
  error?: unknown;
  refetch: () => unknown;
}

/** The box as the server is asked for it: four numbers to three places, so a pan does not ask each pixel. */
export function roundBox(
  box: readonly [number, number, number, number],
): readonly [number, number, number, number] {
  const r = (x: number) => Math.round(x * 1000) / 1000;
  return [r(box[0]), r(box[1]), r(box[2]), r(box[3])];
}

/** The head: "In view 214 · 214 in your reach", the sort, and when the figures were worked out. */
export function ListHead({
  data,
  inView,
  sort,
  onSort,
}: {
  data: MapAcademiesView | undefined;
  inView: number | undefined;
  sort: ListSort;
  onSort: (sort: ListSort) => void;
}) {
  const { t } = useI18n();
  const { n } = useFmt();
  return (
    <header className="shrink-0 space-y-1 border-b border-separator px-3 py-2.5">
      <div className="flex items-center justify-between gap-2">
        <h2 aria-live="polite" className="min-w-0 text-sm font-semibold">
          {data && inView !== undefined
            ? t("oversight.surface.list.count", { inView: n(inView), total: n(data.total) })
            : t("oversight.map.inView")}
        </h2>
        <MenuButton
          label={t("oversight.surface.sort.label")}
          selectedKeys={new Set([sort])}
          selectionMode="single"
          renderTrigger={(open) => (
            <Button
              size="sm"
              variant="ghost"
              onPress={open}
              aria-label={`${t("oversight.surface.sort.label")}: ${t(`oversight.surface.sort.${sort}`)}`}
            >
              <ArrowsOppositeToDots aria-hidden className="size-4" />
              <span className="max-sm:sr-only">{t(`oversight.surface.sort.${sort}`)}</span>
            </Button>
          )}
          onSelectionChange={(keys) => {
            const next = [...(keys as Set<string>)][0];
            const found = SORTS.find((s) => s === next);
            if (found) onSort(found);
          }}
        >
          {SORTS.map((s) => (
            <Dropdown.Item key={s} id={s} textValue={t(`oversight.surface.sort.${s}`)}>
              {t(`oversight.surface.sort.${s}`)}
              <Dropdown.ItemIndicator />
            </Dropdown.Item>
          ))}
        </MenuButton>
      </div>
      {data ? <AsOfLine at={data.asOf.at} /> : null}
    </header>
  );
}

function AcademyRow({ row, selected }: { row: RegisterRow; selected: boolean }) {
  const { t, td, text } = useI18n();
  const names = useNames();
  const key = markKey({ kind: "academy", id: row.academy.id });
  const lit = useLit(key);
  const light = useLightUp(key);
  return (
    <ListBox.Item
      className={clsx(lit && !selected && "bg-surface-secondary")}
      id={row.academy.id}
      textValue={text(row.academy.name)}
      {...light}
    >
      <div className="min-w-0 flex-1">
        <span className="block text-sm font-semibold">{text(row.academy.name)}</span>
        <span className="block text-xs text-muted">
          {row.place ? text(row.place) : names.area(row.areaId)} ·{" "}
          {row.sports.map((s) => td(`oversight.sport.${s}`, s)).join(", ")}
          {row.licence.status === "applicant" ? ` · ${t("oversight.map.noLocation")}` : ""}
        </span>
        <span className="mt-1.5 flex flex-wrap items-center gap-1.5">
          <BandChip band={row.band} score={row.score} />
          <LicenceChip status={row.licence.status} />
        </span>
      </div>
      <ListBox.ItemIndicator />
    </ListBox.Item>
  );
}

/** An office or an area as a row: the count, a press filters the map to it and flies there. */
function PlaceRow({
  kind,
  id,
  name,
  detail,
  count,
  filtered,
  selected,
}: {
  kind: "office" | "area";
  id: string;
  name: string;
  detail: React.ReactNode;
  count: number;
  /** The map is filtered to this place now: a second press clears it. */
  filtered: boolean;
  selected: boolean;
}) {
  const { n } = useFmt();
  const key = markKey({ kind, id });
  const lit = useLit(key);
  const light = useLightUp(key);
  return (
    <ListBox.Item
      className={clsx(lit && !selected && !filtered && "bg-surface-secondary")}
      id={id}
      textValue={name}
      {...light}
    >
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium">{name}</span>
        <span className="block text-xs text-muted">{detail}</span>
      </span>
      <b className="text-base font-semibold">{n(count)}</b>
      <ListBox.ItemIndicator />
    </ListBox.Item>
  );
}

/**
 * The body: the academies in view, then the offices and the areas. A group row filters the map
 * to its place (a second press clears it) and flies there; the academies row selects the academy.
 */
export function ListBody({
  session,
  view,
  data,
  list,
  paging,
  bounds,
  selection,
  onChooseAcademy,
  onChoosePlace,
}: {
  session: OversightSession;
  view: MapView;
  data: MapAcademiesView;
  list: ListRead;
  paging: CursorPaging;
  /** The box the map shows now: it limits the offices and areas listed, a view of the map. */
  bounds: readonly [number, number, number, number] | null;
  selection: Selection | null;
  onChooseAcademy: (row: RegisterRow) => void;
  onChoosePlace: (kind: "office" | "area", id: string, at: readonly [number, number]) => void;
}) {
  const { t } = useI18n();
  const { n } = useFmt();
  const names = useNames();
  // The server counts the academies with no place on the map, and orders the areas.
  const notOnMap = data.notOnMap;
  const areas = data.areas.filter((a) => inBounds(a.centre, bounds));
  const offices = data.offices.filter((o) => inBounds(o.centre, bounds));
  const register = registerLink(view);
  const academyKeys = new Set(selection?.kind === "academy" ? [selection.id] : []);
  const placeKeys = (kind: "office" | "area", scope: string | null) =>
    new Set(
      [selection?.kind === kind ? selection.id : null, scope].filter(
        (k): k is string => k !== null,
      ),
    );
  const officeKeys = placeKeys("office", view.scope);
  const areaKeys = placeKeys("area", view.scope);
  return (
    <div className="space-y-5">
      <QueryState query={list} rows={4}>
        {(rows) => {
          // Once the map was moved the server answers the academies inside the box: say so.
          const moved = data.branches.some((b) => !inBounds(b.at, bounds));
          return (
            <div>
              {moved ? (
                <p className="mb-1 px-2 text-xs text-muted">{t("oversight.map.inView.moved")}</p>
              ) : null}
              {rows.length ? (
                <ListBox
                  aria-label={t("oversight.map.inView")}
                  className="divide-y divide-separator"
                  selectedKeys={academyKeys}
                  selectionMode="single"
                  onSelectionChange={(keys) => {
                    const id = pressedKey(academyKeys, keys);
                    const row = rows.find((r) => r.academy.id === id);
                    if (row) onChooseAcademy(row);
                  }}
                >
                  {rows.map((row) => (
                    <AcademyRow
                      key={row.academy.id}
                      row={row}
                      selected={selection?.kind === "academy" && selection.id === row.academy.id}
                    />
                  ))}
                </ListBox>
              ) : (
                <p className="px-2 py-2 text-sm text-muted">{t("oversight.map.noneNamed")}</p>
              )}
              <div className="mt-2 space-y-2 px-2 text-xs text-muted">
                <LoadMoreFoot
                  bare
                  paging={paging}
                  summary={
                    rows.length
                      ? t("oversight.map.inView.range", {
                          shown: n(rows.length),
                          total: n(paging.total ?? data.matching),
                        })
                      : null
                  }
                />
                {session.can.sections.includes("academies") ? (
                  <ActionLink href={register}>
                    {t("oversight.map.inView.all", { total: n(data.matching) })}
                  </ActionLink>
                ) : null}
              </div>
            </div>
          );
        }}
      </QueryState>
      {notOnMap > 0 ? (
        <Notice kind="info" title={t("oversight.map.notOnMap", { count: notOnMap })} />
      ) : null}
      {offices.length > 1 || view.scope !== null ? (
        <Block title={t("oversight.map.inView.byOffice")}>
          <ListBox
            aria-label={t("oversight.map.inView.byOffice")}
            className="divide-y divide-separator"
            selectedKeys={officeKeys}
            selectionMode="single"
            onSelectionChange={(keys) => {
              const id = pressedKey(officeKeys, keys);
              const o = offices.find((x) => x.officeId === id);
              if (o) onChoosePlace("office", o.officeId, o.centre);
            }}
          >
            {offices.map((o) => (
              <PlaceRow
                key={o.officeId}
                count={o.academies}
                detail={
                  <>
                    <CountValue value={o.athletes} /> {t("oversight.map.athletes")} ·{" "}
                    {t("oversight.map.inView.overdue")} <SafetyValue value={o.inspectionsOverdue} />
                  </>
                }
                filtered={view.scope === o.officeId}
                id={o.officeId}
                kind="office"
                name={names.office(o.officeId)}
                selected={selection?.kind === "office" && selection.id === o.officeId}
              />
            ))}
          </ListBox>
        </Block>
      ) : null}
      {areas.length ? (
        <Block title={t("oversight.map.byArea")}>
          <ListBox
            aria-label={t("oversight.map.byArea")}
            className="divide-y divide-separator"
            selectedKeys={areaKeys}
            selectionMode="single"
            onSelectionChange={(keys) => {
              const id = pressedKey(areaKeys, keys);
              const a = areas.find((x) => x.areaId === id);
              if (a) onChoosePlace("area", a.areaId, a.centre);
            }}
          >
            {areas.map((a) => (
              <PlaceRow
                key={a.areaId}
                count={a.academies}
                detail={
                  <>
                    <CountValue value={a.athletes} /> {t("oversight.map.athletes")}
                  </>
                }
                filtered={view.scope === a.areaId}
                id={a.areaId}
                kind="area"
                name={names.area(a.areaId)}
                selected={selection?.kind === "area" && selection.id === a.areaId}
              />
            ))}
          </ListBox>
        </Block>
      ) : null}
    </div>
  );
}
