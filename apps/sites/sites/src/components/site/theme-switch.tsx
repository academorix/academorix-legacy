"use client";

import { useSyncExternalStore } from "react";
import type { KeyboardEvent } from "react";

import { Ic } from "./icons";
import { SiteButton } from "./site-button";

/*
 * The visitor's light / dark control (canvas SiteThemeSwitch): a segmented control, System / Light
 * / Dark, each with its icon and its word. In the footer it sits beside the languages; on a phone it
 * is the menu's full-width row. The choice is kept in this browser only (localStorage, never a
 * cookie, nothing sent, never from the editor's preview) and applied to <html>; `src/functions/site-theme.function.ts` applies it before first paint on
 * the next visit. Shown only while the academy's mode follows the visitor (the server decides).
 * It renders with System selected and reads the stored choice once mounted.
 */

type Choice = "system" | "light" | "dark";
const KEY = "st-theme";
const ORDER: Choice[] = ["system", "light", "dark"];

/** Moves the page to a choice: `st-auto` follows the device, `dark` forces it, neither is light. */
function apply(choice: Choice) {
  const d = document.documentElement;
  d.classList.remove("st-auto", "dark");
  if (choice === "dark") d.classList.add("dark");
  else if (choice === "system") d.classList.add("st-auto");
}

/**
 * Puts the stored choice back on <html>. A soft navigation that swaps the language replaces the
 * root layout (React writes the server's `class` again), so `RouteEffects` calls this before
 * paint: the visitor's choice never flashes back to the site's own mode. Only a site whose control
 * is on (`data-theme-switch="on"`) is touched, as the pre-paint script does.
 */
export function applyStoredTheme() {
  if (document.documentElement.getAttribute("data-theme-switch") !== "on") return;
  apply(stored());
}

/** Everything that listens for the choice (this tab's control; other tabs arrive as `storage`). */
const listeners = new Set<() => void>();
const subscribe = (notify: () => void) => {
  listeners.add(notify);
  window.addEventListener("storage", notify);
  return () => {
    listeners.delete(notify);
    window.removeEventListener("storage", notify);
  };
};

/** The choice of this visit when the browser will not keep one (private window, blocked storage). */
let visit: Choice = "system";

function stored(): Choice {
  try {
    const v = window.localStorage.getItem(KEY);
    return v === "light" || v === "dark" ? v : "system";
  } catch {
    return visit;
  }
}

const GLYPH: Record<Choice, React.ReactNode> = {
  system: <path d="M3 5h18v11H3zM8 20h8M12 16v4" />,
  light: (
    <path d="M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
  ),
  dark: <path d="M21 13A9 9 0 1 1 11 3a7 7 0 0 0 10 10z" />,
};

export function ThemeSwitch({
  label,
  words,
  wide,
}: {
  /** The group's accessible name ("Appearance"). */
  label: string;
  words: Record<Choice, string>;
  /** The phone menu's full-width row. */
  wide?: boolean;
}) {
  // Server and first render: System; then whatever this browser stored.
  const choice = useSyncExternalStore(subscribe, stored, () => "system" as Choice);
  const pick = (next: Choice) => {
    visit = next;
    apply(next);
    // The editor's preview (`data-preview` on <html>) shows the draft only: a choice there is for
    // this view alone and never lands in the academy site's storage (ACA-995).
    if (document.documentElement.hasAttribute("data-preview")) {
      listeners.forEach((notify) => notify());
      return;
    }
    try {
      if (next === "system") window.localStorage.removeItem(KEY);
      else window.localStorage.setItem(KEY, next);
    } catch {
      // Storage may be blocked: the choice still applies to this visit.
    }
    listeners.forEach((notify) => notify());
  };
  const move = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    // Left and right follow the reading direction: in Arabic the next choice sits to the left.
    const rtl = getComputedStyle(e.currentTarget).direction === "rtl";
    const dir = rtl && /Left|Right/.test(e.key) ? -step : step;
    const next = ORDER[(ORDER.indexOf(choice) + dir + ORDER.length) % ORDER.length]!;
    pick(next);
    e.currentTarget.querySelector<HTMLButtonElement>(`[data-choice="${next}"]`)?.focus();
  };
  return (
    <div
      aria-label={label}
      className={wide ? "st-seg st-seg-m" : "st-seg"}
      onKeyDown={move}
      role="radiogroup"
    >
      {ORDER.map((c) => (
        <SiteButton
          aria-checked={choice === c}
          data-choice={c}
          key={c}
          onPress={() => pick(c)}
          role="radio"
          tabIndex={choice === c ? 0 : -1}
          type="button"
        >
          <Ic>{GLYPH[c]}</Ic>
          {words[c]}
        </SiteButton>
      ))}
    </div>
  );
}
