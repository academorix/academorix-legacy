"use client";

/**
 * The client part of the one player card (`player-card.tsx`), ported from the Player Card Lab's
 * `bind` and `tick`: the light follows a mouse or pen over the card, and a finger dragged across
 * it, eased (12% of the way each frame); keyboard focus settles the light on the card; a press
 * turns the card over (or, on a shelf, shows it on the stage). Only CSS variables change (`--mx`,
 * `--my`, `--ang`), so only transform, opacity and gradients move. Under reduced motion the light
 * and the tilt stay still and the card turns without a sweep.
 *
 * `PlayerCardStageContext` lets the showcase stage around a card control it: which card is on the
 * stage, whether it shows its back, the tier-up wipe, the slow sway while the stage plays, and the
 * pick from the shelf.
 */
import { cn } from "@heroui/styles";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type FocusEvent,
  type PointerEvent,
  type ReactNode,
} from "react";

export type PlayerCardMode = "turn" | "pick";

/** What a showcase stage tells the cards inside it. */
export interface PlayerCardStage {
  /** The key of the card on the stage. */
  active: string;
  /** The stage's card shows its back. */
  back: boolean;
  setBack: (back: boolean) => void;
  /** The tier-up wipe: the card it plays on, and whether it is the second half (the new card). */
  wipe: { key: string; half: "out" | "in" } | null;
  /** The stage card sways slowly (the stage is playing, in view, the tab visible). */
  sway: boolean;
  /** The visitor picked a card on the shelf. */
  pick: (key: string) => void;
  /** The visitor did something with the stage card: the stage stops playing. */
  touched: () => void;
}

export const PlayerCardStageContext = createContext<PlayerCardStage | null>(null);

/** Where the light rests, and where it settles when the card has keyboard focus. */
const REST = { x: 62, y: 36 };
const FOCUSED = { x: 72, y: 28 };
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

function useReduced() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const on = () => setReduced(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return reduced;
}

