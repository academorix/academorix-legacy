"use client";

import { Display, Moon, Sun } from "@gravity-ui/icons";
import { useTheme } from "next-themes";
import { type KeyboardEvent, useRef, useSyncExternalStore } from "react";

import { COPY } from "@/src/constants/copy.constant";
import { LANG_META, type Lang } from "@/src/functions/i18n.function";

import {
  SEGMENT_GROUP,
  SEGMENT_ITEM,
  SEGMENT_OFF,
  SEGMENT_ON,
} from "../switcher-style/switcher-style";

const OPTIONS = [
  { id: "light", Icon: Sun },
  { id: "dark", Icon: Moon },
  { id: "system", Icon: Display },
] as const;

const noop = () => () => {};

/**
 * Light / Dark / System as one segment (C3) across the sidebar foot, ported from the landing's
 * switch (apps/academorix/landing `components/land/shell/theme-switch.tsx`): a labelled radio group with a visible
 * word on each choice, so the choice is never shown by colour or an icon alone. Nothing is marked as
 * chosen until mounted, so the server and the first client render agree. Arrow keys move the choice
 * (mirrored right to left), Home and End jump to the ends; one item is in the tab order.
 */
export function HelpThemeSwitch({ lang }: { lang: Lang }) {
  const { theme, setTheme } = useTheme();
  const mounted = useSyncExternalStore(
    noop,
    () => true,
    () => false,
  );
  const copy = COPY[lang].theme;
  const items = useRef<(HTMLButtonElement | null)[]>([]);
  const current = mounted ? OPTIONS.findIndex((o) => o.id === theme) : -1;

  function choose(index: number) {
    const next = (index + OPTIONS.length) % OPTIONS.length;
    setTheme(OPTIONS[next].id);
    items.current[next]?.focus();
  }

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const forward = LANG_META[lang].dir === "rtl" ? "ArrowLeft" : "ArrowRight";
    const back = LANG_META[lang].dir === "rtl" ? "ArrowRight" : "ArrowLeft";
    const moves: Record<string, number> = {
      [forward]: index + 1,
      ArrowDown: index + 1,
      [back]: index - 1,
      ArrowUp: index - 1,
      Home: 0,
      End: OPTIONS.length - 1,
    };
    if (!(event.key in moves)) return;
    event.preventDefault();
    choose(moves[event.key]);
  }

  return (
    <div aria-label={copy.label} className={SEGMENT_GROUP} role="radiogroup">
      {OPTIONS.map(({ id, Icon }, index) => {
        const on = index === current;
        return (
          <button
            key={id}
            ref={(el) => {
              items.current[index] = el;
            }}
            aria-checked={on}
            className={`${SEGMENT_ITEM} ${on ? SEGMENT_ON : SEGMENT_OFF}`}
            role="radio"
            tabIndex={on || (current === -1 && index === 0) ? 0 : -1}
            type="button"
            onClick={() => setTheme(id)}
            onKeyDown={(event) => onKeyDown(event, index)}
          >
            <Icon aria-hidden="true" className="size-3.5 shrink-0" />
            <span className="truncate">{copy[id]}</span>
          </button>
        );
      })}
    </div>
  );
}
