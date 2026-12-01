"use client";

import { ArrowRight, Xmark } from "@gravity-ui/icons";
import { Button, Tooltip } from "@heroui/react";
import { usePathname } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";

import type { Locale } from "@/src/functions/i18n/locale.function";

import { isExternal } from "../kit/link-host";
import { ExternalMark, SiteLink } from "../kit/link";
import type { BarWords } from "../sections/founding/announcement";
import { useCurrency } from "../util/preferences/currency";
import { announcementForPath } from "./announcement-action";
import { ANNOUNCEMENT_OFF_ATTR, ANNOUNCEMENT_STORAGE_KEY } from "./announcement-bar-keys";
import { linksToPage, pageOf } from "./announcement-path";
import { barWordsIn } from "./announcement-price";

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

/** Keys closed in this page view when storage is blocked. */
const closedHere = new Set<string>();

/**
 * The announcement bar (PAGE-TYPES section 11; `.ld-annc`): the first thing on a page, above the
 * header, on ink: a lime tag, one sentence, one link and a close button. It is the top of the top
 * stack (top-stack.tsx): it slides away with the header and comes back with it, and leaves only
 * through its close button (ui.md, "The landing's top stack"; ACA-2449). Once closed it stays
 * closed for the visitor (remembered by the promotion's `dismissKey`, so a revised promotion shows
 * again).
 *
 * The server sends the home page's bar and the site-wide one; this picks by the visitor's path and,
 * on any other page, asks for that page's own answer once (cached 60 s on the server). Until it
 * answers, the site-wide bar stays, so nothing flickers; a backend that does not answer changes
 * nothing, and a page's own "no bar" never removes the site-wide bar once it has painted (that
 * would shift the whole page under it): the page's answer may change the words, never the box.
 *
 * No layout shift: the server renders it, and a closed one is hidden before first paint by the
 * inline script that sets `data-annc-off` on `<html>` (CSS hides it); this component then leaves
 * the markup. On a phone the sentence is visually dropped (still read by screen readers) and the
 * link carries the message.
 *
 * A price in the sentence is in the visitor's display currency, the same one and the same table as
 * the plan cards (ACA-2364); the server render uses the locale's default currency, as the cards do.
 */
export function AnnouncementBarView({
  home,
  sitewide,
  locale,
}: {
  home: BarWords | null;
  sitewide: BarWords | null;
  locale: Locale;
}) {
  const path = pageOf(usePathname());
  const [asked, setAsked] = useState<Record<string, BarWords | null>>({});
  // A fallback bar is the same on every page: there is no endpoint to ask.
  const fallback = home?.source === "fallback" || sitewide?.source === "fallback";
  const ask = path !== "/" && !fallback && !(path in asked);

  useEffect(() => {
    if (!ask) return;
    let live = true;
    announcementForPath(path, locale)
      .then((answer) => {
        if (live && answer !== "unavailable") setAsked((a) => ({ ...a, [path]: answer }));
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [ask, path, locale]);

  // A page's own bar replaces the site-wide one; its "none" keeps the site-wide bar (no shift).
  const picked = path === "/" ? home : (asked[path] ?? sitewide);
  // A bar never shows on the page its own link points at (the founding bar on /founding), whatever
  // the backend targets say and including the fallback words.
  const bar = picked && !linksToPage(path, picked.link.href) ? picked : null;
  const hidden = useSyncExternalStore(
    subscribe,
    () =>
      !bar ||
      closedHere.has(bar.dismissKey) ||
      read() === bar.dismissKey ||
      (bar.endsAt !== null && Date.now() > new Date(bar.endsAt).getTime()),
    () => !bar,
  );

  // The price in the sentence follows the visitor's currency, from the plan cards' table (ACA-2364).
  const currency = useCurrency(locale);

  // The inline script hid the page's bar for a key it knew; a different bar (another page's own
  // promotion, a revision) is not closed, so the stylesheet's hiding must go.
  useEffect(() => {
    if (!hidden) document.documentElement.removeAttribute(ANNOUNCEMENT_OFF_ATTR);
  }, [hidden]);

  if (!bar || hidden) return null;
  const { text, places } = barWordsIn(bar, currency);

  const close = () => {
    try {
      window.localStorage.setItem(ANNOUNCEMENT_STORAGE_KEY, bar.dismissKey);
    } catch {
      // Storage blocked: closed for this page view only.
      closedHere.add(bar.dismissKey);
    }
    window.dispatchEvent(new Event(CHANGED));
    // The button leaves the page with the bar: focus moves to the header's first link, not to <body>.
    requestAnimationFrame(() => document.querySelector<HTMLElement>(".ld-header a[href]")?.focus());
  };

  return (
    <div aria-label={bar.label} className="ld-annc dark" role="region">
      <p className="ld-annc-in">
        <span className="ld-annc-tag">{bar.tag}</span>
        <span className="ld-annc-text">
          {text}
          {places ? <b> {places}</b> : null}
        </span>
        {/* The link says "See the offer" beside the sentence; on a phone the sentence drops and the
            link carries the message (CSS swaps the two spans, display: none drops the other from the
            name). Its name is its visible words (ACA-2264, label-content-name-mismatch): the label on a
            wide screen; the sentence then the label (read only) on a phone. */}
        <SiteLink
          className={`ld-more ld-annc-more${isExternal(bar.link.href) ? " is-ext" : ""}`}
          data-cta="announcement.link"
          href={bar.link.href}
          mark={false}
        >
          <span className="ld-annc-l-d">{bar.link.label}</span>
          <span className="ld-annc-l-p">
            {text}
            <span className="sr-only">, {bar.link.label}</span>
          </span>
          {/* rtl-mirrored: .ld-more svg in land.css / kit-rules.css */}
          {isExternal(bar.link.href) ? <ExternalMark /> : <ArrowRight aria-hidden="true" />}
        </SiteLink>
      </p>
      <Tooltip delay={400}>
        <Button
          isIconOnly
          aria-label={bar.dismiss}
          className="ld-annc-x max-md:size-11 max-md:min-h-11 max-md:min-w-11"
          size="sm"
          variant="ghost"
          onPress={close}
        >
          <Xmark aria-hidden="true" />
        </Button>
        <Tooltip.Content>{bar.dismiss}</Tooltip.Content>
      </Tooltip>
    </div>
  );
}
