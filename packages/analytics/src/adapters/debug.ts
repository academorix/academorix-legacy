import type { AnalyticsAdapter, TrackedEvent } from "../core/tracker";

export interface DebugAdapter extends AnalyticsAdapter {
  /** The last `limit` events, newest last — for tests and a dev overlay. */
  readonly events: readonly TrackedEvent[];
  clear(): void;
}

/**
 * The console debug adapter: logs every event locally and never sends anything, so it needs
 * no consent. Apps use it when no provider key is set (and in development alongside one).
 * Dropped (undeclared / ill-typed) properties are flagged so a catalog gap shows up early.
 */
export function debugAdapter({
  // oxlint-disable-next-line no-console -- this adapter exists to print events in development.
  log = (...args: unknown[]) => console.debug(...args),
  limit = 200,
  silent = false,
}: { log?: (...args: unknown[]) => void; limit?: number; silent?: boolean } = {}): DebugAdapter {
  const events: TrackedEvent[] = [];
  return {
    id: "debug",
    category: "local",
    get events() {
      return events;
    },
    clear: () => void events.splice(0),
    track(e) {
      events.push(e);
      if (events.length > limit) events.shift();
      if (silent) return;
      log(`[analytics] ${e.name}`, e.props);
      if (e.dropped.length)
        log(`[analytics] ${e.name}: dropped undeclared/invalid props`, e.dropped);
    },
    setConsent(c) {
      if (!silent) log("[analytics] consent", c);
    },
    setReplay(on) {
      if (!silent) log(`[analytics] replay ${on ? "on" : "off"}`);
    },
  };
}
