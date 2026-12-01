"use client";

import { Xmark } from "@gravity-ui/icons";
import { Button, Tooltip } from "@heroui/react";
import { useSyncExternalStore } from "react";

import { More } from "#components/land/kit/base";

/** Where a visitor's "dismissed" is kept (this browser only). Holds the offer key it was for. */
const STORAGE_KEY = "ax.founding.bar";
/** Fired in this tab when the bar is dismissed (the `storage` event covers other tabs). */
const CHANGED = "ax:founding-bar";

function read(): string | null {
  try {
    return window.localStorage.getItem(STORAGE_KEY);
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

/** Dismissed in this page view when storage is blocked. */
let dismissedHere = false;

/**
 * The founding announcement bar (client part of `home-bar.tsx`): slim and dark, never lime, one
 * sentence, the places clause only when the server returned a number, a link and a close button.
 * Closing hides it in this browser until the offer changes; past its end instant (when it has one)
 * it is gone.
 */
export function FoundingBarView({
  chip,
  text,
  places,
  link,
  label,
  dismiss,
  offerKey,
  closesAt,
}: {
  chip: string;
  text: string;
  /** "3 places left." or null when the count is unknown. */
  places: string | null;
  link: { label: string; href: string };
  label: string;
  dismiss: string;
  offerKey: string;
  /** Past this instant the bar is gone; null = no end date. */
  closesAt: string | null;
}) {
  const hidden = useSyncExternalStore(
    subscribe,
    () =>
      dismissedHere ||
      read() === offerKey ||
      (closesAt !== null && Date.now() > new Date(closesAt).getTime()),
    () => false,
  );

  if (hidden) return null;

  const close = () => {
    try {
      window.localStorage.setItem(STORAGE_KEY, offerKey);
    } catch {
      // Storage blocked: hidden for this page view only.
      dismissedHere = true;
    }
    window.dispatchEvent(new Event(CHANGED));
  };

  return (
    <div aria-label={label} className="dark fd-bar" role="region">
      <p className="fd-bar-in">
        <span className="ld-st new">{chip}</span>
        <span>
          {text}
          {places ? <b> {places}</b> : null}
        </span>
        <More className="fd-bar-more" href={link.href} track="founding.bar">
          {link.label}
        </More>
      </p>
      <Tooltip delay={400}>
        <Button
          isIconOnly
          aria-label={dismiss}
          className="fd-x"
          size="sm"
          variant="ghost"
          onPress={close}
        >
          <Xmark aria-hidden="true" />
        </Button>
        <Tooltip.Content>{dismiss}</Tooltip.Content>
      </Tooltip>
    </div>
  );
}
