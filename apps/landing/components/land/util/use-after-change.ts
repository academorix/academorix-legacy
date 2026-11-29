"use client";

import { useEffect, useRef } from "react";

/**
 * Runs `run` after the commit in which `value` changed (not on mount). For work that follows a
 * route change but does not read the route, where listing the route as an effect dependency would
 * only be a trigger. It runs after every render and returns at once unless `value` changed.
 */
export function useAfterChange(value: unknown, run: () => void) {
  const seen = useRef(value);
  useEffect(() => {
    if (Object.is(seen.current, value)) return;
    seen.current = value;
    run();
  });
}
