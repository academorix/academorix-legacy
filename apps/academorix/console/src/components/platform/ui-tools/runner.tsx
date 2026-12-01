import type { UiActionName, UiResult } from "@academorix/domain";
import { ACADEMORIX_LOCALES, type AcademorixLocale } from "@academorix/i18n/definitions";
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
import { useLocation, useNavigate } from "react-router";

import { useI18n } from "@/components/i18n/i18n";
import { useTheme } from "@/components/theme/theme";

import { findAnchor } from "../guide-anchor";
import { usePreferences } from "../preferences";
import {
  announcementFor,
  CONSOLE_GLOBAL_ACTIONS,
  planUiOp,
  statusOf,
  undoOp,
  type UiFrameLike,
  type UiOp,
  type UndoValue,
} from "./runner-model";
import { UiSpotlight } from "./spotlight";
import { useLatest } from "@/hooks/use-latest";

/*
 * The console runner for client UI tools (ADR 0037). The assistant panel hands it each `ui` frame;
 * it checks the frame against its own copy of the catalogue (`planUiOp` → `checkUiFrame`), runs the
 * operation with the person's own session (the router, the theme, preferences, i18n, the shell's
 * open events) and answers a status word. It never presses a control or submits anything:
 * spotlight only highlights with "Press here".
 *
 * Accessibility (ADR 0037 §8, apps/academorix/help/src/internal/standards/ui.md "AI-driven changes and guides"): every change is
 * announced in a polite live region; after a page change focus moves to the page's heading; an
 * opened drawer takes focus itself; spotlight never moves focus and announces the control's name;
 * under reduced motion nothing scrolls smoothly.
 *
 * The screen's registered actions: the shell registers the ones that work everywhere; a list's
 * table adds set_filter / set_search while it owns the address bar (`useRegisterUiActions`).
 */

type Listener = () => void;
const registered = new Map<symbol, readonly UiActionName[]>();
const listeners = new Set<Listener>();
let snapshot: readonly UiActionName[] = [];
const emit = () => {
  snapshot = [...new Set([...registered.values()].flat())].sort();
  listeners.forEach((l) => l());
};

/** Register UI actions this screen can run while the component is mounted. */
export function useRegisterUiActions(actions: readonly UiActionName[] | null) {
  const key = actions?.join(",") ?? "";
  useEffect(() => {
    if (!key) return;
    const token = Symbol("ui-actions");
    registered.set(token, key.split(",") as UiActionName[]);
    emit();
    return () => {
      registered.delete(token);
      emit();
    };
  }, [key]);
}

/** The actions the current screen registered (sent as `context.uiActions`). */
export function screenUiActions(): readonly UiActionName[] {
  return snapshot;
}

export function useScreenUiActions(): readonly UiActionName[] {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => snapshot,
    () => snapshot,
  );
}

export interface UiRunResult {
  status: UiResult;
  /** Undo-tier actions: what Undo puts back. */
  previous?: UndoValue;
  /** What was announced (the reply lists it as a step). */
  announced: string;
}

interface UiToolsState {
  run(f: UiFrameLike): Promise<UiRunResult>;
  undo(previous: UndoValue): void;
  announce(text: string): void;
  spotlight(anchor: string, label: string): boolean;
}

const Ctx = createContext<UiToolsState | null>(null);

const prefersReducedMotion = () =>
  typeof window !== "undefined" &&
  window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;

/** Focus the new page's heading once it renders (predictable focus after an AI page change). */
function focusHeading() {
  window.setTimeout(() => {
    const h = document.querySelector<HTMLElement>("main h1, [data-page-title], h1");
    if (!h) return;
    if (!h.hasAttribute("tabindex")) h.setAttribute("tabindex", "-1");
    h.focus({ preventScroll: prefersReducedMotion() });
  }, 250);
}

