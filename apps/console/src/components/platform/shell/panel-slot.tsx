import { Xmark } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";

import { useT } from "@/components/i18n/i18n";

import { nextPanel, type PanelId, type PanelRequest } from "./panel-model";
import { PanelResizeEdge, type PanelWidth } from "./panel-width";

/*
 * The one panel slot (R1-05): AppLayout's aside at the inline end, pushing the page, one panel at a
 * time. On desktop it opens 460 px wide and the person resizes it by its inner edge (ACA-2434,
 * panel-width.tsx); on a phone it is a sheet. Activity, Assistant and Help are its three panels. A panel's body is registered with
 * `registerPanel(id, render)` (or `useRegisterPanel`) by whatever owns it; the top bar shows an
 * Activity button only once something is registered for it. Escape closes the open panel and
 * focus goes back to the control that opened it.
 */

// --- registry (module level, so a panel registers without a provider above it) --------------

const registry = new Map<PanelId, () => ReactNode>();
const listeners = new Set<() => void>();
let version = 0;

function changed() {
  version += 1;
  for (const l of listeners) l();
}

/** Register the body of a panel. Returns the function that removes it. */
export function registerPanel(id: PanelId, render: () => ReactNode): () => void {
  registry.set(id, render);
  changed();
  return () => {
    if (registry.get(id) === render) {
      registry.delete(id);
      changed();
    }
  };
}

/** Register for the life of the calling component; the latest `render` is always the one used. */
export function useRegisterPanel(id: PanelId, render: () => ReactNode): void {
  const latest = useRef(render);
  useEffect(() => {
    latest.current = render;
  });
  useEffect(() => registerPanel(id, () => latest.current()), [id]);
}

/** Does anything render this panel? */
export function usePanelRegistered(id: PanelId): boolean {
  usePanelVersion();
  return registry.has(id);
}

/** Re-renders the caller whenever a panel registers or unregisters. */
function usePanelVersion(): number {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => version,
    () => 0,
  );
}

// --- state ------------------------------------------------------------------------------------

interface PanelSlotValue {
  openId: PanelId | null;
  open(id: PanelId): void;
  toggle(id: PanelId): void;
  close(): void;
}

const PanelSlotContext = createContext<PanelSlotValue | null>(null);

export function usePanelSlot(): PanelSlotValue {
  const v = useContext(PanelSlotContext);
  if (!v) throw new Error("usePanelSlot must be used inside PanelSlotProvider");
  return v;
}

/** Holds which panel is open and which control opened it (focus returns there on close). */
export function PanelSlotProvider({ children }: { children: ReactNode }) {
  const [openId, setOpenId] = useState<PanelId | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const request = useCallback((r: PanelRequest) => {
    setOpenId((cur) => {
      const next = nextPanel(cur, r);
      // Remember the opener only when the slot goes from closed to open.
      if (cur === null && next !== null) {
        const a = document.activeElement;
        opener.current = a instanceof HTMLElement && a !== document.body ? a : null;
      }
      return next;
    });
  }, []);
  // Closed: focus goes back to the opener (if it is still on the page).
  useEffect(() => {
    if (openId !== null) return;
    const el = opener.current;
    opener.current = null;
    if (el?.isConnected) el.focus();
  }, [openId]);
  const value = useMemo<PanelSlotValue>(
    () => ({
      openId,
      open: (id) => request({ type: "open", id }),
      toggle: (id) => request({ type: "toggle", id }),
      close: () => request({ type: "close" }),
    }),
    [openId, request],
  );
  return <PanelSlotContext.Provider value={value}>{children}</PanelSlotContext.Provider>;
}

// --- the slot ---------------------------------------------------------------------------------

/** The `aside` of AppLayout. `resize`: the desktop width and its edge (none in the phone sheet). */
export function PanelSlot({ resize }: { resize?: PanelWidth } = {}) {
  const t = useT();
  const { openId, close } = usePanelSlot();
  const titles: Record<PanelId, string> = {
    activity: t("console.shell.panelActivity"),
    assistant: t("console.shell.panelAssistant"),
    help: t("console.shell.panelHelp"),
  };
  usePanelVersion();
  const body = openId ? registry.get(openId)?.() : null;
  const section = useRef<HTMLElement>(null);
  // Moving focus in lets Escape work from the keyboard straight away.
  useEffect(() => {
    if (openId) section.current?.focus({ preventScroll: true });
  }, [openId]);
  return (
    <section
      ref={section}
      aria-label={openId ? titles[openId] : t("console.shell.panelRegion")}
      className="relative flex min-h-0 flex-1 flex-col outline-none"
      data-testid="panel-slot"
      inert={openId === null}
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key === "Escape" && !e.defaultPrevented) {
          e.stopPropagation();
          close();
        }
      }}
    >
      {openId ? (
        <>
          {resize ? <PanelResizeEdge panel={resize} /> : null}
          <header className="flex shrink-0 items-center gap-2 border-b border-separator ps-4 pe-2 pt-[max(0.5rem,env(safe-area-inset-top))] pb-2">
            <h2 className="type-h3 min-w-0 flex-1 truncate">{titles[openId]}</h2>
            <Button
              isIconOnly
              aria-label={t("console.shell.panelClose")}
              className="size-9 shrink-0"
              size="sm"
              variant="ghost"
              onPress={close}
            >
              <Xmark aria-hidden className="size-4" />
            </Button>
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto">{body}</div>
        </>
      ) : null}
    </section>
  );
}
