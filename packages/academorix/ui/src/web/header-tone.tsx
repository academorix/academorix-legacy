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

/*
 * The header over a hero (B1). A hero declares its tone; at the top both bars (the main bar and the
 * product sub-bar) are transparent over it and use its text colours; once the hero has scrolled away
 * they become the solid header of the page theme. The app's header reads `useHeaderMode()` and puts
 * `data-header-mode` / `data-header-tone` on its root (`parts.css` does the rest); the hero part
 * (`ImmersiveHero`) registers itself here.
 */
export type HeroTone = "dark" | "light";
export type HeaderMode = "over-hero" | "solid";
export interface HeaderState {
  mode: HeaderMode;
  tone: HeroTone | null;
}

/** The mode for a hero whose bottom edge is `heroBottom` px below the viewport top. */
export function headerModeFor(heroBottom: number, headerHeight: number): HeaderMode {
  return heroBottom > headerHeight ? "over-hero" : "solid";
}

interface Registry {
  state: HeaderState;
  register: (el: Element, tone: HeroTone) => () => void;
}

const SOLID: HeaderState = { mode: "solid", tone: null };
const Context = createContext<Registry | null>(null);

export function HeaderToneProvider({
  children,
  headerHeight = 64,
  initialTone = null,
}: {
  children: ReactNode;
  /** The header's height in px: the hero is "behind" it while it extends below this line. */
  headerHeight?: number;
  /** The tone the page's hero declares, known on the server: no flash before the first scroll read. */
  initialTone?: HeroTone | null;
}) {
  const [state, setState] = useState<HeaderState>(
    initialTone ? { mode: "over-hero", tone: initialTone } : SOLID,
  );
  const observer = useRef<IntersectionObserver | null>(null);
  const hero = useRef<{ el: Element; tone: HeroTone } | null>(null);

  const register = useCallback(
    (el: Element, tone: HeroTone) => {
      hero.current = { el, tone };
      observer.current?.disconnect();
      if (typeof IntersectionObserver === "undefined") {
        setState({ mode: "over-hero", tone });
        return () => {};
      }
      // The line `headerHeight` px under the top: while any of the hero is below it, the header
      // is over the hero.
      observer.current = new IntersectionObserver(
        ([entry]) => {
          if (!entry) return;
          setState(
            entry.isIntersecting
              ? { mode: "over-hero", tone }
              : { mode: headerModeFor(entry.boundingClientRect.bottom, headerHeight), tone },
          );
        },
        { rootMargin: `-${headerHeight}px 0px 0px 0px`, threshold: 0 },
      );
      observer.current.observe(el);
      return () => {
        observer.current?.disconnect();
        hero.current = null;
        setState(SOLID);
      };
    },
    [headerHeight],
  );

  const value = useMemo(() => ({ state, register }), [state, register]);
  useEffect(() => () => observer.current?.disconnect(), []);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

/** What the header draws now: over a hero in its tone, or solid. Solid when there is no provider. */
export function useHeaderMode(): HeaderState {
  return useContext(Context)?.state ?? SOLID;
}

/** For the hero part: tell the header this page has a hero of this tone. */
export function useHeroRegistration(tone: HeroTone): (el: Element | null) => void {
  const registry = useContext(Context);
  const cleanup = useRef<(() => void) | null>(null);
  return useCallback(
    (el: Element | null) => {
      cleanup.current?.();
      cleanup.current = el && registry ? registry.register(el, tone) : null;
    },
    [registry, tone],
  );
}