export function PlayerCardShell({
  cardKey,
  sport,
  tier,
  notch,
  pattern,
  fig,
  belt,
  width,
  mode,
  stage,
  label,
  sr,
  className,
  children,
}: {
  cardKey: string;
  sport: string;
  tier: string;
  notch: number;
  pattern: string;
  fig: "num" | "time";
  belt?: string;
  width?: number;
  mode: PlayerCardMode;
  stage?: boolean;
  /** The button's name: "Turn Zayd's card over", or the shelf's "Show Zayd's football card". */
  label: string;
  /** The sentence a screen reader hears for the card. */
  sr: string;
  className?: string;
  children: ReactNode;
}) {
  const ctx = useContext(PlayerCardStageContext);
  const reduced = useReduced();
  const srId = useId();
  const ref = useRef<HTMLDivElement>(null);
  const [ownBack, setOwnBack] = useState(false);
  const onStage = !!(stage && ctx && ctx.active === cardKey);
  const back = mode === "turn" && (onStage ? ctx.back : ownBack);
  const picked = mode === "pick" && !!ctx && ctx.active === cardKey;
  const wiping = ctx?.wipe && ctx.wipe.key === cardKey && stage ? ctx.wipe.half : null;
  const sway = onStage && !!ctx?.sway && !reduced;

  // The light: where it is (x, y), where it is going (tx, ty), and why.
  const s = useRef({
    x: REST.x,
    y: REST.y,
    tx: REST.x,
    ty: REST.y,
    hover: false,
    focus: false,
    drag: null as null | { x: number; y: number; moved: boolean },
    raf: 0,
    sway: false,
  });

  const paint = useCallback(() => {
    const el = ref.current;
    const st = s.current;
    if (!el) return;
    el.style.setProperty("--mx", st.x.toFixed(2));
    el.style.setProperty("--my", st.y.toFixed(2));
    el.style.setProperty(
      "--ang",
      ((Math.atan2(st.y - 50, st.x - 50) * 180) / Math.PI + 90).toFixed(1),
    );
  }, []);

  const frame = useCallback(
    function frame(t: number) {
      const st = s.current;
      st.raf = 0;
      if (document.hidden) return;
      if (st.sway && !st.hover && !st.focus && !st.drag) {
        st.tx = 50 + 34 * Math.sin(t / 2100);
        st.ty = 44 + 22 * Math.cos(t / 2900);
      }
      const moving = Math.abs(st.tx - st.x) > 0.05 || Math.abs(st.ty - st.y) > 0.05;
      if (moving) {
        st.x += (st.tx - st.x) * 0.12;
        st.y += (st.ty - st.y) * 0.12;
        paint();
      }
      if (moving || st.sway) st.raf = requestAnimationFrame(frame);
    },
    [paint],
  );

  const kick = useCallback(() => {
    if (!s.current.raf) s.current.raf = requestAnimationFrame(frame);
  }, [frame]);

  // The stage card sways while the stage plays; it settles back when it stops.
  useEffect(() => {
    s.current.sway = sway;
    if (sway) kick();
    else if (!s.current.hover && !s.current.focus) {
      s.current.tx = REST.x;
      s.current.ty = REST.y;
      kick();
    }
  }, [sway, kick]);

  // A cancelled frame must not leave its id behind, or `kick` would think a frame is still due
  // (React's strict mode runs this cleanup once before the card is used).
  useEffect(
    () => () => {
      const st = s.current;
      cancelAnimationFrame(st.raf);
      st.raf = 0;
    },
    [],
  );

  const aim = (e: PointerEvent<HTMLDivElement>) => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    s.current.tx = clamp(((e.clientX - r.left) / r.width) * 100, 0, 100);
    s.current.ty = clamp(((e.clientY - r.top) / r.height) * 100, 0, 100);
    kick();
  };

  const settle = () => {
    const st = s.current;
    st.tx = st.focus ? FOCUSED.x : REST.x;
    st.ty = st.focus ? FOCUSED.y : REST.y;
    kick();
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (reduced) return;
    const st = s.current;
    if (e.pointerType === "touch") {
      // A finger moves the light while it is dragged across the card (the page still scrolls up
      // and down: `touch-action: pan-y`).
      if (!st.drag) return;
      if (Math.hypot(e.clientX - st.drag.x, e.clientY - st.drag.y) > 8) st.drag.moved = true;
      aim(e);
      return;
    }
    st.hover = true;
    aim(e);
  };
  /** A drag across the card is not a press: the click that ends it does not turn the card. */
  const dragged = useRef(false);
  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "touch") s.current.drag = { x: e.clientX, y: e.clientY, moved: false };
  };
  const endTouch = () => {
    const st = s.current;
    if (!st.drag) return;
    // Keep `moved` for the click that follows a drag, then forget it.
    const moved = st.drag.moved;
    st.drag = null;
    if (moved) dragged.current = true;
    settle();
  };
  const onPointerLeave = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "touch") return;
    s.current.hover = false;
    settle();
  };

  const onFocus = (e: FocusEvent<HTMLButtonElement>) => {
    if (reduced || !e.currentTarget.matches(":focus-visible")) return;
    s.current.focus = true;
    if (!s.current.hover) settle();
  };
  const onBlur = () => {
    s.current.focus = false;
    if (!s.current.hover) settle();
  };

  const press = () => {
    if (dragged.current) {
      dragged.current = false;
      return;
    }
    if (mode === "pick") {
      ctx?.pick(cardKey);
      return;
    }
    if (onStage && ctx) {
      ctx.setBack(!ctx.back);
      ctx.touched();
      return;
    }
    setOwnBack((b) => !b);
  };

  const style = {
    ...(width ? { "--w": `${width}px` } : null),
    ...(belt ? { "--belt": belt } : null),
  } as CSSProperties;

  return (
    <div
      ref={ref}
      className={cn("pc", back && "is-back", wiping && "is-wiping", className)}
      data-fig={fig}
      data-notch={notch}
      data-pat={pattern}
      data-picked={picked ? "" : undefined}
      data-sport={sport}
      data-tier={tier}
      data-wipe={wiping ?? undefined}
      style={style}
      onPointerCancel={endTouch}
      onPointerDown={onPointerDown}
      onPointerLeave={onPointerLeave}
      onPointerMove={onPointerMove}
      onPointerUp={endTouch}
    >
      <div className="pc-tilt">
        <div className="pc-shadow" />
        <div aria-hidden="true" className="pc-flip">
          {children}
        </div>
      </div>
      <div aria-hidden="true" className="pc-wipebox">
        <div className="pc-wipe">
          <s />
          <s />
          <s />
        </div>
      </div>
      {/* states: an invisible overlay; the card answers a hover with its tilt, focus has .pc-hit:focus-visible */}
      <button
        aria-describedby={srId}
        aria-label={label}
        aria-pressed={mode === "pick" ? picked : back}
        className="pc-hit"
        type="button"
        onBlur={onBlur}
        onClick={press}
        onFocus={onFocus}
      />
      <p className="sr-only" id={srId}>
        {sr}
      </p>
    </div>
  );
}
