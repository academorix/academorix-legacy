"use client";

/**
 * The residency map: where academy data is stored (the live data region), where AI requests are
 * processed, where sub-processors sit and which regions are coming. Each place is a button; the
 * open place's card shows over the map's top end on wide screens and under the map below that. On
 * a phone the map shows the Gulf and Europe (a chip at the edge points to the Americas), and a
 * press on a place opens it in the list under the map instead.
 *
 * The popover (PAGE-TYPES 23): hover, focus or a press on a point opens it (place, what happens
 * there, the provider's region, the link to the Trust page); the point's arc brightens and its ring
 * pulses once. Leaving the point closes a hover; Escape, the close button, a press elsewhere or the
 * point again closes a pinned one and gives focus back to the point. The stored point is open by
 * default on a phone, where the popover sits under the map.
 *
 * Motion: the arcs march and a comet runs along them; it stops under reduced motion and with the
 * pause button (the arcs stay drawn). The map is geography (`dir="ltr"`, never mirrored); its card,
 * legend and labels' words follow the page's language.
 */
import {
  ArrowLeft,
  Check,
  CircleDashed,
  House,
  Keyboard,
  Pause,
  Play,
  Xmark,
} from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import { useCallback, useEffect, useId, useRef, useState, type CSSProperties } from "react";

import type { TrustResidencyMap } from "@/lib/marketing/content";

import { Flag } from "./flag";
import { LegendKey, MapDrawing } from "./map-drawing";
import { PointPopover } from "./map-popover";
import { PlaceChip } from "./place-chip";
import { Where } from "./where";
import { HOME, MAP_H, MAP_W, PHONE_VIEW, offPhone, type ResolvedPlace } from "./geo";

const PHONE = "(max-width: 767px)";

/** A point of the map as a position in the world box (the map is `dir="ltr"`). */
function at(p: { x: number; y: number }): CSSProperties {
  return { insetInlineStart: `${(p.x / MAP_W) * 100}%`, top: `${(p.y / MAP_H) * 100}%` };
}

/** Opens a place in the list under the map (the phone's answer to a press on the map). */
export function openInList(listId: string, key: string) {
  const el = document.getElementById(`${listId}-${key}`);
  if (!el) return;
  if (el instanceof HTMLDetailsElement) el.open = true;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center" });
  el.querySelector<HTMLElement>("summary")?.focus({ preventScroll: true });
}

function PlaceMark({ kind }: { kind: ResolvedPlace["kind"] }) {
  if (kind === "stored")
    return (
      <>
        <span className="tm-ring" />
        <span className="tm-core" />
      </>
    );
  if (kind === "ai") return <span className="tm-aip" />;
  if (kind === "sub") return <span className="tm-sq" />;
  return <span className="tm-fut" />;
}

