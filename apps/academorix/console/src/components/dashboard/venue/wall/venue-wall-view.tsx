import { VenueStrings } from "../venue-strings";
import { useVenueLive, useVenueModel, useVenues } from "@academorix/api/react";
import { useTenant } from "@academorix/tenancy";
import { choosableSpaces } from "@academorix/venue";
import type { Quality } from "@academorix/venue/scene";
import { TriangleExclamation } from "@gravity-ui/icons";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { useSearchParams } from "react-router";

import { useMediaQuery } from "@/components/dashboard/crud";
import { formatTime } from "@/components/dashboard/datetime";
import { EmptyState } from "@/components/platform/empty-state";
import { ErrorState } from "@/components/platform/error-state";
import { useT } from "@/components/i18n/i18n";

import {
  countText,
  hourIn,
  placeAt,
  toEngineLive,
  type LineWords,
  type Words,
} from "../live/live-state";
import { QUALITY_KEY } from "../live/store";
import { useOnline, useStored } from "../live/use-stored";
import { isStale, wallDetail } from "./wall-state";
import { LazyWall3D } from "./wall-3d";
import { WallPlan } from "./wall-plan";

/*
 * The Venue wall (VENUE-3D-REQUIREMENTS G9, S2): the venue alone on a big screen, for a lobby or an office. It is
 * a work surface in its own big-screen mode (the standard's W8): no shell, no header, no controls, no panels. In
 * 3D the engine's wall mode orbits slowly; with reduced motion or no 3D the Plan shows with the same large
 * labels and one plain line why. Each space carries its name, a status word and counts: never what is on and
 * never a person. The live state refreshes by itself (the hook polls every 5 s), the sun follows the academy's
 * own clock, and when the data stops arriving a one-line "Updated hh:mm" says when it last did. It has no way
 * out of its own: no Back link and no Escape. The wall runs unattended on a held device, and a way into the live
 * page would be a way into the whole console; leaving is the browser's own navigation, by a person at the
 * device, and the runbook (apps/academorix/docs/src/internal/runbooks/venue-wall.md) says the device holds a limited account (facilities view
 * only), never an owner's session. It is made to stay open for a day: it creates the view once, updates it in
 * place, and every timer and listener is removed on unmount.
 */

type NoThreeD = "unavailable" | "lost" | null;
const QUALITIES: readonly (Quality | "auto")[] = ["auto", "high", "medium", "low"];
/** The clock that moves the sun and re-checks the stamp: the sun's hour only changes by the minute. */
const CLOCK_MS = 15_000;
/** How long the pointer stays visible after the mouse moves. */
const CHROME_MS = 3_000;

function useNow(ms: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}

