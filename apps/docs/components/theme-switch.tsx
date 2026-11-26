"use client";

import { type KeyboardEvent, useCallback, useSyncExternalStore } from "react";

import type { HelpCopy } from "@/lib/copy";
import {
  DEFAULT_THEME,
  isThemeChoice,
  THEME_STORAGE_KEY,
  THEMES,
  type ThemeChoice,
} from "@/lib/theme";

import { DisplayIcon, MoonIcon, SunIcon } from "./icons";
import { THEME_GROUP, THEME_ITEM } from "./switcher-style";

const ICONS = { light: SunIcon, dark: MoonIcon, system: DisplayIcon } as const;

function readChoice(): ThemeChoice {
  try {
    const stored = localStorage.getItem(THEME_STORAGE_KEY);
    return isThemeChoice(stored) ? stored : DEFAULT_THEME;
  } catch {
    return DEFAULT_THEME;
  }
}

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  return () => window.removeEventListener("storage", onChange);
}

/**
 * The reader's theme choice and a setter. Fumadocs' provider runs next-themes, which the docs app
 * does not import itself: next-themes keeps the choice under its storage key and follows a `storage`
 * event for that key (its cross-tab sync), so the setter writes the key and announces it on this tab
 * too; the provider then swaps the `dark` class. Nothing is chosen on the server render, so the
 * server and the first client render agree.
 */
export function useThemeChoice(): [ThemeChoice | null, (next: ThemeChoice) => void] {
  const choice = useSyncExternalStore(subscribe, readChoice, () => null);
  const set = useCallback((next: ThemeChoice) => {
    try {
      localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // Storage blocked (a private window): the event below still switches this page.
    }
    window.dispatchEvent(new StorageEvent("storage", { key: THEME_STORAGE_KEY, newValue: next }));
  }, []);
  return [choice, set];
}

/**
 * Light, Dark and System (ACA-2350): a radio group in the site's field look, each choice an icon
 * AND its word, the chosen one in the ACA-2286 selected look (tint, ring, strong text) and
 * `aria-checked`, so the choice never rests on colour alone. Same build as the landing's
 * `components/land/shell/theme-switch.tsx`.
 */
export function HelpThemeSwitch({ copy }: { copy: HelpCopy["theme"] }) {
  const [choice, setChoice] = useThemeChoice();
  // A radio group is one tab stop; the arrow keys move the choice (the reading direction's way).
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const rtl = getComputedStyle(e.currentTarget).direction === "rtl";
    const step = { ArrowDown: 1, ArrowUp: -1, ArrowRight: rtl ? -1 : 1, ArrowLeft: rtl ? 1 : -1 }[
      e.key
    ];
    if (!step) return;
    e.preventDefault();
    const at = THEMES.indexOf(choice ?? DEFAULT_THEME);
    const next = THEMES[(at + step + THEMES.length) % THEMES.length]!;
    setChoice(next);
    e.currentTarget.querySelector<HTMLButtonElement>(`[data-theme-choice="${next}"]`)?.focus();
  };
  return (
    <div aria-label={copy.label} className={THEME_GROUP} onKeyDown={onKeyDown} role="radiogroup">
      {THEMES.map((id) => {
        const Icon = ICONS[id];
        const on = choice === id;
        return (
          <button
            key={id}
            aria-checked={on}
            className={THEME_ITEM}
            data-theme-choice={id}
            onClick={() => setChoice(id)}
            role="radio"
            tabIndex={on || (choice === null && id === DEFAULT_THEME) ? 0 : -1}
            type="button"
          >
            <Icon className="size-3.5 shrink-0" />
            <span className="truncate">{copy[id]}</span>
          </button>
        );
      })}
    </div>
  );
}
