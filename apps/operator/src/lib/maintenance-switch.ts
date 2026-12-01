/*
 * Ops > Maintenance (ACA-2928), the page's pure part. The switch is the edge's (a KV record the Ops
 * Worker writes: worker/maintenance.ts); this file shapes what the page shows and checks the form
 * before it is sent. Nothing here decides: the Worker and the API check every rule again.
 */

/** The longest a manual switch may stay on. */
export const MAX_MANUAL_MS = 8 * 3600 * 1000;

/** What `GET /ops-maintenance` answers (worker/maintenance.ts `MaintenanceView`). */
export interface MaintenanceView {
  configured: boolean;
  on: boolean;
  mode: "manual" | "auto" | null;
  manual: {
    until: string;
    reason: string;
    by: string;
    at: string;
    audited: boolean;
  } | null;
  auto: { on: boolean; streak: number; since: string | null; checkedAt: string } | null;
  waiting: number;
}

/** The `datetime-local` value of an ISO time, in this browser's zone. */
export function localInput(iso: string | number): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** The form's end time as ISO, or null when it is not a time in the next 8 hours. */
export function untilIso(local: string, now: number): string | null {
  if (!local) return null;
  const t = new Date(local).getTime();
  if (Number.isNaN(t) || t <= now || t - now > MAX_MANUAL_MS) return null;
  return new Date(t).toISOString();
}

/** The form's first end time: one hour from now. */
export const defaultUntil = (now: number): string => localInput(now + 3600 * 1000);

/** Which sentence describes the switch now. */
export type MaintenanceLine = "notConfigured" | "off" | "onManual" | "onAuto";

export function maintenanceLine(v: MaintenanceView): MaintenanceLine {
  if (!v.configured) return "notConfigured";
  if (v.mode === "manual" && v.manual) return "onManual";
  if (v.mode === "auto") return "onAuto";
  return "off";
}

/** The switch the page asks for: turning off a manual switch, or on with an end time. */
export function nextSwitch(
  v: MaintenanceView,
  form: { until: string; reason: string },
  now: number,
): { on: true; until: string; reason: string } | { on: false; reason: string } | null {
  const reason = form.reason.trim();
  if (v.mode === "manual") return { on: false, reason };
  const until = untilIso(form.until, now);
  return until ? { on: true, until, reason } : null;
}

/** ACA-2928 w2c: break-glass, the Worker path that is its own Cloudflare Access application. */
export const BREAK_GLASS_PATH = "/ops-maintenance/break-glass";

/** Not signed in through the break-glass path yet: Access answered with its sign-in redirect. */
export const BREAK_GLASS_SIGN_IN_NEEDED = "maintenance_break_glass_sign_in_needed";

/**
 * Whether a refused switch goes once more to break-glass: only an ON the Worker refused because the API
 * cannot be reached. Everything else (OFF, step-up, roster, a bad reason) stands as refused.
 */
export const tryBreakGlass = (body: { on: boolean }, code: string): boolean =>
  body.on && code === "maintenance_api_unreachable";
