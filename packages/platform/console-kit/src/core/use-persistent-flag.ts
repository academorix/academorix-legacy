import { useCallback, useState } from "react";

/*
 * A boolean remembered in localStorage: a per-browser convenience only (a panel open or shut).
 * Storage can throw (private window, blocked site data): the flag then lasts for this visit.
 */

function readFlag(key: string, fallback: boolean): boolean {
  try {
    const v = window.localStorage.getItem(key);
    return v === null ? fallback : v === "1";
  } catch {
    return fallback;
  }
}

/** A boolean remembered in localStorage (per-browser convenience only). */
export function usePersistentFlag(key: string, fallback = false): [boolean, (v: boolean) => void] {
  const [state, setState] = useState(() =>
    typeof window === "undefined" ? fallback : readFlag(key, fallback),
  );
  const [lastKey, setLastKey] = useState(key);
  if (lastKey !== key) {
    setLastKey(key);
    setState(typeof window === "undefined" ? fallback : readFlag(key, fallback));
  }
  const set = useCallback(
    (v: boolean) => {
      setState(v);
      try {
        window.localStorage.setItem(key, v ? "1" : "0");
      } catch {
        /* storage blocked — the toggle still works for this visit */
      }
    },
    [key],
  );
  return [state, set];
}
