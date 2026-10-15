/* Desktop shell bridge (Tauri `withGlobalTauri`): a no-op in the browser. Commands live in src-tauri/src/lib.rs. */
type Invoke = (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;

const invoke = (): Invoke | undefined =>
  (globalThis as { __TAURI__?: { core?: { invoke?: Invoke } } }).__TAURI__?.core?.invoke;

export const isDesktop = (): boolean => invoke() !== undefined;

/** Opens the fullscreen check-in station window (front desk). */
export const openKiosk = () => invoke()?.("open_kiosk");

/** Opens the schedule in its own window beside the front desk. */
export const openScheduleWindow = () => invoke()?.("open_schedule_window");
