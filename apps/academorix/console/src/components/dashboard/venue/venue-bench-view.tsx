import { VenueStrings } from "./venue-strings";
import {
  usePublishVenue,
  useSaveVenueDraft,
  useVenueModel,
  useVenues,
} from "@academorix/api/react";
import type { VenueStatus } from "@academorix/api";
import type { Id } from "@academorix/domain";
import {
  checkPins,
  checkVenue,
  choosableSpaces,
  kindOf,
  parseVenueModel,
  SAMPLE_VENUES,
  sampleVenue,
  tally,
  type CheckResult,
  type VenueModel,
} from "@academorix/venue";
import type { Quality, SceneCounts, VenueView } from "@academorix/venue/scene";
import {
  CircleCheckFill,
  CircleInfo,
  CircleXmarkFill,
  Compass,
  Copy,
  Cube,
  Ellipsis,
  Gear,
  LayersVertical,
  LayoutColumns,
  LayoutSideContentLeft,
  LayoutSideContentRight,
  Minus,
  Pencil,
  Plus,
  Square,
  ArrowsExpand,
  TriangleExclamationFill,
  Xmark,
} from "@gravity-ui/icons";
import {
  Button,
  Chip,
  Dropdown,
  Label,
  Separator,
  Slider,
  Tabs,
  TextArea,
  TextField,
  Tooltip,
} from "@heroui/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";

import { useMediaQuery } from "@/components/dashboard/crud";
import { usePersistentFlag } from "@/components/dashboard/layout/page-shell";
import { useShellChrome } from "@/components/dashboard/layout/shell-layout";
import { useUrlView, ViewSegment } from "@/components/dashboard/layout/view-segment";
import { ErrorState } from "@/components/platform/error-state";
import { notify } from "@/components/platform/notify";
import { useT } from "@/components/i18n/i18n";

import { floorAfterChoice } from "./live/live-state";
import { useStored } from "./live/use-stored";
import { LazyVenue3D } from "./venue-3d";
import { VenuePlan } from "./venue-plan";
import { benchPlace } from "./wall/bench-place";
import "./venue-plan.css";

/*
 * The Venue bench (Venue in 3D, step 1; VENUE-3D-REQUIREMENTS 9.3): a developer tool that opens any venue of
 * the academy (its published shape, or the draft for a manager) or a sample or a pasted model, and shows the
 * Plan and the 3D scene side by side with that venue's own checks: sizes, overlaps, links, every space
 * clickable, the frame rate. It follows the work-surface layout (W1 to W12): the rail folds, no page header,
 * one 48 px toolbar, the list of spaces docked at the start and the aside (Checks · Details · Model) at the
 * end, both pushing the surface; details open in the aside; controls at the bottom end corner of the 3D.
 *
 * Sources and the space chosen are in the address (`?venue=sample:downtown|res_…|pasted`, `&space=`,
 * `&view=`, `&tab=`). Places only: no person, booking or count is drawn here.
 */

type Mode = "side" | "plan" | "3d";
type Tab = "checks" | "details" | "model";
const MODES: Mode[] = ["side", "plan", "3d"];
const TABS: Tab[] = ["checks", "details", "model"];
const DEFAULT_SOURCE = "sample:downtown";
const RAIL = 64;
const LIST_W = 320;
const ASIDE_W = 360;
const SURFACE_MIN = 640;

/** The bench keeps its own 3D quality choice, apart from the live page's. */
const BENCH_QUALITY_KEY = "academorix.venueBench.quality";
type QualityChoice = Quality | "auto";
const QUALITIES: readonly QualityChoice[] = ["auto", "high", "medium", "low"];
const isQuality = (v: string | null): v is QualityChoice => QUALITIES.includes(v as QualityChoice);

const hhmm = (h: number) =>
  `${String(Math.floor(h)).padStart(2, "0")}:${String(Math.round((h % 1) * 60)).padStart(2, "0")}`;