export function ResidencyMap({
  map,
  places,
  stores,
}: {
  map: TrustResidencyMap;
  places: readonly ResolvedPlace[];
  /** What the live region stores (the section's `stores`), in its card. */
  stores: readonly string[];
  /** The id prefix of the list's items (`<listId>-<key>`). */
  listId: string;
}) {
  const uid = useId().replace(/:/g, "");
  const panelId = `${uid}-card`;
  const hintId = `${uid}-hint`;
  const onMap = places.filter((p) => p.geo);
  const first = onMap.find((p) => p.kind === "stored")?.key ?? null;
  const [pinned, setPinned] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [paused, setPaused] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);
  const opener = useRef<string | null>(null);
  const focusPop = useRef(false);
  const leaving = useRef(0);
  const restoring = useRef(false);

  // The stored point is open by default on a phone (the popover sits under the map there).
  useEffect(() => {
    if (first && window.matchMedia(PHONE).matches) setPinned((k) => k ?? first);
  }, [first]);

  const togglePause = () => setPaused((v) => !v);
  const shown = preview ?? pinned;

  const keepOpen = useCallback(() => window.clearTimeout(leaving.current), []);
  const hover = (key: string | null) => () => {
    window.clearTimeout(leaving.current);
    if (key) setPreview(key);
    // a short grace, so the pointer can travel from the point to its popover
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

  // After a keyboard press the popover takes focus (its close button), so its link can be reached.
  useEffect(() => {
    if (focusPop.current && pinned) {
      focusPop.current = false;
      closeBtn.current?.focus();
    }
  }, [pinned, focusPop, closeBtn]);

  // Escape closes; a press outside the map and its popover closes a pinned one.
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

  // The places outside the phone's crop, one chip per name at the map's edge.
  const edges = new Map<string, ResolvedPlace>();
  for (const p of onMap) if (p.geo && offPhone(p.geo) && !edges.has(p.name)) edges.set(p.name, p);

  const place = shown && shown !== "home" ? places.find((p) => p.key === shown) : undefined;
  const popId = `${uid}-pop`;
  const legend = (["stored", "ai", "sub", "future"] as const).filter(
    (k) => k === "stored" || k === "ai" || places.some((p) => p.kind === k && p.geo),
  );

  return (
    <div className="flex flex-col gap-6">
      <div ref={wrap} className="relative">
        <div
          aria-describedby={hintId}
          aria-label={map.label}
          className={cn("tm-map", paused && "tm-still")}
          dir="ltr"
          role="group"
        >
          <div className="tm-world">
            <MapDrawing active={shown} id={uid} places={onMap} />
            {onMap.map((p) =>
              p.pill ? (
                <span key={`${p.key}-pill`} className="ld-st tm-pill" style={at(p.pill)}>
                  <CircleDashed aria-hidden="true" />
                  {map.arcLabel}
                </span>
              ) : null,
            )}
            {onMap.map((p) =>
              p.geo ? (
                // states: hover, pressed and focus-visible in styles/land/trust.css (.tm-mk)
                <button
                  key={p.key}
                  aria-controls={panelId}
                  aria-expanded={pinned === p.key}
                  className="tm-mk"
                  data-on={shown === p.key ? "" : undefined}
                  data-place={p.key}
                  style={at(p.geo)}
                  type="button"
                  onBlur={hover(null)}
                  onClick={(e) => press(p.key, e.detail === 0)}
                  onFocus={() => (restoring.current ? undefined : hover(p.key)())}
                  onPointerEnter={hover(p.key)}
                  onPointerLeave={hover(null)}
                >
                  <PlaceMark kind={p.kind} />
                  <span
                    className={cn(
                      "tm-lab",
                      p.geo.side,
                      p.geo.phoneSide && `p-${p.geo.phoneSide}`,
                      p.kind === "stored" && "keep",
                    )}
                    dir="auto"
                  >
                    <b>{p.short}</b>
                    {p.kind === "future" && p.chip ? (
                      <PlaceChip kind="future">{p.chip}</PlaceChip>
                    ) : p.role ? (
                      <>
                        <span aria-hidden="true" className="tm-sep">
                          ·
                        </span>
                        <span className="tm-role">{p.role}</span>
                      </>
                    ) : null}
                  </span>
                </button>
              ) : null,
            )}
            {/* states: hover, pressed and focus-visible in styles/land/trust.css (.tm-home) */}
            <button
              aria-controls={panelId}
              aria-expanded={pinned === "home"}
              className="tm-home"
              style={at(HOME)}
              data-place="home"
              type="button"
              onBlur={hover(null)}
              onClick={(e) => press("home", e.detail === 0)}
              onFocus={() => (restoring.current ? undefined : hover("home")())}
              onPointerEnter={hover("home")}
              onPointerLeave={hover(null)}
            >
              <House aria-hidden="true" />
              <span dir="auto">{map.home.label}</span>
            </button>
          </div>
          {[...edges.values()].map((p) => (
            // states: hover, pressed and focus-visible in styles/land/trust.css (.tm-edge)
            <button
              key={`${p.key}-edge`}
              className="tm-edge"
              style={{
                top: `${Math.min(90, Math.max(10, (((p.geo?.y ?? 0) - PHONE_VIEW.y0) / PHONE_VIEW.h) * 100))}%`,
              }}
              tabIndex={-1}
              type="button"
              onClick={() => press(p.key, false)}
            >
              {/* rtl-physical: the arrow points west, at the Americas, in every language */}
              <ArrowLeft aria-hidden="true" />
              <span dir="auto">{p.name}</span>
            </button>
          ))}
        </div>

        <div
          className="tm-card"
          hidden={!shown}
          id={panelId}
          onPointerEnter={keepOpen}
          onPointerLeave={hover(null)}
        >
          {shown === "home" ? (
            <div aria-labelledby={`${popId}-home`} aria-modal="false" id={popId} role="dialog">
              <div className="tm-pop-h">
                <p
                  className="flex min-w-0 flex-1 items-center gap-2 font-semibold"
                  id={`${popId}-home`}
                >
                  <House aria-hidden="true" className="size-[18px]" />
                  {map.home.label}
                </p>
                {map.card ? (
                  <button
                    ref={closeBtn}
                    aria-label={map.card.close}
                    className="tm-pop-x"
                    type="button"
                    onClick={close}
                  >
                    <Xmark aria-hidden="true" />
                  </button>
                ) : null}
              </div>
              <p className="ld-small mt-2 text-muted">{map.home.body}</p>
              <ul className="tm-rows mt-3">
                {map.home.points.map((t) => (
                  <li key={t}>
                    <Check aria-hidden="true" />
                    <span>{t}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : place && map.card ? (
            <PointPopover
              card={map.card}
              chip={place.chip}
              closeRef={closeBtn}
              flag={place.flag}
              happens={place.happens}
              id={popId}
              kind={place.kind}
              name={place.name}
              facts={place.facts}
              provider={place.providerRegion ?? place.where}
              onClose={close}
            />
          ) : place ? (
            <PlaceCard place={place} storedLabel={map.storedLabel} stores={stores} />
          ) : null}
        </div>
      </div>

      <div className="tm-bar">
        <ul className="flex flex-wrap items-center gap-x-7 gap-y-3">
          {legend.map((k) => (
            <li key={k} className="tm-key">
              <LegendKey kind={k} />
              {map.legend[k]}
            </li>
          ))}
        </ul>
        <span className="flex-1 max-md:hidden" />
        <span className="tm-hint" id={hintId}>
          <Keyboard aria-hidden="true" />
          {map.hint}
        </span>
        <button
          aria-pressed={paused}
          className="inline-flex h-9 items-center gap-2 rounded-(--radius) border border-field-border px-3 text-sm font-semibold transition-colors duration-150 hover:bg-surface-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus active:bg-surface-tertiary motion-reduce:hidden"
          type="button"
          onClick={togglePause}
        >
          {paused ? (
            <Play aria-hidden="true" className="size-4" />
          ) : (
            <Pause aria-hidden="true" className="size-4" />
          )}
          {paused ? map.play : map.pause}
        </button>
      </div>
    </div>
  );
}

/** What a place's card says: its name, chip, where, what is stored there and its points. */
export function PlaceCard({
  place,
  stores,
  storedLabel,
}: {
  place: ResolvedPlace;
  stores: readonly string[];
  storedLabel: string;
}) {
  return (
    <>
      {/* a long chip wraps under the name instead of running out of the card */}
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
        <span className="flex min-w-[60%] flex-1 items-center gap-2">
          {place.flag ? <Flag code={place.flag} /> : null}
          <span className="font-semibold">{place.name}</span>
        </span>
        {place.chip ? <PlaceChip kind={place.kind}>{place.chip}</PlaceChip> : null}
      </p>
      <p className="ld-fine text-muted">
        <Where code={place.code} text={place.where} />
      </p>
      {place.kind === "stored" && stores.length ? (
        <div className="flex flex-col gap-1.5">
          <span className="ld-label text-muted">{storedLabel}</span>
          <p className="ld-fine">{stores.join(" · ")}</p>
        </div>
      ) : null}
      <ul className="tm-rows">
        {place.points.map((t) => (
          <li key={t}>
            <Check aria-hidden="true" />
            <span>{t}</span>
          </li>
        ))}
      </ul>
      {place.foot ? <p className="tm-cfoot">{place.foot}</p> : null}
    </>
  );
}
