import {
  DEFAULT_APPEARANCE,
  previewTheme,
  readAppearance,
  type AppearancePreference,
  type TenantThemeInput,
  type ThemeOutput,
} from "@academorix/theming";
import {
  applyTheme,
  applyThemeColor,
  createThemeStorage,
  ensureTransitionStyle,
  prePaintRecord,
  resolveMode,
  themeColor,
} from "@academorix/theming/web";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { THEME_DEFS, THEME_STORAGE_PREFIX } from "../../functions/theme-defs.function";
import {
  BRAND_RESET_EVENT,
  mayStoreBrand,
  resetAcademyBrand,
} from "../../functions/theme-reset.function";
import {
  CONSOLE_APEX,
  currentCustomDomainHint,
  currentWorkspaceHint,
} from "../../functions/workspace-host.function";

/*
 * The console's theme runtime (spec 043). Inputs: the active academy's Tenant Theme Input and
 * the member's Appearance Preference (mode, colour preset, text size). Output: one Theme Output
 * from @academorix/theming, applied to :root — animated 240 ms unless the OS asks for reduced
 * motion — and stored as the Pre-paint Theme that index.html applies before first paint (no
 * flash in a tab or the installed PWA). `system` mode follows the OS live.
 *
 * Night (dark) stays the default when nothing is chosen (brand rule). The server inputs are fed
 * in by <ThemeSync> (signed in, inside the API providers); this provider owns the computation.
 */

/** The mode the screen is painted in. */
export type ResolvedTheme = "light" | "dark";
/**
 * The person's choice (ui.md 5g.12: Light, Dark and "Match device"): `system` follows the OS live
 * and resolves to light or dark.
 */
export type Theme = ResolvedTheme | "system";
/** Pre-043 key: the light/dark toggle. Still written so a signed-out screen keeps the mode. */
export const THEME_KEY = "academorix.console.theme";
const APPEARANCE_KEY = "academorix.appearance";
/** When this device's person last chose an appearance (ISO): a stale server copy must not undo it. */
const APPEARANCE_AT_KEY = "academorix.appearance.changedAt";

/** The time of this device's latest appearance choice, or null when none was made since. */
export function appearanceChangedAt(): string | null {
  try {
    return window.localStorage.getItem(APPEARANCE_AT_KEY);
  } catch {
    return null;
  }
}

const storage = createThemeStorage(THEME_STORAGE_PREFIX);

/**
 * The academy's session ended (sign-out, expiry, a signed-out cold start) or a new one began:
 * drop its stored themes and, unless the page is legitimately branded (a workspace host, a
 * `?workspace=` hint, a custom domain: or `keepLive`), its live brand too: back to the Academorix
 * baseline. Keeps the light / dark preference. The provider hears the event and forgets the
 * academy id (so a mode toggle can't re-store it); a kept-live page keeps its public brand.
 */
export function clearAcademyBrand(opts: { keepLive?: boolean } = {}): void {
  if (typeof document === "undefined") return;
  const keepLive = opts.keepLive ?? !!(currentWorkspaceHint() || currentCustomDomainHint());
  if (keepLive) storage.clearAll();
  else resetAcademyBrand(storage, document.documentElement, document);
  window.dispatchEvent(new CustomEvent(BRAND_RESET_EVENT, { detail: { keepLive } }));
}

interface ThemeState {
  /** The applied mode (a `system` choice resolved against the OS). */
  theme: ResolvedTheme;
  resolvedTheme: ResolvedTheme;
  /** The person's choice, `system` included (the set-up profile step, Preferences). */
  mode: Theme;
  /** Choose light, dark or "Match device" (the account menu toggles light / dark). */
  setTheme(theme: Theme): void;
  /** The member's Appearance Preference (local first, server once known). */
  appearance: AppearancePreference;
  setAppearance(patch: Partial<AppearancePreference>): void;
  /** The academy's theme input (null = baseline). */
  tenantInput: TenantThemeInput | null;
  /** The academy locks the mode (8.8). */
  modeLocked: boolean;
  output: ThemeOutput;
  /** Fed by <ThemeSync>. */
  feed(f: Feed): void;
  /**
   * Paint an unsaved theme over the academy's (the onboarding branding step's draft); null
   * returns to the saved one. Never written to the pre-paint store: it is not the academy's yet.
   */
  setPreview(input: TenantThemeInput | null): void;
}