function VenueBenchBody() {
  const t = useT();
  const wide = useMediaQuery("(min-width: 1024px)");
  useShellChrome("canvas", wide);
  const reduce = useMediaQuery("(prefers-reduced-motion: reduce)");
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const source = params.get("venue") ?? DEFAULT_SOURCE;
  const selected = params.get("space");
  const setParam = (k: string, v: string | null) =>
    setParams(
      (p) => {
        const n = new URLSearchParams(p);
        if (v == null) n.delete(k);
        else n.set(k, v);
        return n;
      },
      { replace: true },
    );
  const [mode, setMode] = useUrlView<Mode>("view", MODES, reduce ? "plan" : "side");
  const [tab, setTab] = useUrlView<Tab>("tab", TABS, "checks");
  const [copy, setCopy] = useUrlView<"live" | "draft">("copy", ["live", "draft"], "live");
  const [listOpen, setListOpen] = usePersistentFlag("academorix.venueBench.list", true);
  const [asideOpen, setAsideOpen] = usePersistentFlag("academorix.venueBench.aside", true);
  const [hovered, setHovered] = useState<string | null>(null);
  const [hour, setHour] = useState(17);
  /** The floor shown alone (null = every floor). */
  const [level, setLevel] = useState<number | null>(null);
  const [explode, setExplode] = useState(false);
  const [pasted, setPasted] = useState<VenueModel | null>(null);

  // --- where the model comes from -----------------------------------------------------------------
  const venues = useVenues();
  const academyId = source.startsWith("res_") ? (source as Id<"resource">) : null;
  const summary = venues.data?.venues.find((v) => v.venueId === academyId) ?? null;
  const shape = useVenueModel(academyId, {
    draft: copy === "draft" && Boolean(summary?.canManage),
  });
  const model: VenueModel | null = useMemo(() => {
    if (source.startsWith("sample:")) return sampleVenue(source.slice(7))?.model ?? null;
    if (source === "pasted") return pasted;
    return shape.data?.model ?? null;
  }, [source, pasted, shape.data]);
  const sourceLabel = source.startsWith("sample:")
    ? (sampleVenue(source.slice(7))?.label ?? source)
    : source === "pasted"
      ? t("console.venueBench.pastedVenue")
      : (summary?.name ?? t("console.venueBench.venue"));

  const schedule = shape.data?.scheduleSpaces ?? null;
  const checks = useMemo(
    () =>
      model
        ? checkVenue(
            model,
            academyId && schedule
              ? schedule.map((s) => ({ id: s.id, name: s.name, kind: s.kind }))
              : null,
          )
        : [],
    [model, academyId, schedule],
  );
  const counts = tally(checks);
  const pins = useMemo(() => (model ? checkPins(model, checks) : []), [model, checks]);
  const spaces = useMemo(() => (model ? choosableSpaces(model) : []), [model]);
  const levels = model?.buildings.find((b) => b.levels.length > 1)?.levels ?? [];
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- a different venue model resets the floor and explode choices
    setLevel(null);
    setExplode(false);
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- `model` is the trigger: a different venue resets the floor choices
  }, [model]);
  const nameOf = (id: string) => model?.spaces.find((s) => s.id === id)?.name ?? id;
  const select = (id: string | null) => {
    setParam("space", id);
    const sp = id ? model?.spaces.find((x) => x.id === id) : null;
    // The Plan draws one floor even on "All floors" (the ground): a space on another floor brings its floor up;
    // the 3D shows every floor and keeps "All floors".
    setLevel(floorAfterChoice(level, sp?.level, !show3d, levels.length > 0));
    if (id) {
      setTab("details");
      if (!asideOpen) openAside(true);
    }
  };

  // --- 3D view handle and the bench's measurements --------------------------------------------------
  const view = useRef<VenueView | null>(null);
  const [no3d, setNo3d] = useState(false);
  /** The graphics were reset under the page (rather than the device offering none): the line says so. */
  const [lost, setLost] = useState(false);
  // 3D quality (G10): the person's choice, remembered for the bench; Auto steps down on a slow frame rate.
  const [storedQuality, storeQuality] = useStored(BENCH_QUALITY_KEY);
  const quality: QualityChoice = isQuality(storedQuality) ? storedQuality : "auto";
  // The sun over the venue's real spot at the clock the bench shows (G3).
  const pinLat = model?.plot.pin?.lat;
  const pinLng = model?.plot.pin?.lng;
  const [mountedAt] = useState(() => new Date());
  const place = useMemo(
    () =>
      benchPlace(pinLat == null || pinLng == null ? null : { lat: pinLat, lng: pinLng }, mountedAt),
    [pinLat, pinLng, mountedAt],
  );
  const [build, setBuild] = useState<{ buildMs: number; counts: SceneCounts } | null>(null);
  const [fps, setFps] = useState<number | null>(null);
  const [measured, setMeasured] = useState<{ median: number; worst: number } | null>(null);
  const [measuring, setMeasuring] = useState(false);
  const [clicks, setClicks] = useState<{ tested: number; found: number; missed: string[] } | null>(
    null,
  );
  const show3d = mode !== "plan" && !no3d;
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- a different venue model clears the old measurements
    setClicks(null);
    setMeasured(null);
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- `model` is the trigger: a different venue clears the old measurements
  }, [model]);
  useEffect(() => {
    if (!show3d) return;
    const id = setInterval(() => setFps(view.current ? view.current.fps() : null), 1000);
    return () => clearInterval(id);
  }, [show3d]);

  // --- panels: docked, pushing the surface; never under 640 px of surface (W5) ----------------------
  const roomy = useMediaQuery(`(min-width: ${RAIL + LIST_W + ASIDE_W + SURFACE_MIN}px)`);
  const openList = (v: boolean) => {
    setListOpen(v);
    if (v && !roomy) setAsideOpen(false);
  };
  const openAside = (v: boolean) => {
    setAsideOpen(v);
    if (v && !roomy) setListOpen(false);
  };
  useEffect(() => {
    if (!roomy && listOpen && asideOpen) setListOpen(false);
  }, [roomy, listOpen, asideOpen, setListOpen]);

  // Escape clears the selection (W7)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        e.key === "Escape" &&
        selected &&
        !(e.target as HTMLElement | null)?.closest("input,textarea,[role=dialog],[role=menu]")
      )
        select(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // --- writes (academy venues, managers only: the server's canManage) -------------------------------
  const save = useSaveVenueDraft();
  const publish = usePublishVenue();
  async function applySample(key: string) {
    const s = sampleVenue(key);
    if (!academyId || !s || !shape.data) return;
    try {
      await save.mutateAsync({
        venueId: academyId,
        draftVersion: shape.data.draftVersion,
        model: s.model,
      });
      setCopy("draft");
      notify.success(t("console.venueBench.draftSaved"));
    } catch (e) {
      notify.apiError(e);
    }
  }
  async function publishDraft() {
    if (!academyId || !shape.data) return;
    try {
      await publish.mutateAsync({ venueId: academyId, draftVersion: shape.data.draftVersion });
      setCopy("live");
      notify.success(t("console.venueBench.published"));
    } catch (e) {
      notify.apiError(e);
    }
  }

  const surfaceTitle = t("console.venueBench.surface", { venue: sourceLabel });
  const planPane = model ? (
    <div className="relative h-full min-h-0 w-full">
      <VenuePlan
        ariaLabel={t("console.venueBench.planOf", { venue: sourceLabel })}
        hovered={hovered}
        label={(id) => nameOf(id)}
        level={levels.length ? (level ?? 0) : 0}
        model={model}
        pins={pins}
        selected={selected}
        onHover={setHovered}
        onSelect={select}
      />
      <span className="pointer-events-none absolute bottom-3 start-3 rounded-control bg-overlay px-2 py-1 type-caption text-muted">
        {t("console.venueBench.planScale", { w: model.plot.size[0], d: model.plot.size[1] })}
      </span>
    </div>
  ) : null;

  const threePane = model ? (
    <div className="relative h-full min-h-0 w-full">
      <LazyVenue3D
        hour={hour}
        hovered={hovered}
        labelOf={nameOf}
        levels={{ explode, isolate: levels.length && !explode ? level : null }}
        model={model}
        place={place}
        quality={quality}
        reducedMotion={reduce}
        selected={selected}
        onContextLost={() => {
          setLost(true);
          setNo3d(true);
        }}
        onHover={setHovered}
        onSelect={select}
        onUnavailable={() => setNo3d(true)}
        onView={(v, b) => {
          view.current = v;
          if (b) setBuild(b);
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
  ) : null;

  return (
    <div className="flex h-full min-h-0 w-full" data-testid="venue-bench">
      {/* the list twin of the surface (W5, W9) */}
      {listOpen ? (
        <aside
          aria-label={t("console.venueBench.spacesList")}
          className="flex h-full w-80 shrink-0 flex-col border-e border-separator bg-surface"
        >
          <div className="flex h-12 items-center justify-between px-4">
            <span className="type-label">
              {t("console.venueBench.spacesCount", { n: spaces.length })}
            </span>
          </div>
          <ul className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-1.5 pb-3">
            {spaces.map((s) => {
              const sel = selected === s.id;
              return (
                <li key={s.id}>
                  <Button
                    aria-current={sel ? "true" : undefined}
                    className="h-auto w-full justify-start py-2 text-start data-[current=true]:bg-[var(--surface-selected)]"
                    data-current={sel}
                    data-testid={`space-row-${s.id}`}
                    variant={sel ? "secondary" : "ghost"}
                    onBlur={() => setHovered(null)}
                    onFocus={() => setHovered(s.id)}
                    onHoverEnd={() => setHovered(null)}
                    onHoverStart={() => setHovered(s.id)}
                    onPress={() => select(s.id)}
                  >
                    <span className="flex min-w-0 flex-1 flex-col items-start">
                      <span className="truncate type-body">{s.name}</span>
                      <span className="truncate type-caption text-muted">
                        {levels.length && s.level != null
                          ? `${levels[s.level]?.name ?? ""} · `
                          : ""}
                        {kindOf(s.kind).label} · {s.rect[2]} x {s.rect[3]} m
                      </span>
                    </span>
                    {sel ? (
                      <CircleCheckFill aria-hidden className="size-4 shrink-0 text-accent" />
                    ) : null}
                  </Button>
                </li>
              );
            })}
          </ul>
        </aside>
      ) : null}

      {/* the surface column */}
      <section aria-label={surfaceTitle} className="flex min-w-0 flex-1 flex-col">
        <div className="flex h-12 shrink-0 items-center gap-2 border-b border-separator px-2">
          <Tooltip delay={300}>
            <Button
              isIconOnly
              aria-expanded={listOpen}
              aria-label={t("console.venueBench.toggleList")}
              size="sm"
              variant="ghost"
              onPress={() => openList(!listOpen)}
            >
              <LayoutSideContentLeft aria-hidden className="size-4 rtl:-scale-x-100" />
            </Button>
            <Tooltip.Content>{t("console.venueBench.toggleList")}</Tooltip.Content>
          </Tooltip>
          <Dropdown>
            <Button size="sm" variant="secondary" data-testid="venue-picker">
              <span className="max-w-56 truncate">{sourceLabel}</span>
            </Button>
            <Dropdown.Popover placement="bottom start">
              <Dropdown.Menu
                aria-label={t("console.venueBench.pickVenue")}
                onAction={(k) => {
                  setParam("venue", String(k));
                  setParam("space", null);
                  setCopy("live");
                }}
              >
                <Dropdown.Section aria-label={t("console.venueBench.academyVenues")}>
                  {(venues.data?.venues ?? []).map((v) => (
                    <Dropdown.Item key={v.venueId} id={v.venueId} textValue={v.name}>
                      <span className="flex w-full items-center justify-between gap-3">
                        <span>{v.name}</span>
                        <span className="type-caption text-muted">
                          {t(`console.venueBench.status.${v.status}`)}
                        </span>
                      </span>
                    </Dropdown.Item>
                  ))}
                </Dropdown.Section>
                <Separator />
                <Dropdown.Section aria-label={t("console.venueBench.samples")}>
                  {SAMPLE_VENUES.map((s) => (
                    <Dropdown.Item key={s.key} id={`sample:${s.key}`} textValue={s.label}>
                      <span className="flex w-full items-center justify-between gap-3">
                        <span>{s.label}</span>
                        <span className="type-caption text-muted">
                          {t("console.venueBench.sample")}
                        </span>
                      </span>
                    </Dropdown.Item>
                  ))}
                </Dropdown.Section>
              </Dropdown.Menu>
            </Dropdown.Popover>
          </Dropdown>
          {academyId && summary?.canManage ? (
            <Button
              data-testid="edit-venue"
              size="sm"
              variant="secondary"
              onPress={() => void navigate(`/academy/facilities/venues/${academyId}/edit`)}
            >
              <Pencil aria-hidden className="size-4" />
              {t("console.venueBench.edit")}
            </Button>
          ) : null}
          {summary?.canManage && summary.status !== "not_set_up" ? (
            <ViewSegment
              ariaLabel={t("console.venueBench.copy")}
              options={[
                { id: "live", label: t("console.venueBench.copyLive") },
                { id: "draft", label: t("console.venueBench.copyDraft") },
              ]}
              size="sm"
              value={copy}
              onChange={setCopy}
            />
          ) : null}
          <div className="ms-2 hidden min-w-40 max-w-64 flex-1 items-center gap-2 md:flex">
            <Slider
              aria-label={t("console.venueBench.time")}
              className="w-full"
              maxValue={23.5}
              minValue={5}
              step={0.25}
              value={hour}
              onChange={(v) => typeof v === "number" && setHour(v)}
            >
              <Slider.Track>
                <Slider.Fill />
                <Slider.Thumb />
              </Slider.Track>
            </Slider>
            <span className="w-11 shrink-0 font-mono type-caption tabular-nums">{hhmm(hour)}</span>
          </div>
          <span className="flex-1" />
          <ViewSegment
            ariaLabel={t("console.venueBench.mode")}
            options={[
              { id: "side", label: t("console.venueBench.modeSide"), icon: LayoutColumns },
              { id: "plan", label: t("console.venueBench.modePlan"), icon: Square },
              { id: "3d", label: t("console.venueBench.mode3d"), icon: Cube, isDisabled: no3d },
            ]}
            size="sm"
            value={mode}
            onChange={setMode}
          />
          {show3d ? (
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
          <Dropdown>
            <Button isIconOnly aria-label={t("console.venueBench.more")} size="sm" variant="ghost">
              <Ellipsis aria-hidden className="size-4" />
            </Button>
            <Dropdown.Popover placement="bottom end">
              <Dropdown.Menu
                aria-label={t("console.venueBench.more")}
                onAction={(k) => {
                  if (k === "copy" && model) {
                    void navigator.clipboard
                      .writeText(JSON.stringify(model, null, 2))
                      .then(() => notify.success(t("console.venueBench.copied")))
                      .catch(() => notify.warning(t("console.venueBench.copyFailed")));
                  }
                  if (k === "paste") {
                    setTab("model");
                    openAside(true);
                  }
                }}
              >
                <Dropdown.Item
                  id="copy"
                  isDisabled={!model}
                  textValue={t("console.venueBench.copyJson")}
                >
                  <span className="flex items-center gap-2">
                    <Copy aria-hidden className="size-4" />
                    {t("console.venueBench.copyJson")}
                  </span>
                </Dropdown.Item>
                <Dropdown.Item id="paste" textValue={t("console.venueBench.pasteJson")}>
                  {t("console.venueBench.pasteJson")}
                </Dropdown.Item>
              </Dropdown.Menu>
            </Dropdown.Popover>
          </Dropdown>
          <Tooltip delay={300}>
            <Button
              isIconOnly
              aria-expanded={asideOpen}
              aria-label={t("console.venueBench.toggleAside")}
              size="sm"
              variant="ghost"
              onPress={() => openAside(!asideOpen)}
            >
              <LayoutSideContentRight aria-hidden className="size-4 rtl:-scale-x-100" />
            </Button>
            <Tooltip.Content>{t("console.venueBench.toggleAside")}</Tooltip.Content>
          </Tooltip>
        </div>

        {no3d && mode !== "plan" ? (
          <p
            className="border-b border-separator px-4 py-2 type-small text-muted"
            data-testid="no-3d"
            role="status"
          >
            {lost ? t("console.venue.contextLost") : t("console.venueBench.no3d")}
          </p>
        ) : null}

        <div className="relative flex min-h-0 flex-1">
          {!model && academyId && (venues.isError || shape.isError) ? (
            // a failed load is not "not set up": say so and offer the retry
            <div className="flex flex-1 items-center justify-center p-8">
              <ErrorState
                error={venues.isError ? venues.error : shape.error}
                onRetry={() => void (venues.isError ? venues.refetch() : shape.refetch())}
              />
            </div>
          ) : !model ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
              <p className="type-heading-sm">
                {academyId && shape.isLoading
                  ? t("console.venueBench.loading")
                  : t("console.venueBench.notSetUp", { venue: sourceLabel })}
              </p>
              {academyId && summary?.canManage && !shape.isLoading ? (
                <SampleMenu label={t("console.venueBench.startFromSample")} onPick={applySample} />
              ) : null}
            </div>
          ) : (
            <>
              {mode !== "3d" || no3d ? (
                <div
                  className={`min-w-0 ${show3d ? "flex-1 border-e border-separator" : "flex-1"}`}
                >
                  {planPane}
                </div>
              ) : null}
              {show3d ? <div className="min-w-0 flex-1">{threePane}</div> : null}
              {levels.length ? (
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
            </>
          )}
        </div>
      </section>

      {/* the aside: Checks · Details · Model (W5, W7) */}
      {asideOpen ? (
        <aside
          aria-label={t("console.venueBench.aside")}
          className="flex h-full w-[360px] shrink-0 flex-col border-s border-separator bg-surface"
        >
          <Tabs
            className="flex min-h-0 flex-1 flex-col"
            selectedKey={tab}
            onSelectionChange={(k) => setTab(k as Tab)}
          >
            <Tabs.List aria-label={t("console.venueBench.aside")} className="h-12 shrink-0 px-2">
              <Tabs.Tab id="checks">
                {t("console.venueBench.tab.checks")}
                {counts.fail ? (
                  <span className="ms-1 tabular-nums text-danger">{counts.fail}</span>
                ) : null}
              </Tabs.Tab>
              <Tabs.Tab id="details">{t("console.venueBench.tab.details")}</Tabs.Tab>
              <Tabs.Tab id="model">{t("console.venueBench.tab.model")}</Tabs.Tab>
            </Tabs.List>
            <Tabs.Panel className="min-h-0 flex-1 overflow-y-auto px-4 pb-6" id="checks">
              <ChecksPanel
                build={build}
                checks={checks}
                clicks={clicks}
                fps={show3d ? fps : null}
                measured={measured}
                measuring={measuring}
                show3d={show3d}
                onClickTest={() => setClicks(view.current?.clickTest() ?? null)}
                onMeasure={async () => {
                  if (!view.current) return;
                  setMeasuring(true);
                  setMeasured(await view.current.measureFps(4000));
                  setMeasuring(false);
                }}
                onSelect={select}
              />
            </Tabs.Panel>
            <Tabs.Panel className="min-h-0 flex-1 overflow-y-auto px-4 pb-6" id="details">
              <DetailsPanel
                model={model}
                schedule={schedule}
                selected={selected}
                onClear={() => select(null)}
              />
            </Tabs.Panel>
            <Tabs.Panel className="min-h-0 flex-1 overflow-y-auto px-4 pb-6" id="model">
              <ModelPanel
                canManage={Boolean(summary?.canManage)}
                isAcademy={Boolean(academyId)}
                publishing={publish.isPending}
                saving={save.isPending}
                shape={shape.data ?? null}
                onPaste={(m) => {
                  setPasted(m);
                  setParam("venue", "pasted");
                  setParam("space", null);
                }}
                onPublish={publishDraft}
                onUseSample={applySample}
              />
            </Tabs.Panel>
          </Tabs>
        </aside>
      ) : null}
    </div>
  );
}

function SampleMenu({ label, onPick }: { label: string; onPick: (key: string) => void }) {
  const t = useT();
  return (
    <Dropdown>
      <Button size="sm" variant="secondary">
        {label}
      </Button>
      <Dropdown.Popover placement="bottom">
        <Dropdown.Menu
          aria-label={t("console.venueBench.samples")}
          onAction={(k) => onPick(String(k))}
        >
          {SAMPLE_VENUES.map((s) => (
            <Dropdown.Item key={s.key} id={s.key} textValue={s.label}>
              {s.label}
            </Dropdown.Item>
          ))}
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  );
}

const LEVEL_ICON = {
  pass: CircleCheckFill,
  warn: TriangleExclamationFill,
  fail: CircleXmarkFill,
  info: CircleInfo,
} as const;
const LEVEL_TONE = {
  pass: "text-success",
  warn: "text-warning-text",
  fail: "text-danger",
  info: "text-muted",
} as const;

function ChecksPanel(p: {
  checks: CheckResult[];
  build: { buildMs: number; counts: SceneCounts } | null;
  clicks: { tested: number; found: number; missed: string[] } | null;
  fps: number | null;
  measured: { median: number; worst: number } | null;
  measuring: boolean;
  show3d: boolean;
  onClickTest(): void;
  onMeasure(): void;
  onSelect(id: string): void;
}) {
  const t = useT();
  const c = tally(p.checks);
  const order: CheckResult["level"][] = ["fail", "warn", "pass", "info"];
  return (
    <div className="flex flex-col gap-5 pt-2">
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
            <Chip.Label>{t(`console.venueBench.level.${l}`, { n: c[l] })}</Chip.Label>
          </Chip>
        ))}
      </div>

      <section className="flex flex-col gap-2">
        <h3 className="type-label">{t("console.venueBench.scene")}</h3>
        {p.build ? (
          <dl className="grid grid-cols-2 gap-x-3 gap-y-1 type-small" data-testid="scene-numbers">
            <dt className="text-muted">{t("console.venueBench.buildTime")}</dt>
            <dd className="tabular-nums">{Math.round(p.build.buildMs)} ms</dd>
            <dt className="text-muted">{t("console.venueBench.meshes")}</dt>
            <dd className="tabular-nums">{p.build.counts.meshes}</dd>
            <dt className="text-muted">{t("console.venueBench.triangles")}</dt>
            <dd className="tabular-nums">{p.build.counts.triangles.toLocaleString("en")}</dd>
            <dt className="text-muted">{t("console.venueBench.lamps")}</dt>
            <dd className="tabular-nums">{p.build.counts.lamps}</dd>
            <dt className="text-muted">{t("console.venueBench.clickVolumes")}</dt>
            <dd className="tabular-nums">{p.build.counts.hitVolumes}</dd>
          </dl>
        ) : (
          <p className="type-small text-muted">
            {p.show3d ? t("console.venueBench.building") : t("console.venueBench.open3dForNumbers")}
          </p>
        )}
      </section>

      <section className="flex flex-col gap-2">
        <h3 className="type-label">{t("console.venueBench.clicks")}</h3>
        <p className="type-small text-muted">{t("console.venueBench.clicksHint")}</p>
        <Button
          className="self-start"
          isDisabled={!p.show3d}
          size="sm"
          variant="secondary"
          onPress={p.onClickTest}
          data-testid="click-test"
        >
          {t("console.venueBench.clickEvery")}
        </Button>
        {p.clicks ? (
          <p className="type-small" data-testid="click-result" role="status">
            {t("console.venueBench.clicksResult", {
              found: p.clicks.found,
              tested: p.clicks.tested,
            })}
            {p.clicks.missed.length
              ? ` ${t("console.venueBench.missed", { names: p.clicks.missed.join(", ") })}`
              : ""}
          </p>
        ) : null}
      </section>

      <section className="flex flex-col gap-2">
        <h3 className="type-label">{t("console.venueBench.frameRate")}</h3>
        <p className="type-small tabular-nums" data-testid="fps-now">
          {p.fps == null
            ? t("console.venueBench.open3dForNumbers")
            : t("console.venueBench.fpsNow", { fps: p.fps })}
        </p>
        <Button
          className="self-start"
          isDisabled={!p.show3d}
          isPending={p.measuring}
          size="sm"
          variant="secondary"
          data-testid="measure-fps"
          onPress={p.onMeasure}
        >
          {t("console.venueBench.measure")}
        </Button>
        {p.measured ? (
          <p className="type-small tabular-nums" role="status">
            {t("console.venueBench.fpsMeasured", {
              median: p.measured.median,
              worst: p.measured.worst,
            })}
          </p>
        ) : null}
      </section>

      <section className="flex flex-col gap-2">
        <h3 className="type-label">{t("console.venueBench.results")}</h3>
        <ul className="flex flex-col gap-1">
          {order.flatMap((l) =>
            p.checks
              .filter((r) => r.level === l)
              .map((r, i) => {
                const Icon = LEVEL_ICON[l];
                const body = (
                  <span className="flex items-start gap-2 text-start">
                    <Icon aria-hidden className={`mt-0.5 size-4 shrink-0 ${LEVEL_TONE[l]}`} />
                    <span className="type-small">
                      <span className="sr-only">
                        {t(`console.venueBench.level.${l}`, { n: 1 })}:{" "}
                      </span>
                      {r.message}
                    </span>
                  </span>
                );
                return (
                  <li key={`${l}-${i}`}>
                    {r.spaceId ? (
                      <Button
                        className="h-auto w-full justify-start py-1.5"
                        size="sm"
                        variant="ghost"
                        onPress={() => p.onSelect(r.spaceId!)}
                      >
                        {body}
                      </Button>
                    ) : (
                      <div className="px-3 py-1.5">{body}</div>
                    )}
                  </li>
                );
              }),
          )}
        </ul>
      </section>
    </div>
  );
}

function DetailsPanel(p: {
  model: VenueModel | null;
  schedule: { id: string; name: string }[] | null;
  selected: string | null;
  onClear(): void;
}) {
  const t = useT();
  const s = p.selected ? p.model?.spaces.find((x) => x.id === p.selected) : null;
  if (!s || !p.model)
    return <p className="pt-3 type-small text-muted">{t("console.venueBench.chooseSpace")}</p>;
  const b = s.buildingId ? p.model.buildings.find((x) => x.id === s.buildingId) : null;
  const linked = s.resourceId
    ? (p.schedule?.find((r) => r.id === s.resourceId)?.name ?? s.resourceId)
    : null;
  const rows: [string, string][] = [
    [t("console.venueBench.kind"), kindOf(s.kind).label],
    [t("console.venueBench.size"), `${s.rect[2]} x ${s.rect[3]} m`],
    [t("console.venueBench.turn"), `${s.rotation}°`],
    [
      t("console.venueBench.where"),
      b ? `${b.name} · ${b.levels[s.level ?? 0]?.name ?? ""}` : t("console.venueBench.outdoors"),
    ],
    [t("console.venueBench.schedule"), linked ?? t("console.venueBench.notLinked")],
  ];
  if (s.use) rows.splice(1, 0, [t("console.venueBench.use"), s.use]);
  return (
    <div className="flex flex-col gap-3 pt-3" data-testid="space-details">
      <div className="flex items-start justify-between gap-2">
        <h3 className="type-heading-sm">{s.name}</h3>
        <Tooltip delay={300}>
          <Button
            isIconOnly
            aria-label={t("console.venueBench.clearSelection")}
            size="sm"
            variant="ghost"
            onPress={p.onClear}
          >
            <Xmark aria-hidden className="size-4" />
          </Button>
          <Tooltip.Content>{t("console.venueBench.clearSelection")}</Tooltip.Content>
        </Tooltip>
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 type-small">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-muted">{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function ModelPanel(p: {
  isAcademy: boolean;
  canManage: boolean;
  shape: {
    status: VenueStatus;
    draftVersion: number;
    publishedVersion: number | null;
    failing: string[];
    unplaced: string[];
  } | null;
  saving: boolean;
  publishing: boolean;
  onUseSample(key: string): void;
  onPublish(): void;
  onPaste(m: VenueModel): void;
}) {
  const t = useT();
  const [text, setText] = useState("");
  const [problems, setProblems] = useState<string[]>([]);
  return (
    <div className="flex flex-col gap-5 pt-3">
      {p.isAcademy && p.shape ? (
        <section className="flex flex-col gap-2">
          <h3 className="type-label">{t("console.venueBench.thisVenue")}</h3>
          <p className="type-small">
            {t(`console.venueBench.status.${p.shape.status}`)}
            {p.shape.publishedVersion
              ? ` · ${t("console.venueBench.liveVersion", { n: p.shape.publishedVersion })}`
              : ""}
            {` · ${t("console.venueBench.unplaced", { n: p.shape.unplaced.length })}`}
          </p>
          {p.canManage ? (
            <div className="flex flex-wrap gap-2">
              <SampleMenu label={t("console.venueBench.useSample")} onPick={p.onUseSample} />
              {p.shape.status !== "not_set_up" ? (
                <Button
                  isDisabled={p.shape.failing.length > 0}
                  isPending={p.publishing}
                  size="sm"
                  variant="primary"
                  onPress={p.onPublish}
                >
                  {t("console.venueBench.publishDraft")}
                </Button>
              ) : null}
            </div>
          ) : null}
          {p.canManage && p.shape.failing.length ? (
            <p className="type-small text-muted">{t("console.venueBench.fixFirst")}</p>
          ) : null}
        </section>
      ) : null}
      <section className="flex flex-col gap-2">
        <TextField
          className="w-full"
          isInvalid={problems.length > 0}
          value={text}
          onChange={setText}
        >
          <Label>{t("console.venueBench.pasteLabel")}</Label>
          <TextArea className="w-full font-mono" rows={8} />
        </TextField>
        {problems.length ? (
          <ul className="flex flex-col gap-1 type-small text-danger" role="alert">
            {problems.map((q) => (
              <li key={q}>{q}</li>
            ))}
          </ul>
        ) : null}
        <Button
          className="self-start"
          isDisabled={!text.trim()}
          size="sm"
          variant="secondary"
          onPress={() => {
            let raw: unknown;
            try {
              raw = JSON.parse(text);
            } catch {
              setProblems([t("console.venueBench.notJson")]);
              return;
            }
            const r = parseVenueModel(raw);
            if (!r.ok) setProblems(r.problems);
            else {
              setProblems([]);
              p.onPaste(r.model);
            }
          }}
        >
          {t("console.venueBench.openPasted")}
        </Button>
      </section>
    </div>
  );
}

/** The view, with the Venue strings (`console.venue*`, a catalogue part) loaded for its language first. */
export function VenueBenchView() {
  return (
    <VenueStrings>
      <VenueBenchBody />
    </VenueStrings>
  );
}