function VenueWallBody() {
  const t = useT();
  const { branding } = useTenant();
  const [params] = useSearchParams();
  const wanted = params.get("venue");
  const reduce = useMediaQuery("(prefers-reduced-motion: reduce)");
  const [no3d, setNo3d] = useState<NoThreeD>(null);
  const why: "unavailable" | "lost" | "motion" | null = no3d ?? (reduce ? "motion" : null);
  const mode = why ? "plan" : "3d";

  // --- which venue: ?venue=, else the first the person may see (the server's list decides) ---------------
  const venues = useVenues();
  const all = venues.data?.venues ?? [];
  const summary = wanted
    ? (all.find((v) => v.venueId === wanted) ?? null)
    : (all.find((v) => v.status === "published") ?? all[0] ?? null);
  const venueId = summary?.venueId ?? null;
  const shape = useVenueModel(venueId);
  const model = shape.data?.model ?? null;
  const live = useVenueLive(model ? venueId : null, "now");
  const data = live.data && live.data.venueId === venueId ? live.data : undefined;

  // the person's 3D quality from the live page (read only: the wall has no controls)
  const [storedQuality] = useStored(QUALITY_KEY);
  const quality: Quality | "auto" = QUALITIES.includes(storedQuality as Quality)
    ? (storedQuality as Quality | "auto")
    : "auto";

  // --- the academy's own time of day: the sun and the lights ---------------------------------------------
  const now = useNow(CLOCK_MS);
  const [deviceZone] = useState(() => new Intl.DateTimeFormat().resolvedOptions().timeZone);
  const zone = data?.timeZone ?? deviceZone;
  const hour = hourIn(now, zone);
  const here = placeAt(now, zone);
  const place = useMemo(
    () => ({ date: here.date, utcOffset: here.utcOffset }),
    [here.date, here.utcOffset],
  );

  // --- what is written on a space: its name, a status word, counts ---------------------------------------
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
  const nameOf = useCallback(
    (id: string) => model?.spaces.find((s) => s.id === id)?.name ?? id,
    [model],
  );
  const detailOf = useCallback(
    (id: string) => wallDetail(id, engine, words, (c) => countText(c, counted, t)),
    [engine, words, counted, t],
  );
  const brand = branding?.color ? { accent: branding.color, name: branding.name } : undefined;

  // --- the stamp: shown only when the data is not current ------------------------------------------------
  const online = useOnline();
  const stale = isStale({
    receivedAt: live.dataUpdatedAt,
    now,
    failing: live.isError || !online,
  });

  // --- the pointer: hidden while nobody moves the mouse (the wall has no controls and no way out) ----------
  const [awake, setAwake] = useState(false);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let lastMove = 0;
    const onMove = () => {
      const at = Date.now();
      if (at - lastMove < 500) return;
      lastMove = at;
      setAwake(true);
      clearTimeout(timer);
      timer = setTimeout(() => setAwake(false), CHROME_MS);
    };
    window.addEventListener("pointermove", onMove);
    return () => {
      window.removeEventListener("pointermove", onMove);
      clearTimeout(timer);
    };
  }, []);

  const title = t("console.venue.surface", { venue: summary?.name ?? "" });
  const rows = useMemo(
    () =>
      model
        ? choosableSpaces(model).map((s) => ({ id: s.id, name: s.name, detail: detailOf(s.id) }))
        : [],
    [model, detailOf],
  );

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
    surface = wanted ? (
      <EmptyState pictogram="venue" title={t("console.venueEditor.notFound")} />
    ) : (
      <EmptyState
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
        pictogram="venue"
        title={t("console.venue.empty.title", { venue: summary.name })}
        why={t("console.venue.empty.whyOthers")}
      />
    );
  else if (mode === "3d")
    surface = (
      <LazyWall3D
        brand={brand}
        detailOf={detailOf}
        hour={hour}
        labelOf={nameOf}
        live={engine}
        model={model}
        place={place}
        quality={quality}
        onContextLost={() => setNo3d("lost")}
        onUnavailable={() => setNo3d("unavailable")}
      />
    );
  else
    surface = (
      <WallPlan
        ariaLabel={title}
        detailOf={detailOf}
        labelOf={nameOf}
        live={engine}
        model={model}
      />
    );

  return (
    <main
      aria-label={title}
      className={`relative flex h-dvh w-full overflow-hidden bg-background text-foreground ${awake ? "" : "cursor-none"}`}
      data-testid="venue-wall"
    >
      <div className="flex h-full w-full items-center justify-center">{surface}</div>

      {/* the screen reader's twin of the labels: every space, its word and counts */}
      {model ? (
        <ul className="sr-only">
          {rows.map((r) => (
            <li key={r.id}>{r.detail ? `${r.name}, ${r.detail}` : r.name}</li>
          ))}
        </ul>
      ) : null}

      {why && model ? (
        <p
          className="absolute bottom-4 start-4 max-w-[60vw] rounded-control bg-overlay px-3 py-1.5 type-small text-muted"
          data-testid="no-3d"
          role="status"
        >
          {why === "unavailable"
            ? t("console.venueBench.no3d")
            : why === "lost"
              ? t("console.venue.contextLost")
              : t("console.venueWall.noMotion")}
        </p>
      ) : null}

      {stale && data ? (
        <p
          className="absolute bottom-4 end-4 flex items-center gap-2 rounded-control bg-overlay px-3 py-1.5 type-small tabular-nums text-warning-text"
          data-testid="updated-at"
          role="status"
        >
          <TriangleExclamation aria-hidden className="size-4 shrink-0" />
          {t("console.venue.updated", { time: formatTime(data.updatedAt) })}
        </p>
      ) : null}
      {model && !data && live.isError ? (
        <p
          className="absolute bottom-4 end-4 flex items-center gap-2 rounded-control bg-overlay px-3 py-1.5 type-small text-warning-text"
          role="status"
        >
          <TriangleExclamation aria-hidden className="size-4 shrink-0" />
          {t("console.venueWall.noLive")}
        </p>
      ) : null}
    </main>
  );
}

/** The view, with the Venue strings (`console.venue*`, a catalogue part) loaded for its language first. */
export function VenueWallView() {
  return (
    <VenueStrings>
      <VenueWallBody />
    </VenueStrings>
  );
}
