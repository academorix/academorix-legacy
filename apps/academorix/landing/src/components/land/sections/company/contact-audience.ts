"use client";

/**
 * Who the visitor of /contact said they are (ACA-2339): one store, shared by the hero's picker
 * (`contact-picker.tsx`), the route panel and the form of the desk below (`contact-route-panel.tsx`,
 * `contact-form.tsx`), so they stay in step without a context across sections.
 *
 * The choice lives in the URL hash (`#owner`, `#staff`, `#family`, `#press`, `#privacy`, `#child`):
 * a link can carry it, the back button is not filled with choices (the hash is replaced, never
 * pushed), nothing is stored. A hash that is not an audience (an in-page link such as `#always`)
 * leaves the choice as it is. The server render, and a page without JavaScript, has no choice.
 */
import { useSyncExternalStore } from "react";

import {
  CONTACT_AUDIENCE_IDS,
  type ContactAudienceId,
} from "@/src/constants/marketing/content/schema/land/company.constant";

const CHANGE = "academorix:contact-audience";

/** The choice, and the page it was made on (a client navigation to another page reads the hash again). */
let state: { path: string; id: ContactAudienceId | null } | null = null;

/** The audience the hash names, or null. */
export function audienceOfHash(hash: string): ContactAudienceId | null {
  let h = hash.replace(/^#/, "");
  try {
    h = decodeURIComponent(h);
  } catch {
    return null;
  }
  return (CONTACT_AUDIENCE_IDS as readonly string[]).includes(h) ? (h as ContactAudienceId) : null;
}

function snapshot(): ContactAudienceId | null {
  const path = window.location.pathname;
  if (!state || state.path !== path) state = { path, id: audienceOfHash(window.location.hash) };
  return state.id;
}

function subscribe(onChange: () => void): () => void {
  const onHash = () => {
    const id = audienceOfHash(window.location.hash);
    if (id) state = { path: window.location.pathname, id };
    onChange();
  };
  window.addEventListener("hashchange", onHash);
  window.addEventListener(CHANGE, onChange);
  return () => {
    window.removeEventListener("hashchange", onHash);
    window.removeEventListener(CHANGE, onChange);
  };
}

/** The visitor's choice (null before one, on the server and without JavaScript). */
export function useContactAudience(): ContactAudienceId | null {
  return useSyncExternalStore(subscribe, snapshot, () => null);
}

/** Records the choice: the hash is replaced (no history entry, no scroll) and every reader updates. */
export function chooseContactAudience(id: ContactAudienceId): void {
  state = { path: window.location.pathname, id };
  try {
    window.history.replaceState(window.history.state, "", `#${id}`);
  } catch {
    // A sandboxed frame may refuse; the choice still holds for this page.
  }
  window.dispatchEvent(new Event(CHANGE));
}
