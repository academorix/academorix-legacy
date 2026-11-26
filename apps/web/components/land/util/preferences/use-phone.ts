"use client";

import { useSyncExternalStore } from "react";

const PHONE = "(max-width: 767.98px)";

function subscribe(fn: () => void) {
  const mq = window.matchMedia(PHONE);
  mq.addEventListener("change", fn);
  return () => mq.removeEventListener("change", fn);
}

/** True at phone width (below 768 px). The server and the first render assume a wider screen. */
export function usePhone() {
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(PHONE).matches,
    () => false,
  );
}
