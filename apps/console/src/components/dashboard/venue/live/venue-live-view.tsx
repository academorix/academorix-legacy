import { useVenueLive, useVenueModel, useVenues } from "@academorix/api/react";
import { choosableSpaces, type VenueModel } from "@academorix/venue";
import type { VenueView } from "@academorix/venue/scene";
import { useTenant } from "@academorix/tenancy";
import {
  ArrowRotateLeft,
  ArrowsExpand,
  Clock,
  Compass,
  Cube,
  LayersVertical,
  LayoutSideContentLeft,
  LayoutSideContentRight,
  Minus,
  Pencil,
  Plus,
  Square,
  TriangleExclamation,
} from "@gravity-ui/icons";
import { Button, Dropdown, Slider, Tooltip } from "@heroui/react";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useNavigate, useSearchParams } from "react-router";

import { useMediaQuery } from "@/components/dashboard/crud/use-media-query";
import { formatTime } from "@/components/dashboard/datetime";
import { usePersistentFlag } from "@/components/dashboard/layout/page-shell";
import { useShellChrome } from "@/components/dashboard/layout/shell-layout";
import { ViewSegment } from "@/components/dashboard/layout/view-segment";
import { EmptyState } from "@/components/platform/empty-state";
import { ErrorState } from "@/components/platform/error-state";
import { useT } from "@/lib/i18n";

import { VenuePlan } from "../venue-plan";
import { LiveAside, type AsideTab } from "./live-aside";
import { LiveList } from "./live-list";
import { LazyLive3D } from "./live-3d";
import {
  chipDetail,
  groupSpaces,
  hhmm,
  hourIn,
  momentToday,
  SLIDER_MAX,
  SLIDER_MIN,
  SLIDER_STEP,
  sliderNow,
  toEngineLive,
  type Words,
} from "./live-state";
import { LAST_VENUE_KEY, readStore, VIEW_KEY, writeStore } from "./store";

/*
 * The live Venue page (Venue in 3D; VENUE-3D-REQUIREMENTS S1, G7, G8, L1 to L3): the venue as a plan or in
 * 3D with what is on each space, right now or at a moment of today. Work surface (W1 to W12): the rail
 * folds, no page header, one 48 px toolbar (venue, time, Plan / 3D, panels), the list of spaces docked at
 * the start, the aside (Now / Details) at the end, both pushing the surface; the chosen space is in the
 * address (`?space=`). Counts and the name of what is on only: no person is drawn or listed. When a refresh
 * fails the page keeps the last state and says when it was updated (L3).
 */

type Mode = "plan" | "3d";
const RAIL = 64;
const LIST_W = 320;
const ASIDE_W = 360;
const SURFACE_MIN = 640;
/** How long the slider rests before the moment is fetched. */
const SETTLE_MS = 250;

