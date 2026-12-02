import { useVenueCameras, useVenueLive, useVenueModel, useVenues } from "@academorix/api/react";
import { VenueStrings } from "../venue-strings";
import { choosableSpaces, type VenueModel } from "@academorix/venue";
import type { Quality, VenueView } from "@academorix/venue/scene";
import { useTenant } from "@academorix/tenancy";
import {
  ArrowRotateLeft,
  ArrowsExpand,
  Clock,
  Compass,
  Cube,
  Gear,
  LayersVertical,
  LayoutSideContentLeft,
  LayoutSideContentRight,
  Minus,
  Pencil,
  Plus,
  Square,
  Video,
} from "@gravity-ui/icons";
import { Button, Dropdown, Label, Slider, Tooltip } from "@heroui/react";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useNavigate, useSearchParams } from "react-router";

import { useMediaQuery } from "@/components/dashboard/crud";
import { formatTime } from "@/components/dashboard/datetime";
import { usePersistentFlag } from "@/components/dashboard/layout/page-shell";
import { useShellChrome } from "@/components/dashboard/layout/shell-layout";
import { ViewSegment } from "@/components/dashboard/layout/view-segment";
import { EmptyState } from "@/components/platform/empty-state";
import { Notice as NoticeStrip } from "@/components/platform/notice";
import { ErrorState } from "@/components/platform/error-state";
import { useT } from "@/components/i18n/i18n";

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
  placeAt,
  SLIDER_MAX,
  SLIDER_MIN,
  SLIDER_STEP,
  sliderNow,
  floorAfterChoice,
  isStale,
  toEngineLive,
  type LineWords,
  type Words,
} from "./live-state";
import { LAST_VENUE_KEY, QUALITY_KEY, VIEW_KEY } from "./store";
import { useOnline, useStored } from "./use-stored";
import { useVenueCrumb } from "../use-venue-crumb";
import "../venue-plan.css";

/*
 * The live Venue page (Venue in 3D; VENUE-3D-REQUIREMENTS S1, G7, G8, L1 to L3): the venue as a plan or in
 * 3D with what is on each space, right now or at a moment of today. Work surface (W1 to W12): the rail
 * folds, no page header, one 48 px toolbar (venue, time, Plan / 3D, panels), the list of spaces docked at
 * the start, the aside (Now / Details) at the end, both pushing the surface; the chosen space is in the
 * address (`?space=`). Counts and the name of what is on only: no person is drawn or listed. When a refresh
 * fails, or the browser is offline (queries pause then and never error), the page keeps the last state and
 * says when it was updated (L3). Escape clears the chosen space and the camera returns to the overview (G6).
 * The view, the last venue and the 3D quality are remembered per person and academy (G7, G10).
 */

type Mode = "plan" | "3d" | "levels";
type QualityChoice = Quality | "auto";
const QUALITIES: readonly QualityChoice[] = ["auto", "high", "medium", "low"];
const isQuality = (v: string | null): v is QualityChoice => QUALITIES.includes(v as QualityChoice);
/** Why 3D is not on: the device offers none, the graphics were reset, or the person asked for less motion. */
type NoThreeD = "unavailable" | "lost" | null;
const RAIL = 64;
const LIST_W = 320;
const ASIDE_W = 360;
const SURFACE_MIN = 640;
/** Where Escape belongs to someone else: a field being typed in, a menu, a list, a dialog, a slider. */
const BUSY_TARGET =
  "input,textarea,select,[contenteditable=true],[role=dialog],[role=alertdialog],[role=menu],[role=listbox],[role=slider]";
/** An open menu, popover or dialog anywhere on the page. */
const OPEN_POPUP =
  "[role=menu],[role=listbox],[role=dialog],[role=alertdialog],[aria-haspopup][aria-expanded=true]";
/** How long the slider rests before the moment is fetched. */
const SETTLE_MS = 250;