interface Feed {
  tenantId?: string | null;
  tenantInput?: TenantThemeInput | null;
  /** The server's appearance (null = never saved). */
  serverAppearance?: AppearancePreference | null;
  /** Persist an appearance change to the server. */
  persist?: ((a: AppearancePreference) => void) | null;
}

const ThemeContext = createContext<ThemeState | null>(null);

/** The member's stored choice; `explicit` is false when they never chose (academy default applies). */
function storedAppearance(defaultMode: Theme): { a: AppearancePreference; explicit: boolean } {
  try {
    const raw = window.localStorage.getItem(APPEARANCE_KEY);
    const a = raw ? readAppearance(JSON.parse(raw)) : null;
    if (a) return { a, explicit: true };
    const legacy = window.localStorage.getItem(THEME_KEY);
    if (legacy === "light" || legacy === "dark")
      return { a: { ...DEFAULT_APPEARANCE, mode: legacy }, explicit: true };
  } catch {
    /* storage blocked */
  }
  return { a: { ...DEFAULT_APPEARANCE, mode: defaultMode }, explicit: false };
}

const prefersDark = () =>
  typeof window !== "undefined" && !!window.matchMedia?.("(prefers-color-scheme: dark)").matches;
const prefersReducedMotion = () =>
  typeof window !== "undefined" &&
  !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

