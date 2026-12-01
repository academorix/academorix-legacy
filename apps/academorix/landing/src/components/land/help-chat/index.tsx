"use client";

import { usePathname } from "next/navigation";
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";

import { isTokenPage } from "@/src/functions/recognition/token-pages.function";

import { AiMark } from "../brand/ai-mark";
import { useSiteCopy } from "../util/site-copy";
import { HELP_OPEN_EVENT, helpStatus } from "./ask";

/*
 * The site assistant "Ask Academorix AI" (board LandHelpChat), on every page: the launcher at the
 * bottom end corner and, once pressed, the panel beside the page (no scrim: it works with the page).
 *
 * Lazy: before the first press this is one fixed button and one status request, made when the
 * browser is idle; the panel's code (panel.tsx, HeroUI field) loads on the first press (or on
 * hover / focus of the launcher, a head start). The launcher shows only when the backend says the
 * assistant is on (`ai.publicHelp`); off, there is no button at all (state 6). Fixed, so it never
 * moves the page. The conversation lives in memory for the open page only.
 */

const loadPanel = () => import("./panel");
const Panel = lazy(loadPanel);

type IdleWindow = Window & {
  requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number;
  cancelIdleCallback?: (id: number) => void;
};

/** Not on a token page (a plain page: no help chat, no request made from it). */
export function HelpChat() {
  return isTokenPage(usePathname()) ? null : <HelpChatDock />;
}

function HelpChatDock() {
  const { locale, settings } = useSiteCopy();
  const copy = settings.helpChat;
  const [enabled, setEnabled] = useState(false);
  // The public Turnstile site key, only while the backend asks for the check (ACA-2952).
  const [siteKey, setSiteKey] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  // The panel was asked for once: it stays mounted (hidden while closed) so the conversation
  // survives a close for as long as the page is open.
  const [wanted, setWanted] = useState(false);
  const [ready, setReady] = useState(false);
  const launcher = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(false);

  useEffect(() => {
    if (!copy) return;
    const ctl = new AbortController();
    const check = () => {
      void helpStatus(ctl.signal).then((status) => {
        if (ctl.signal.aborted) return;
        setEnabled(status.enabled);
        setSiteKey(status.siteKey);
      });
    };
    const w = window as IdleWindow;
    const idle = w.requestIdleCallback?.(check, { timeout: 4000 });
    const timer = idle === undefined ? window.setTimeout(check, 1500) : undefined;
    return () => {
      ctl.abort();
      if (idle !== undefined) w.cancelIdleCallback?.(idle);
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [copy]);

  // "Ask a question" elsewhere on the site (the contact page) opens the assistant: the event is
  // answered (default prevented) only while the assistant is on, so the link keeps working when off.
  useEffect(() => {
    if (!enabled) return;
    const onOpen = (e: Event) => {
      e.preventDefault();
      setWanted(true);
      setOpen(true);
    };
    window.addEventListener(HELP_OPEN_EVENT, onOpen);
    return () => window.removeEventListener(HELP_OPEN_EVENT, onOpen);
  }, [enabled]);

  // Focus goes back to the launcher once it shows again after a close.
  useEffect(() => {
    if (!open && returnFocus.current) {
      returnFocus.current = false;
      launcher.current?.focus();
    }
  }, [open]);

  const close = useCallback(() => {
    returnFocus.current = true;
    setOpen(false);
  }, []);
  const onReady = useCallback(() => setReady(true), []);

  if (!copy || !enabled) return null;

  const loading = open && !ready;
  return (
    <div className="hc-dock" data-open={open && ready ? "" : undefined}>
      {wanted ? (
        <Suspense fallback={null}>
          <Panel
            copy={copy}
            locale={locale}
            open={open}
            siteKey={siteKey}
            onClose={close}
            onReady={onReady}
          />
        </Suspense>
      ) : null}
      {/* states: hover, pressed, focus-visible and loading are in src/styles/land/help-chat.css (.hc-btn) */}
      <button
        aria-busy={loading || undefined}
        aria-expanded={open && ready}
        aria-haspopup="dialog"
        aria-label={loading ? copy.opening : undefined}
        className="hc-btn"
        data-back={wanted ? "" : undefined}
        data-cta="help-chat.open"
        hidden={open && ready}
        ref={launcher}
        type="button"
        onClick={() => {
          setWanted(true);
          setOpen(true);
        }}
        onFocus={() => void loadPanel()}
        onPointerEnter={() => void loadPanel()}
      >
        <AiMark className="hc-btn-mark size-5" working={loading} />
        <span>{copy.open}</span>
      </button>
    </div>
  );
}
