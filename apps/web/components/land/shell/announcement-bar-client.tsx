"use client";

import { Xmark } from "@gravity-ui/icons";
import { useSyncExternalStore } from "react";

import { More } from "../kit/base";
import { ANNOUNCEMENT_STORAGE_KEY } from "./announcement-bar-keys";

/** Fired in this tab when the bar is closed (the `storage` event covers other tabs). */
const CHANGED = "ax:announcement";

function read(): string | null {
  try {
    return window.localStorage.getItem(ANNOUNCEMENT_STORAGE_KEY);
  } catch {
    return null;
  }
}

function subscribe(notify: () => void) {
  window.addEventListener("storage", notify);
  window.addEventListener(CHANGED, notify);
  return () => {
    window.removeEventListener("storage", notify);
    window.removeEventListener(CHANGED, notify);
  };
}

/** Closed in this page view when storage is blocked. */
let closedHere = false;

/**
 * The announcement bar (PAGE-TYPES section 11; `.ld-annc`): the first thing on a page, above the
 * header, on ink: a lime tag, one sentence, one link and a close button. It scrolls away with the
 * page and stays closed for the visitor once closed.
 *
 * No layout shift: the server renders it, and a closed one is hidden before first paint by the
 * inline script that sets `data-annc-off` on `<html>` (CSS hides it); this component then leaves
 * the markup. On a phone the sentence is visually dropped (still read by screen readers) and the
 * link carries the message.
 */
export function AnnouncementBarView({
  tag,
  text,
  places,
  link,
  label,
  dismiss,
  offerKey,
  closesAt,
}: {
  tag: string;
  text: string;
  /** "3 places left." or null when the count is unknown. */
  places: string | null;
  link: { label: string; href: string };
  label: string;
  dismiss: string;
  /** Closing it is remembered for this key: a new offer shows the bar again. */
  offerKey: string;
  closesAt: string;
}) {
  const hidden = useSyncExternalStore(
    subscribe,
    () => closedHere || read() === offerKey || Date.now() > new Date(closesAt).getTime(),
    () => false,
  );
  if (hidden) return null;

  const close = () => {
    try {
      window.localStorage.setItem(ANNOUNCEMENT_STORAGE_KEY, offerKey);
    } catch {
      // Storage blocked: closed for this page view only.
      closedHere = true;
    }
    window.dispatchEvent(new Event(CHANGED));
  };

  return (
    <div aria-label={label} className="ld-annc dark" role="region">
      <p className="ld-annc-in">
        <span className="ld-annc-tag">{tag}</span>
        <span className="ld-annc-text">
          {text}
          {places ? <b> {places}</b> : null}
        </span>
        <More className="ld-annc-more" href={link.href} track="announcement.link">
          {link.label}
        </More>
      </p>
      <button
        aria-label={dismiss}
        className="ld-annc-x hover:bg-default active:scale-[0.97] active:bg-surface-tertiary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus motion-reduce:active:scale-100"
        title={dismiss}
        type="button"
        onClick={close}
      >
        <Xmark aria-hidden="true" />
      </button>
    </div>
  );
}
