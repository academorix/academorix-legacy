"use client";

/**
 * The data residency hero's map as an interactive island (PAGE-TYPES 23, "the data map"): each place
 * is a `<button>` over its point; hover, focus or a press opens a popover with the place, what
 * happens there (stored, or processed only and not kept), the provider's region and the link to the
 * Trust page; the arc to that point brightens and the point's ring pulses once. Leaving the point
 * closes a hover; Escape, the close button, a press elsewhere or the point again closes a pinned
 * one and focus goes back to the point. The stored point is open by default on a phone, where the
 * popover sits under the map. The labels and the lifted card are server markup passed as `children`.
 *
 * Motion (ACA-2278): once JavaScript runs and motion is allowed, the map waits (`data-in="wait"`)
 * and plays its draw-in once when it first scrolls into view (`data-in="play"`); the observer then
 * disconnects. Without JavaScript or under reduced motion the final, drawn state shows.
 *
 * Geography: the map keeps its places in every language (`dir="ltr"`); the popover's words follow
 * the page's direction (`dir`). Words come from the trust documents.
 */
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";

import type { TrustMapCard, TrustPlaceKind } from "@/lib/marketing/content";

import { PointPopover } from "./map-popover";
import { ResidencyDots } from "./map-drawing";
import type { FlagCode } from "./geo";
import { DR_H, DR_W } from "./dr-world";

export interface HeroPoint {
  key: string;
  name: string;
  kind: TrustPlaceKind;
  chip?: string;
  flag?: FlagCode;
  happens?: string;
  providerRegion?: string;
  facts?: readonly string[];
  /** The point in the 235 × 80 space of the dotted map. */
  x: number;
  y: number;
  /** The arc's control point, for a processing-only place. */
  c?: readonly [number, number];
}

const PHONE = "(max-width: 767px)";

export function ResidencyHeroMap({
  label,
  dir,
  points,
  home,
  ring,
  card,
  children,
}: {
  label: string;
  dir: "ltr" | "rtl";
  points: readonly HeroPoint[];
  /** The live region's point (where every arc starts). */
  home: { x: number; y: number };
  ring?: { x: number; y: number };
  card?: TrustMapCard;
  children?: ReactNode;
}) {
  const uid = useId().replace(/:/g, "");
  const popId = `${uid}-pop`;
  const first = points.find((p) => p.kind === "stored")?.key ?? points[0]?.key ?? null;
  const [pinned, setPinned] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const mapRef = useRef<HTMLDivElement>(null);
  const [drawIn, setDrawIn] = useState<"wait" | "play" | null>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);
  const opener = useRef<string | null>(null);
  const focusPop = useRef(false);
  const leaving = useRef(0);
  const restoring = useRef(false);
  const shown = preview ?? pinned;
  const point = points.find((p) => p.key === shown);

  useEffect(() => {
    if (first && window.matchMedia(PHONE).matches) setPinned((k) => k ?? first);
  }, [first]);

  useEffect(() => {
    const el = mapRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    setDrawIn("wait");
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setDrawIn("play");
          io.disconnect();
        }
      },
      { threshold: 0.35 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const keepOpen = useCallback(() => window.clearTimeout(leaving.current), []);
  const hover = (key: string | null) => () => {
    window.clearTimeout(leaving.current);
    if (key) setPreview(key);
    else leaving.current = window.setTimeout(() => setPreview(null), 160);
  };
  const close = useCallback(() => {
    setPinned(null);
    setPreview(null);
    const key = opener.current;
    opener.current = null;
    if (key) {
      // giving focus back must not open the popover again
      restoring.current = true;
      wrap.current?.querySelector<HTMLElement>(`[data-place="${key}"]`)?.focus();
      restoring.current = false;
    }
  }, []);
  const press = (key: string, keyboard: boolean) => {
    opener.current = key;
    focusPop.current = keyboard;
    setPreview(null);
    setPinned((k) => (k === key ? null : key));
  };

  useEffect(() => {
    if (focusPop.current && pinned) {
      focusPop.current = false;
      closeBtn.current?.focus();
    }
  }, [pinned, focusPop]);

  useEffect(() => {
    if (!shown) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    const onDown = (e: PointerEvent) => {
      // on a phone the popover sits under the map and stays until it is closed
      if (window.matchMedia(PHONE).matches) return;
      if (wrap.current && e.target instanceof Node && !wrap.current.contains(e.target)) {
        setPinned(null);
        setPreview(null);
      }
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [shown, close]);
  useEffect(() => () => window.clearTimeout(leaving.current), []);

  const arcs = points.flatMap((p) => (p.c ? [{ key: p.key, x: p.x, y: p.y, c: p.c }] : []));
  // Where the popover sits: under its point, above it for a point low on the map.
  const popStyle = (p: HeroPoint): CSSProperties => {
    const left = (p.x / DR_W) * 100;
    const top = (p.y / DR_H) * 100;
    return {
      insetInlineStart: `clamp(8px, calc(${left}% - 170px), calc(100% - 348px))`,
      ...(top > 58 ? { bottom: `calc(${100 - top}% + 24px)` } : { top: `calc(${top}% + 24px)` }),
    };
  };

  return (
    <div ref={wrap} className="dr-wrap">
      <div
        ref={mapRef}
        aria-label={label}
        className="dr-map"
        data-in={drawIn ?? undefined}
        dir="ltr"
        role="group"
      >
        <ResidencyDots active={shown} home={home} pins={arcs} ring={ring} />
        {children}
        {points.map((p) => (
          <button
            key={p.key}
            aria-controls={popId}
            aria-expanded={pinned === p.key}
            aria-label={p.chip ? `${p.name}, ${p.chip}` : p.name}
            className="dr-pt"
            data-on={shown === p.key ? "" : undefined}
            data-place={p.key}
            style={{ "--px": p.x, "--py": p.y } as CSSProperties}
            type="button"
            onBlur={hover(null)}
            onClick={(e) => press(p.key, e.detail === 0)}
            onFocus={() => (restoring.current ? undefined : hover(p.key)())}
            onPointerEnter={hover(p.key)}
            onPointerLeave={hover(null)}
          />
        ))}
      </div>
      {card ? (
        <div
          className="tm-hmap-pop dr-pop"
          dir="ltr"
          hidden={!point}
          style={point ? popStyle(point) : undefined}
          onPointerEnter={keepOpen}
          onPointerLeave={hover(null)}
        >
          <div dir={dir}>
            {point ? (
              <PointPopover
                card={card}
                chip={point.chip}
                closeRef={closeBtn}
                flag={point.flag}
                happens={point.happens}
                id={popId}
                kind={point.kind}
                name={point.name}
                facts={point.facts}
                provider={point.providerRegion}
                onClose={close}
              />
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
