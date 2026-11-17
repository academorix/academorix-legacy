import { useVenueLive, useVenueModel, useVenues } from "@academorix/api/react";
import { useTenant } from "@academorix/tenancy";
import { choosableSpaces } from "@academorix/venue";
import type { Quality } from "@academorix/venue/scene";
import { ArrowLeft, TriangleExclamation } from "@gravity-ui/icons";
import { Link } from "@heroui/react";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { useNavigate, useSearchParams } from "react-router";

import { useMediaQuery } from "@/components/dashboard/crud/use-media-query";
import { formatTime } from "@/components/dashboard/datetime";
import { EmptyState } from "@/components/platform/empty-state";
import { ErrorState } from "@/components/platform/error-state";
import { useT } from "@/lib/i18n";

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
 * own clock, and when the data stops arriving a one-line "Updated hh:mm" says when it last did. Escape, or a
 * small "Back to Venue" link that shows on focus, on hover and for 3 s after the mouse moves, returns to the
 * live page. It is made to stay open for a day: it creates the view once, updates it in place, and every
 * timer and listener is removed on unmount.
 */

type NoThreeD = "unavailable" | "lost" | null;
const QUALITIES: readonly (Quality | "auto")[] = ["auto", "high", "medium", "low"];
/** The clock that moves the sun and re-checks the stamp: the sun's hour only changes by the minute. */
const CLOCK_MS = 15_000;
/** How long the way back stays visible after the mouse moves. */
const CHROME_MS = 3_000;

/** The route of the live Venue page (where Back and Escape go). */
export const VENUE_PAGE = "/venue";

function useNow(ms: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}

export function VenueWallView() {
  const t = useT();
  const navigate = useNavigate();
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

  // --- the way back: Escape, and a link that shows on focus, hover and for 3 s after the mouse moves -------
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) void navigate(VENUE_PAGE);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navigate]);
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

      <div
        className={`absolute start-4 top-4 z-10 transition-opacity motion-reduce:transition-none ${awake ? "opacity-100" : "opacity-0 focus-within:opacity-100 hover:opacity-100"}`}
      >
        <Link
          className="inline-flex items-center gap-1.5 rounded-control bg-overlay px-3 py-1.5 type-small text-foreground"
          href={VENUE_PAGE}
        >
          <ArrowLeft aria-hidden className="size-3.5 rtl:-scale-x-100" />
          {t("console.venueWall.back")}
        </Link>
      </div>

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