export function UiToolsProvider({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const location = useLocation();
  const { t, setLocale } = useI18n();
  const theme = useTheme();
  const { prefs, setPreference } = usePreferences();
  const [live, setLive] = useState("");
  const [spot, setSpot] = useState<{ anchor: string; label: string; at: number } | null>(null);
  const loc = useLatest(location);
  const latest = useLatest({ theme, prefs });

  // The ones that work on every console screen.
  useRegisterUiActions(CONSOLE_GLOBAL_ACTIONS);

  const announce = useCallback((text: string) => {
    // Clear first so the same words are announced again.
    setLive("");
    window.setTimeout(() => setLive(text), 30);
  }, []);

  const spotlight = useCallback((anchor: string, label: string) => {
    const el = findAnchor(anchor);
    if (!el) return false;
    el.scrollIntoView({
      block: "center",
      inline: "nearest",
      behavior: prefersReducedMotion() ? "auto" : "smooth",
    });
    setSpot({ anchor, label, at: Date.now() });
    return true;
  }, []);

  /** Performs one operation as the person; returns whether it ran (and what Undo restores). */
  const perform = useCallback(
    (op: UiOp): { ran: boolean; previous?: UndoValue } => {
      const { theme: th, prefs: p } = latest.current;
      switch (op.kind) {
        case "refuse":
          return { ran: false };
        case "navigate":
          void navigate(op.path);
          focusHeading();
          return { ran: true };
        case "event":
          window.dispatchEvent(new CustomEvent(op.name, { detail: op.detail }));
          return { ran: true };
        case "focusAnchor": {
          const el = findAnchor(op.anchor);
          const target = el?.querySelector<HTMLElement>("button, input, [role=combobox]") ?? el;
          if (!target) return { ran: false };
          target.focus();
          target.click();
          return { ran: true };
        }
        case "close": {
          const params = new URLSearchParams(loc.current.search);
          if (params.has("open")) {
            params.delete("open");
            const qs = params.toString();
            void navigate({ pathname: loc.current.pathname, search: qs ? `?${qs}` : "" });
          } else
            document.dispatchEvent(
              new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
            );
          return { ran: true };
        }
        case "spotlight":
          return { ran: spotlight(op.anchor, op.labelKey ? t.dynamic(op.labelKey, "") : "") };
        case "colourMode": {
          if (th.modeLocked) return { ran: false };
          const previous: UndoValue = { kind: "colourMode", value: th.appearance.mode };
          th.setAppearance({ mode: op.value });
          return { ran: true, previous };
        }
        case "density": {
          const previous: UndoValue = { kind: "density", value: p.density };
          setPreference("density", op.value);
          return { ran: true, previous };
        }
        case "sidebar": {
          const previous: UndoValue = { kind: "sidebar", value: p.sidebar };
          setPreference("sidebar", op.value);
          return { ran: true, previous };
        }
        case "language": {
          if (!ACADEMORIX_LOCALES.isLocale(op.value)) return { ran: false };
          setLocale(op.value as AcademorixLocale);
          return { ran: true };
        }
      }
    },
    [loc, latest, navigate, setLocale, setPreference, spotlight, t],
  );

  /** The announcement for an operation, translated (labels are catalogue keys). */
  const say = useCallback(
    (op: UiOp, ran: boolean) => {
      const a = announcementFor(op, ran);
      const values = Object.fromEntries(
        Object.entries(a.labels ?? {}).map(([k, v]) => [k, v ? t.dynamic(v, "") : ""]),
      );
      return t.dynamic(a.key, "", values);
    },
    [t],
  );

  const run = useCallback(
    async (f: UiFrameLike): Promise<UiRunResult> => {
      const op = planUiOp(f, {
        pathname: loc.current.pathname,
        search: loc.current.search,
        screen: screenUiActions(),
      });
      const r = perform(op);
      const said = say(op, r.ran);
      announce(said);
      return {
        status: statusOf(op, r.ran),
        ...(r.previous ? { previous: r.previous } : {}),
        announced: said,
      };
    },
    [loc, announce, perform, say],
  );

  const undo = useCallback(
    (previous: UndoValue) => {
      perform(undoOp(previous));
      announce(t("console.assistant.ui.announce.undone"));
    },
    [announce, perform, t],
  );

  const value = useMemo(
    () => ({ run, undo, announce, spotlight }),
    [run, undo, announce, spotlight],
  );
  return (
    <Ctx.Provider value={value}>
      {children}
      <p aria-atomic aria-live="polite" className="sr-only" data-testid="ui-tools-live">
        {live}
      </p>
      {spot ? (
        <UiSpotlight
          key={spot.at}
          anchor={spot.anchor}
          label={spot.label}
          reducedMotion={prefersReducedMotion()}
          onDone={() => setSpot(null)}
        />
      ) : null}
    </Ctx.Provider>
  );
}

/** The runner (inside UiToolsProvider); null outside it (tests, isolated renders). */
export function useUiRunner(): UiToolsState | null {
  return useContext(Ctx);
}