function VenueLiveBody() {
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
  const [picked, setPicked] = useStored(LAST_VENUE_KEY);
  const summary =
    all.find((v) => v.venueId === picked) ??
    all.find((v) => v.status === "published") ??
    all[0] ??
    null;
  const venueId = summary?.venueId ?? null;
  // Venue cameras (ACA-2832): the Cameras button shows only when the academy has cameras switched on (the server
  // answers not_found otherwise, so the button stays hidden).
  const cameras = useVenueCameras(venueId);
  const pickVenue = (id: string) => {
    setPicked(id);
    setSpace(null);
  };

  // --- the venue's shape and what is on ---------------------------------------------------------------
  const shape = useVenueModel(venueId);
  const model: VenueModel | null = shape.data?.model ?? null;
  const spaces = useMemo(() => (model ? choosableSpaces(model) : []), [model]);
  const levels = model?.buildings.find((b) => b.levels.length > 1)?.levels ?? [];
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- a different venue model resets the floor and explode choices
    setLevel(null);
    setExplode(false);
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- `model` is the trigger: a different venue resets the floor choices
  }, [model]);

  // --- Plan or 3D: the person's last choice; a new person starts in 3D on a wide screen, in Plan otherwise
  const [storedMode, storeMode] = useStored(VIEW_KEY);
  const chosen: Mode | null =
    storedMode === "plan" || storedMode === "3d" || storedMode === "levels" ? storedMode : null;
  const [no3d, setNo3d] = useState<NoThreeD>(null);
  // Reduced motion: 3D is not offered unless the person asks for it in this visit (G11), even when they chose
  // 3D before; the page then says so in one plain line.
  const [asked3d, setAsked3d] = useState(false);
  const noMotion = reduce && !asked3d;
  const wanted: Mode = chosen ?? (wide && !reduce ? "3d" : "plan");
  // a remembered Levels view means plain 3D for a venue with one floor
  const hasLevels = levels.length > 0;
  const mode: Mode = no3d || noMotion ? "plan" : wanted === "levels" && !hasLevels ? "3d" : wanted;
  const why3d: "unavailable" | "lost" | "motion" | null = no3d ?? (noMotion ? "motion" : null);
  // "Levels" is 3D with the floors lifted apart (G7): a view of its own, remembered like Plan and 3D
  const is3d = mode !== "plan";
  const lifted = mode === "levels" || explode;
  const pickView = (v: string) => {
    if (v === "plan") return storeMode("plan");
    setAsked3d(true);
    setLevel(null);
    setExplode(false);
    storeMode(v === "levels" ? "levels" : "3d");
  };
  // putting the floors back together leaves the Levels view for plain 3D
  const liftOff = () => {
    setExplode(false);
    if (mode === "levels") storeMode("3d");
  };
  // 3D quality (G10): the person's choice, remembered; Auto steps down when the frame rate stays low.
  const [storedQuality, storeQuality] = useStored(QUALITY_KEY);
  const quality: QualityChoice = isQuality(storedQuality) ? storedQuality : "auto";

  const [isLive, setIsLive] = useState(true);
  const [mountedAt] = useState(() => Date.now());
  const [zoneKnown, setZoneKnown] = useState<string | null>(null);
  const zone = zoneKnown ?? new Intl.DateTimeFormat().resolvedOptions().timeZone;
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
    // oxlint-disable-next-line react/set-state-in-effect -- the academy's time zone arrives with the first live answer
    if (data?.timeZone) setZoneKnown(data.timeZone);
  }, [data?.timeZone]);
  // While Live, the slider shows the academy's own clock (its zone arrives with the first answer).
  useEffect(() => {
    if (!isLive) return;
    // oxlint-disable-next-line react/set-state-in-effect -- going Live puts the slider on the academy's clock at once, then every minute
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
  const lineWords: LineWords = useMemo(
    () => ({
      hired: words.hired,
      held: t("console.venue.word.held"),
      session: t("console.venue.word.session"),
    }),
    [t, words.hired],
  );
  const engine = useMemo(() => toEngineLive(data, formatTime, lineWords), [data, lineWords]);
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
  const shownAt = isLive ? (data?.at ?? mountedAt) : at;
  const sceneHour = isLive ? hourIn(shownAt, zone) : settled;
  // the sun over the venue's real spot on the date shown, in the academy's own offset (G3)
  const shownDate = placeAt(shownAt, zone);
  const place = useMemo(
    () => ({ date: shownDate.date, utcOffset: shownDate.utcOffset }),
    [shownDate.date, shownDate.utcOffset],
  );
  const momentLabel = isLive ? t("console.venue.now.live") : hhmm(sliderHour);
  const select = (id: string | null) => {
    setSpace(id);
    const sp = id ? model?.spaces.find((x) => x.id === id) : null;
    // A floor shown alone follows the choice. The Plan draws one floor even on "All floors" (the ground), so there
    // a space on another floor brings its floor up; the 3D shows every floor and keeps "All floors".
    setLevel(floorAfterChoice(level, sp?.level, mode === "plan", levels.length > 0));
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

  // Escape clears the chosen space and the camera returns to the overview (G6, W7). It does nothing while the
  // person types, while a menu, list or dialog is open, or when another handler already took the key.
  const clearSelection = useRef(select);
  useEffect(() => {
    clearSelection.current = select;
  });
  useEffect(() => {
    if (!selected) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest(BUSY_TARGET)) return;
      if (document.querySelector(OPEN_POPUP)) return;
      clearSelection.current(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selected]);

  const surfaceTitle = t("console.venue.surface", { venue: summary?.name ?? "" });
  useVenueCrumb(summary?.name);
  // Offline, queries pause and never error (L3): a paused fetch or a browser that says offline is stale too.
  const online = useOnline();
  const offline = !online || live.fetchStatus === "paused";
  const stale = isStale({
    isError: live.isError,
    online,
    fetchStatus: live.fetchStatus,
    hasData: Boolean(data),
  });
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
  else if (is3d)
    surface = (
      <div className="relative h-full min-h-0 w-full">
        <LazyLive3D
          brand={brand}
          detailOf={detailOf}
          hour={sceneHour}
          hovered={hovered}
          labelOf={nameOf}
          levels={{ explode: lifted, isolate: levels.length && !lifted ? level : null }}
          live={engine}
          model={model}
          place={place}
          quality={quality}
          reducedMotion={reduce}
          selected={selected}
          onContextLost={() => setNo3d("lost")}
          onHover={setHovered}
          onSelect={select}
          onUnavailable={() => setNo3d("unavailable")}
          onView={(v) => {
            view.current = v;
          }}
        />
        {/* controls: bottom end corner, one stack (W8) */}
        <div className="absolute bottom-3 end-3 flex flex-col gap-1 rounded-surface border border-separator bg-overlay p-1 shadow-[var(--overlay-shadow)]">
          {/* oxlint-disable react/refs -- the zoom buttons read the view ref when pressed, never while rendering */}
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
          {/* oxlint-enable react/refs */}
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
        {/* One 48 px row while it fits; with the list and the side panel open on a laptop the
            surface column is narrower than the controls, so the row wraps instead of running the
            slider, Plan / 3D / Levels and the panel toggle over each other and into the panel. */}
        <div className="flex min-h-12 shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b border-separator px-2 py-1.5">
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
          {cameras.isSuccess ? (
            <Button
              size="sm"
              variant="ghost"
              onPress={() => void navigate(`/venue/cameras?venue=${venueId ?? ""}`)}
            >
              <Video aria-hidden className="size-4" />
              {t("console.venueCameras.liveButton")}
            </Button>
          ) : null}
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
              className={`shrink-0 type-caption tabular-nums ${stale ? "text-warning-text" : "text-muted"}`}
              data-testid="updated-at"
            >
              {/* every width: the full words from sm up, the time alone on a phone (the words stay for a screen reader) */}
              <span className="max-sm:sr-only">
                {t("console.venue.updated", { time: formatTime(data.updatedAt) })}
              </span>
              <span aria-hidden className="sm:hidden">
                {formatTime(data.updatedAt)}
              </span>
            </span>
          ) : null}
          <span className="flex-1" />
          <span className="flex shrink-0 items-center gap-2 ms-auto">
            <ViewSegment
              ariaLabel={t("console.venue.mode")}
              options={[
                { id: "plan", label: t("console.venue.modePlan"), icon: Square },
                {
                  id: "3d",
                  label: t("console.venue.mode3d"),
                  icon: Cube,
                  isDisabled: Boolean(no3d),
                },
                ...(levels.length > 1
                  ? [
                      {
                        id: "levels",
                        label: t("console.venue.modeLevels"),
                        icon: LayersVertical,
                        isDisabled: Boolean(no3d),
                      },
                    ]
                  : []),
              ]}
              size="sm"
              value={mode === "plan" ? "plan" : lifted ? "levels" : "3d"}
              onChange={pickView}
            />
            {is3d ? (
              <Dropdown>
                <Button
                  isIconOnly
                  aria-label={t("console.venue.quality")}
                  data-testid="venue-quality"
                  size="sm"
                  variant="ghost"
                >
                  <Gear aria-hidden className="size-4" />
                </Button>
                <Dropdown.Popover placement="bottom end">
                  <Dropdown.Menu
                    aria-label={t("console.venue.quality")}
                    selectedKeys={new Set([quality])}
                    selectionMode="single"
                    onAction={(k) => {
                      const v = String(k);
                      if (isQuality(v)) storeQuality(v);
                    }}
                  >
                    {QUALITIES.map((q) => (
                      <Dropdown.Item key={q} id={q} textValue={t(`console.venue.quality.${q}`)}>
                        <Label>{t(`console.venue.quality.${q}`)}</Label>
                        <Dropdown.ItemIndicator />
                      </Dropdown.Item>
                    ))}
                  </Dropdown.Menu>
                </Dropdown.Popover>
              </Dropdown>
            ) : null}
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
          </span>
        </div>

        {why3d ? (
          <p
            className="border-b border-separator px-4 py-2 type-small text-muted"
            data-testid="no-3d"
            role="status"
          >
            {why3d === "unavailable"
              ? t("console.venueBench.no3d")
              : why3d === "lost"
                ? t("console.venue.contextLost")
                : t("console.venue.noMotion3d")}
          </p>
        ) : null}
        {stale && data ? (
          <NoticeStrip
            actions={
              online ? (
                <Button size="sm" variant="secondary" onPress={() => void live.refetch()}>
                  <ArrowRotateLeft aria-hidden className="size-4 rtl:-scale-x-100" />
                  {t("console.venue.retry")}
                </Button>
              ) : null
            }
            data-testid="stale-banner"
            kind="warning"
            layout="banner"
            role="status"
          >
            {offline && !live.isError
              ? t("console.venue.offline", { time: formatTime(data.updatedAt) })
              : t("console.venue.stale", { time: formatTime(data.updatedAt) })}
          </NoticeStrip>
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
                    aria-pressed={level === k && !lifted}
                    size="sm"
                    variant={level === k && !lifted ? "secondary" : "ghost"}
                    onPress={() => {
                      setLevel(k);
                      liftOff();
                    }}
                  >
                    {l.short}
                  </Button>
                ))}
              <Button
                aria-label={t("console.venueBench.allLevels")}
                aria-pressed={level === null && !lifted}
                size="sm"
                variant={level === null && !lifted ? "secondary" : "ghost"}
                onPress={() => {
                  setLevel(null);
                  liftOff();
                }}
              >
                {t("console.venueBench.allShort")}
              </Button>
              <Tooltip delay={300}>
                <Button
                  isIconOnly
                  aria-label={t("console.venueBench.liftLevels")}
                  aria-pressed={lifted}
                  size="sm"
                  variant={lifted ? "secondary" : "ghost"}
                  onPress={() => {
                    if (lifted) liftOff();
                    else setExplode(true);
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
            lineWords={lineWords}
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

/** The view, with the Venue strings (`console.venue*`, a catalogue part) loaded for its language first. */
export function VenueLiveView() {
  return (
    <VenueStrings>
      <VenueLiveBody />
    </VenueStrings>
  );
}
