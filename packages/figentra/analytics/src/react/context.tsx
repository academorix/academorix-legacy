import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";

import type { Catalog, EventProps } from "../core/catalog";
import type { ConsentState } from "../core/consent";
import type { AcademorixEvents } from "../core/events";
import type { Analytics } from "../core/tracker";

/*
 * React bindings shared by web and native. The tracker is created once per app (outside
 * React) and handed to <AnalyticsProvider>; components read it with hooks.
 */

interface Ctx {
  analytics: Analytics<Catalog>;
  settingsOpen: boolean;
  setSettingsOpen: (open: boolean) => void;
}

const AnalyticsContext = createContext<Ctx | null>(null);

export function AnalyticsProvider({
  analytics,
  children,
}: {
  analytics: Analytics<any>;
  children: ReactNode;
}) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const value = useMemo(
    () => ({ analytics, settingsOpen, setSettingsOpen }),
    [analytics, settingsOpen],
  );
  return <AnalyticsContext.Provider value={value}>{children}</AnalyticsContext.Provider>;
}

/** The tracker, or null outside a provider (components then track nothing — never throw). */
export function useAnalytics<C extends Catalog = AcademorixEvents>(): Analytics<C> | null {
  return (useContext(AnalyticsContext)?.analytics as Analytics<C> | undefined) ?? null;
}

/** A stable `track(name, props)` for the standard catalog (a no-op outside a provider). */
export function useTrack<C extends Catalog = AcademorixEvents>() {
  const a = useAnalytics<C>();
  return useCallback(
    <K extends keyof C & string>(name: K, props: EventProps<C[K]>) => a?.track(name, props),
    [a],
  );
}

/** Send a page view whenever `path` changes (web routers). */
export function useTrackPage(path: string | null | undefined) {
  const a = useAnalytics();
  useEffect(() => {
    if (a && path) a.page(path);
  }, [a, path]);
}

/** Send a screen view whenever the screen gains focus / changes (native). */
export function useTrackScreen(screen: string | null | undefined, path?: string) {
  const a = useAnalytics();
  useEffect(() => {
    if (a && screen) a.screen(screen, path);
  }, [a, screen, path]);
}

const UNSET: ConsentState = {
  status: "unset",
  choices: { necessary: true, analytics: false, replay: false, marketing: false },
  policyVersion: 1,
  updatedAt: null,
};
const noop = () => () => undefined;

/** Consent state + actions for a banner or a settings screen. */
export function useConsent() {
  const ctx = useContext(AnalyticsContext);
  const store = ctx?.analytics.consent;
  const state = useSyncExternalStore(
    store ? store.subscribe : noop,
    () => (store ? store.get() : UNSET),
    () => (store ? store.get() : UNSET),
  );
  const record = useCallback(
    (s: ConsentState) =>
      ctx?.analytics.track("consent_updated", {
        analytics: s.choices.analytics,
        replay: s.choices.replay,
        marketing: s.choices.marketing,
      }),
    [ctx],
  );
  return {
    state,
    /** The banner should show: nothing chosen yet, or the person opened the settings. */
    shouldAsk: state.status === "unset" || Boolean(ctx?.settingsOpen),
    settingsOpen: Boolean(ctx?.settingsOpen),
    openSettings: () => ctx?.setSettingsOpen(true),
    closeSettings: () => ctx?.setSettingsOpen(false),
    acceptAll: () =>
      store && (record(store.dispatch({ type: "accept_all" })), ctx?.setSettingsOpen(false)),
    rejectAll: () =>
      store && (record(store.dispatch({ type: "reject_all" })), ctx?.setSettingsOpen(false)),
    /** `marketing` omitted = denied (surfaces without ad tags). */
    save: (analytics: boolean, replay: boolean, marketing = false) =>
      store &&
      (record(store.dispatch({ type: "save", analytics, replay, marketing })),
      ctx?.setSettingsOpen(false)),
    withdraw: () => store && record(store.dispatch({ type: "withdraw" })),
  };
}
