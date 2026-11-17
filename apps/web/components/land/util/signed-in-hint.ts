"use client";

import { useSyncExternalStore } from "react";

/** The console sets this non-secret cookie on the parent domain while someone is signed in. */
const COOKIE = "amx_signed_in=1";

const subscribe = () => () => {};
const read = () => document.cookie.split(/;\s*/).includes(COOKIE);
const onServer = () => false;

/**
 * True when the console's signed-in hint cookie is present. A hint only — it grants nothing
 * and the console still checks the session. `false` on the server and while hydrating (React
 * renders the server snapshot first, so the markup matches), then the cookie's value.
 */
export function useSignedInHint(): boolean {
  return useSyncExternalStore(subscribe, read, onServer);
}