export function ThemeProvider({
  children,
  defaultTheme = "dark",
}: {
  children: ReactNode;
  defaultTheme?: Theme;
}) {
  const [initial] = useState(() => storedAppearance(defaultTheme));
  const [appearance, setAppearanceState] = useState<AppearancePreference>(initial.a);
  const [explicit, setExplicit] = useState(initial.explicit);
  const [tenantId, setTenantId] = useState<string | null>(null);
  const [tenantInput, setTenantInput] = useState<TenantThemeInput | null>(null);
  const [previewInput, setPreviewInput] = useState<TenantThemeInput | null>(null);
  const [osDark, setOsDark] = useState(prefersDark);
  const persistRef = useRef<((a: AppearancePreference) => void) | null>(null);
  const applied = useRef(false);
  const ownsPointer = useRef(false);
  // Until the academy's theme is known, the pre-paint script's work stands: applying the
  // baseline first would flash Academorix colours before the academy's (5.3).
  const [fed, setFed] = useState(false);

  // 5.6: `system` follows the OS, live.
  useEffect(() => {
    const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
    if (!mq) return;
    const on = () => setOsDark(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);

  useEffect(() => {
    const on = (e: Event) => {
      setTenantId(null);
      ownsPointer.current = false; // this tab's own reset: the next academy may write again
      if ((e as CustomEvent<{ keepLive?: boolean }>).detail?.keepLive) return;
      setTenantInput(null);
      setPreviewInput(null);
      setFed(true);
    };
    window.addEventListener(BRAND_RESET_EVENT, on);
    return () => window.removeEventListener(BRAND_RESET_EVENT, on);
  }, []);

  const output = useMemo(
    () =>
      previewTheme(
        previewInput ?? tenantInput,
        explicit
          ? appearance
          : { ...appearance, mode: (previewInput ?? tenantInput)?.defaultMode ?? defaultTheme },
        THEME_DEFS,
      ),
    [previewInput, tenantInput, appearance, explicit, defaultTheme],
  );
  const mode = resolveMode(output.mode, osDark);

  useEffect(() => {
    const root = document.documentElement;
    const last = storage.active();
    if (!fed && !applied.current && last && storage.read(last)) return;
    ensureTransitionStyle(document);
    // The first apply only animates when it changes what the pre-paint script painted (5.3).
    const painted = root.getAttribute("data-theme-hash");
    const animate =
      applied.current ||
      (painted !== null && painted !== output.hash) ||
      (painted === null && !output.isBaseline);
    applyTheme(root, output, { mode, animate, reducedMotion: prefersReducedMotion() });
    // The browser chrome / installed-PWA title bar takes the academy's ground (11.17).
    applyThemeColor(document, themeColor(output, mode));
    applied.current = true;
    // Never on the sign-in host (its storage outlives the app host's sign-out), and not after
    // another tab cleared the pointer (this tab's sign-out, or a sign-out elsewhere).
    const host = typeof window === "undefined" ? "" : window.location.hostname;
    if (
      mayStoreBrand({
        tenantId,
        preview: !!previewInput,
        host,
        apex: CONSOLE_APEX,
        ownsPointer: ownsPointer.current,
        active: storage.active(),
      }) &&
      tenantId
    ) {
      storage.write(tenantId, prePaintRecord(output));
      storage.setActive(tenantId);
      ownsPointer.current = true;
    }
    if (explicit)
      try {
        window.localStorage.setItem(THEME_KEY, mode);
      } catch {
        /* storage blocked: the choice lasts for this visit */
      }
  }, [output, mode, tenantId, explicit, fed, previewInput]);

  const setAppearance = useCallback((patch: Partial<AppearancePreference>) => {
    setExplicit(true);
    setAppearanceState((prev) => {
      const next = { ...prev, ...patch };
      try {
        window.localStorage.setItem(APPEARANCE_KEY, JSON.stringify(next));
        window.localStorage.setItem(APPEARANCE_AT_KEY, new Date().toISOString());
      } catch {
        /* storage blocked */
      }
      persistRef.current?.(next);
      return next;
    });
  }, []);

  const feed = useCallback((f: Feed) => {
    if (f.tenantId !== undefined) {
      setTenantId(f.tenantId);
      if (f.tenantId === null) storage.setActive(null);
    }
    const input = f.tenantInput;
    if (input !== undefined) {
      // Same content, new object (a refetched Member Config): keep the old one so nothing re-renders.
      setTenantInput((prev) => (JSON.stringify(prev) === JSON.stringify(input) ? prev : input));
      setFed(true);
    }
    if (f.persist !== undefined) persistRef.current = f.persist;
    if (f.serverAppearance) {
      const server = f.serverAppearance;
      setExplicit(true);
      setAppearanceState((prev) =>
        JSON.stringify(prev) === JSON.stringify(server) ? prev : server,
      );
      try {
        window.localStorage.setItem(APPEARANCE_KEY, JSON.stringify(server));
      } catch {
        /* storage blocked */
      }
    }
  }, []);

  const value = useMemo<ThemeState>(
    () => ({
      theme: mode,
      resolvedTheme: mode,
      mode: explicit ? appearance.mode : output.mode,
      setTheme: (t) => {
        if (!tenantInput || tenantInput.allowUserMode) setAppearance({ mode: t });
      },
      appearance: explicit ? appearance : { ...appearance, mode: output.mode },
      setAppearance,
      tenantInput,
      modeLocked: !!tenantInput && !tenantInput.allowUserMode,
      output,
      feed,
      setPreview: setPreviewInput,
    }),
    [mode, appearance, explicit, setAppearance, tenantInput, output, feed],
  );
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeState {
  const t = useContext(ThemeContext);
  if (!t) throw new Error("useTheme must be used inside <ThemeProvider>");
  return t;
}

/** The academy whose theme the pre-paint script would paint (null = none stored). */
export const storedBrandTenant = (): string | null => storage.active();

/** The stored theme of the last active academy is not the baseline (signed-out Powered-by). */
export function lastAcademyIsBranded(): boolean {
  const id = storage.active();
  return id ? storage.read(id)?.isBaseline === false : false;
}
