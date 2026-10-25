import { useEffect, useRef } from "react";

/*
 * The front-desk check-in station (desktop kiosk window, `src-tauri/src/kiosk.rs`): it signs
 * itself out after `frontDesk.kiosk.autoSignOutMinutes` without a touch, click, key or scroll
 * (spec 057 V.28). The academy sets the minutes, per branch if it likes, and may lock them.
 */

/** What counts as someone using the station. */
export const KIOSK_ACTIVITY_EVENTS = ["pointerdown", "keydown", "wheel", "touchstart"] as const;

/**
 * The idle limit in milliseconds: a whole number of minutes inside the registry's bounds, else
 * the registry default (a stored value is re-validated here; the setting form already bounds it).
 */
export function kioskIdleMs(
  value: unknown,
  meta: { default: unknown; min: number | null; max: number | null },
): number {
  const min = meta.min ?? 1;
  const max = meta.max ?? Number.MAX_SAFE_INTEGER;
  const ok = (v: unknown): v is number =>
    typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;
  return (ok(value) ? value : ok(meta.default) ? meta.default : min) * 60_000;
}

/** Calls `onIdle` once after `ms` without activity on `target`; any activity restarts the wait. */
export function useIdleTimeout(ms: number, onIdle: () => void, target: EventTarget = window) {
  const latest = useRef(onIdle);
  latest.current = onIdle;
  useEffect(() => {
    let timer = window.setTimeout(() => latest.current(), ms);
    const reset = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => latest.current(), ms);
    };
    for (const e of KIOSK_ACTIVITY_EVENTS) target.addEventListener(e, reset, { passive: true });
    return () => {
      window.clearTimeout(timer);
      for (const e of KIOSK_ACTIVITY_EVENTS) target.removeEventListener(e, reset);
    };
  }, [ms, target]);
}