export function VenueLiveView() {
  const t = useT();
  const wide = useMediaQuery("(min-width: 1024px)");
  useShellChrome("canvas", wide);
  const reduce = useMediaQuery("(prefers-reduced-motion: reduce)");
  const navigate = useNavigate();
  const { branding } = useTenant();
  const [params, setParams] = useSearchParams();
  const selected = params.get("space");
  const setSpace = (id: string | null) =>
    setParams(
      (p) => {
        const n = new URLSearchParams(p);
        if (id == null) n.delete("space");
        else n.set("space", id);
        return n;
      },
      { replace: true },
    );
  const [listOpen, setListOpen] = usePersistentFlag("academorix.venueLive.list", true);
  const [asideOpen, setAsideOpen] = usePersistentFlag("academorix.venueLive.aside", true);
  const [tab, setTab] = useState<AsideTab>("now");
  const [hovered, setHovered] = useState<string | null>(null);
  /** The floor shown alone (null = every floor). */
  const [level, setLevel] = useState<number | null>(null);
  const [explode, setExplode] = useState(false);

  // --- which venue ---------------------------------------------------------------------------------
  const venues = useVenues();
  const all = venues.data?.venues ?? [];
  const [picked, setPicked] = useState<string | null>(() => readStore(LAST_VENUE_KEY));
  const summary =
    all.find((v) => v.venueId === picked) ??
    all.find((v) => v.status === "published") ??
    all[0] ??
    null;
  const venueId = summary?.venueId ?? null;
  const pickVenue = (id: string) => {
    setPicked(id);
    writeStore(LAST_VENUE_KEY, id);
    setSpace(null);
  };

  // --- Plan or 3D: the person's last choice; a new person starts in 3D on a wide screen, in Plan otherwise
  const [chosen, setChosen] = useState<Mode | null>(() => {
    const v = readStore(VIEW_KEY);
    return v === "plan" || v === "3d" ? v : null;
  });
  const [no3d, setNo3d] = useState(false);
  const wanted: Mode = chosen ?? (wide && !reduce ? "3d" : "plan");
  const mode: Mode = no3d ? "plan" : wanted;
  const setMode = (m: Mode) => {
    setChosen(m);
    writeStore(VIEW_KEY, m);
  };

  // --- the venue's shape and what is on ---------------------------------------------------------------
  const shape = useVenueModel(venueId);
  const model: VenueModel | null = shape.data?.model ?? null;
  const spaces = useMemo(() => (model ? choosableSpaces(model) : []), [model]);
  const levels = model?.buildings.find((b) => b.levels.length > 1)?.levels ?? [];
  useEffect(() => {
    setLevel(null);
    setExplode(false);
  }, [model]);

  const [isLive, setIsLive] = useState(true);
  const [mountedAt] = useState(() => Date.now());
  const [zoneKnown, setZoneKnown] = useState<string | null>(null);
  const zone = zoneKnown ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const [sliderHour, setSliderHour] = useState<number>(() => sliderNow(zone));
  const [settled, setSettled] = useState(sliderHour);
  useEffect(() => {
    const id = setTimeout(() => setSettled(sliderHour), SETTLE_MS);
    return () => clearTimeout(id);
  }, [sliderHour]);
  const at = isLive ? "now" : momentToday(settled, zone);
  const live = useVenueLive(model ? venueId : null, at);
  const data = live.data && live.data.venueId === venueId ? live.data : undefined;
  useEffect(() => {
    if (data?.timeZone) setZoneKnown(data.timeZone);
  }, [data?.timeZone]);
  // While Live, the slider shows the academy's own clock (its zone arrives with the first answer).
  useEffect(() => {
    if (!isLive) return;
    setSliderHour(sliderNow(zone));
    const id = setInterval(() => setSliderHour(sliderNow(zone)), 60_000);
    return () => clearInterval(id);
  }, [isLive, zone]);

  const words: Words = useMemo(
    () => ({
      live: t("console.venue.word.live"),
      next: t("console.venue.word.next"),
      hired: t("console.venue.word.hired"),
      clash: t("console.venue.word.clash"),
      free: t("console.venue.word.free"),
      closed: t("console.venue.word.closed"),
    }),
    [t],
  );
  const engine = useMemo(() => toEngineLive(data, formatTime, words.hired), [data, words.hired]);
  const counted = data?.checkInsCounted ?? false;
  const groups = useMemo(() => groupSpaces(spaces, data ?? null), [spaces, data]);
  const nameOf = useCallback(
    (id: string) => model?.spaces.find((s) => s.id === id)?.name ?? id,
    [model],
  );
  const detailOf = useCallback(
    (id: string) => chipDetail(id, engine, words, counted, t),
    [engine, words, counted, t],
  );
  const planChip = useCallback(
    (id: string) => {
      const d = detailOf(id);
      return d ? `${nameOf(id)} · ${d}` : null;
    },
    [detailOf, nameOf],
  );
  const sceneHour = isLive ? hourIn(data?.at ?? mountedAt, zone) : settled;
  const momentLabel = isLive ? t("console.venue.now.live") : hhmm(sliderHour);
  const select = (id: string | null) => {
    setSpace(id);
    const sp = id ? model?.spaces.find((x) => x.id === id) : null;
    if (sp && sp.level != null && levels.length && level !== null && level !== sp.level)
      setLevel(sp.level);
    if (id) {
      setTab("details");
      if (!asideOpen) openAside(true);
    }
  };
  const chosenSpace = selected ? (model?.spaces.find((s) => s.id === selected) ?? null) : null;
  const levelName =
    chosenSpace && chosenSpace.level != null ? (levels[chosenSpace.level]?.name ?? null) : null;

  const view = useRef<VenueView | null>(null);

  // --- panels: docked, pushing the surface; never under 640 px of surface (W5) -------------------------
  const roomy = useMediaQuery(`(min-width: ${RAIL + LIST_W + ASIDE_W + SURFACE_MIN}px)`);
  const openList = (v: boolean) => {
    setListOpen(v);
    if (v && !roomy) setAsideOpen(false);
  };
  function openAside(v: boolean) {
    setAsideOpen(v);
    if (v && !roomy) setListOpen(false);
  }
  // On a narrow screen both panels never stay open together: the surface keeps its 640 px (W5).
  useEffect(() => {
    if (!roomy && listOpen && asideOpen) setListOpen(false);
  }, [roomy, listOpen, asideOpen, setListOpen]);

  const surfaceTitle = t("console.venue.surface", { venue: summary?.name ?? "" });
  const stale = live.isError && Boolean(data);
  const brand = branding?.color ? { accent: branding.color, name: branding.name } : undefined;

  // --- the surface -------------------------------------------------------------------------------------
  let surface: ReactNode;
  if (venues.isError)
    surface = <ErrorState error={venues.error} onRetry={() => void venues.refetch()} />;
  else if (venues.isLoading || (venueId && shape.isLoading))
    surface = (
      <p className="m-auto type-heading-sm" role="status">
        {t("console.venue.loading")}
      </p>
    );
  else if (!summary)
    surface = (
      <EmptyState
        action={
          <Button
            size="sm"
            variant="secondary"
            onPress={() => void navigate("/academy/facilities")}
          >
            {t("console.venue.empty.facilities")}
          </Button>
        }
        pictogram="venue"
        title={t("console.venue.none.title")}
        why={t("console.venue.none.why")}
      />
    );
  else if (shape.isError)
    surface = <ErrorState error={shape.error} onRetry={() => void shape.refetch()} />;
  else if (!model)
    surface = (
      <EmptyState
        action={
          summary.canManage ? (
            <Button
              size="sm"
              variant="primary"
              onPress={() => void navigate(`/academy/facilities/venues/${summary.venueId}/edit`)}
            >
              <Pencil aria-hidden className="size-4" />
              {t("console.venue.empty.draw")}
            </Button>
          ) : undefined
        }
        pictogram="venue"
        title={t("console.venue.empty.title", { venue: summary.name })}
        why={
          summary.canManage
            ? t("console.venue.empty.whyManager")
            : t("console.venue.empty.whyOthers")
        }
      />
    );
  else if (mode === "3d")
    surface = (
      <div className="relative h-full min-h-0 w-full">
        <LazyLive3D
          brand={brand}
          detailOf={detailOf}
          hour={sceneHour}
          hovered={hovered}
          labelOf={nameOf}
          levels={{ explode, isolate: levels.length && !explode ? level : null }}
          live={engine}
          model={model}
          reducedMotion={reduce}
          selected={selected}
          onHover={setHovered}
          onSelect={select}
          onUnavailable={() => setNo3d(true)}
          onView={(v) => {
            view.current = v;
          }}
        />
        {/* controls: bottom end corner, one stack (W8) */}
        <div className="absolute bottom-3 end-3 flex flex-col gap-1 rounded-surface border border-separator bg-overlay p-1 shadow-[var(--overlay-shadow)]">
          {(
            [
              ["zoomIn", Plus, () => view.current?.zoomBy(0.7)],
              ["zoomOut", Minus, () => view.current?.zoomBy(1.4)],
              ["fit", ArrowsExpand, () => view.current?.fitAll()],
              ["north", Compass, () => view.current?.resetNorth()],
            ] as const
          ).map(([k, Icon, run]) => (
            <Tooltip key={k} delay={300}>
              <Button
                isIconOnly
                aria-label={t(`console.venueBench.control.${k}`)}
                size="sm"
                variant="ghost"
                onPress={run}
              >
                <Icon aria-hidden className="size-4" />
              </Button>
              <Tooltip.Content placement="start">
                {t(`console.venueBench.control.${k}`)}
              </Tooltip.Content>
            </Tooltip>
          ))}
        </div>
      </div>
    );
  else
    surface = (
      <div className="relative h-full min-h-0 w-full">
        <VenuePlan
          ariaLabel={surfaceTitle}
          chip={planChip}
          hovered={hovered}
          label={nameOf}
          level={levels.length ? (level ?? 0) : 0}
          live={engine}
          model={model}
          selected={selected}
          onHover={setHovered}
          onSelect={select}
        />
        <span className="pointer-events-none absolute bottom-3 start-3 rounded-control bg-overlay px-2 py-1 type-caption text-muted">
          {t("console.venueBench.planScale", { w: model.plot.size[0], d: model.plot.size[1] })}
        </span>
      </div>
    );

  return (
    <div className="flex h-full min-h-0 w-full" data-testid="venue-live">
      {/* the list twin of the surface (W5, W9) */}
      {listOpen && model ? (
        <aside
          aria-label={t("console.venue.spacesList")}
          className="flex h-full w-80 shrink-0 flex-col border-e border-separator bg-surface"
        >
          <LiveList
            counted={counted}
            groups={groups}
            levelNames={levels.map((l) => l.name)}
            live={engine}
            selected={selected}
            words={words}
            onHover={setHovered}
            onSelect={select}
          />
        </aside>
      ) : null}

      {/* the surface column */}
      <section aria-label={surfaceTitle} className="flex min-w-0 flex-1 flex-col">
        <div className="flex h-12 shrink-0 items-center gap-2 border-b border-separator px-2">
          <Tooltip delay={300}>
            <Button
              isIconOnly
              aria-expanded={listOpen}
              aria-label={t("console.venue.toggleList")}
              isDisabled={!model}
              size="sm"
              variant="ghost"
              onPress={() => openList(!listOpen)}
            >
              <LayoutSideContentLeft aria-hidden className="size-4 rtl:-scale-x-100" />
            </Button>
            <Tooltip.Content>{t("console.venue.toggleList")}</Tooltip.Content>
          </Tooltip>
          {all.length > 1 ? (
            <Dropdown>
              <Button size="sm" variant="secondary" data-testid="venue-picker">
                <span className="max-w-56 truncate">{summary?.name}</span>
              </Button>
              <Dropdown.Popover placement="bottom start">
                <Dropdown.Menu
                  aria-label={t("console.venue.pickVenue")}
                  onAction={(k) => pickVenue(String(k))}
                >
                  {all.map((v) => (
                    <Dropdown.Item key={v.venueId} id={v.venueId} textValue={v.name}>
                      <span className="flex w-full items-center justify-between gap-3">
                        <span>{v.name}</span>
                        {v.status !== "published" ? (
                          <span className="type-caption text-muted">
                            {t(`console.venueBench.status.${v.status}`)}
                          </span>
                        ) : null}
                      </span>
                    </Dropdown.Item>
                  ))}
                </Dropdown.Menu>
              </Dropdown.Popover>
            </Dropdown>
          ) : summary ? (
            <span className="max-w-56 truncate px-1 type-label">{summary.name}</span>
          ) : null}

          <Button
            aria-pressed={isLive}
            data-testid="live-toggle"
            isDisabled={!model}
            size="sm"
            variant={isLive ? "primary" : "secondary"}
            onPress={() => {
              setIsLive(true);
              setSliderHour(sliderNow(zone));
            }}
          >
            <Clock aria-hidden className="size-4" />
            {t("console.venue.live")}
          </Button>
          <div className="ms-1 hidden min-w-36 max-w-64 flex-1 items-center gap-2 sm:flex">
            <Slider
              aria-label={t("console.venue.time")}
              className="w-full"
              isDisabled={!model}
              maxValue={SLIDER_MAX}
              minValue={SLIDER_MIN}
              step={SLIDER_STEP}
              value={sliderHour}
              onChange={(v) => {
                if (typeof v !== "number") return;
                setIsLive(false);
                setSliderHour(v);
              }}
            >
              <Slider.Track>
                <Slider.Fill />
                <Slider.Thumb />
              </Slider.Track>
            </Slider>
            <span className="w-11 shrink-0 font-mono type-caption tabular-nums">
              {hhmm(sliderHour)}
            </span>
          </div>
          {data ? (
            <span
              className={`hidden shrink-0 type-caption tabular-nums lg:inline ${stale ? "text-warning-text" : "text-muted"}`}
              data-testid="updated-at"
            >
              {t("console.venue.updated", { time: formatTime(data.updatedAt) })}
            </span>
          ) : null}
          <span className="flex-1" />
          <ViewSegment
            ariaLabel={t("console.venue.mode")}
            options={[
              { id: "plan", label: t("console.venue.modePlan"), icon: Square },
              { id: "3d", label: t("console.venue.mode3d"), icon: Cube, isDisabled: no3d },
            ]}
            size="sm"
            value={mode}
            onChange={setMode}
          />
          <Tooltip delay={300}>
            <Button
              isIconOnly
              aria-expanded={asideOpen}
              aria-label={t("console.venue.toggleAside")}
              isDisabled={!model}
              size="sm"
              variant="ghost"
              onPress={() => openAside(!asideOpen)}
            >
              <LayoutSideContentRight aria-hidden className="size-4 rtl:-scale-x-100" />
            </Button>
            <Tooltip.Content>{t("console.venue.toggleAside")}</Tooltip.Content>
          </Tooltip>
        </div>

        {no3d && wanted === "3d" ? (
          <p className="border-b border-separator px-4 py-2 type-small text-muted" role="status">
            {t("console.venueBench.no3d")}
          </p>
        ) : null}
        {stale && data ? (
          <div
            className="flex items-center gap-2 border-b border-separator bg-warning/10 px-4 py-2 type-small"
            data-testid="stale-banner"
            role="status"
          >
            <TriangleExclamation aria-hidden className="size-4 shrink-0 text-warning" />
            <span className="min-w-0 flex-1">
              {t("console.venue.stale", { time: formatTime(data.updatedAt) })}
            </span>
            <Button size="sm" variant="secondary" onPress={() => void live.refetch()}>
              <ArrowRotateLeft aria-hidden className="size-4 rtl:-scale-x-100" />
              {t("console.venue.retry")}
            </Button>
          </div>
        ) : null}
        {live.isError && !data && model ? (
          <div className="border-b border-separator px-4">
            <ErrorState compact error={live.error} onRetry={() => void live.refetch()} />
          </div>
        ) : null}

        <div className="relative flex min-h-0 flex-1">
          {surface}
          {model && levels.length ? (
            <div
              aria-label={t("console.venueBench.levels")}
              className="absolute start-3 top-3 flex flex-col gap-1 rounded-surface border border-separator bg-overlay p-1"
              role="group"
            >
              {/* top floor first, as in a lift */}
              {levels
                .map((l, k) => ({ l, k }))
                .reverse()
                .map(({ l, k }) => (
                  <Button
                    key={l.id}
                    isIconOnly
                    aria-label={t("console.venueBench.levelNamed", { name: l.name })}
                    aria-pressed={level === k && !explode}
                    size="sm"
                    variant={level === k && !explode ? "secondary" : "ghost"}
                    onPress={() => {
                      setLevel(k);
                      setExplode(false);
                    }}
                  >
                    {l.short}
                  </Button>
                ))}
              <Button
                aria-label={t("console.venueBench.allLevels")}
                aria-pressed={level === null && !explode}
                size="sm"
                variant={level === null && !explode ? "secondary" : "ghost"}
                onPress={() => {
                  setLevel(null);
                  setExplode(false);
                }}
              >
                {t("console.venueBench.allShort")}
              </Button>
              <Tooltip delay={300}>
                <Button
                  isIconOnly
                  aria-label={t("console.venueBench.liftLevels")}
                  aria-pressed={explode}
                  size="sm"
                  variant={explode ? "secondary" : "ghost"}
                  onPress={() => {
                    setExplode(!explode);
                    setLevel(null);
                  }}
                >
                  <LayersVertical aria-hidden className="size-4" />
                </Button>
                <Tooltip.Content placement="end">
                  {t("console.venueBench.liftLevels")}
                </Tooltip.Content>
              </Tooltip>
            </div>
          ) : null}
        </div>
      </section>

      {/* the aside: Now · Details (W5, W7) */}
      {asideOpen && model ? (
        <aside
          aria-label={t("console.venue.aside")}
          className="flex h-full w-[360px] shrink-0 flex-col border-s border-separator bg-surface"
        >
          <LiveAside
            counted={counted}
            data={data}
            levelName={levelName}
            live={engine}
            momentLabel={momentLabel}
            space={chosenSpace}
            tab={tab}
            words={words}
            onClear={() => select(null)}
            onOpenRecord={() =>
              void navigate(
                `/academy/facilities?facility=${encodeURIComponent(chosenSpace?.resourceId ?? summary?.venueId ?? "")}`,
              )
            }
            onTab={setTab}
          />
        </aside>
      ) : null}
    </div>
  );
}
