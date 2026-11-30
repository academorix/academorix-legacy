"use client";

import { useEffect, useRef, useState } from "react";

import { Ic } from "../icons";
import { SiteButton } from "../site-button";

/*
 * The security check of the form pages (plan R6, canvas SiteChallenge): Cloudflare Turnstile,
 * loaded from challenges.cloudflare.com on the form pages only and only when the academy's forms
 * have a site key. Most visitors see nothing ("invisible"); when Cloudflare needs a tap the box
 * shows; a failed check offers "Try the check again" and the phone. The token rides the form as
 * `cf-turnstile-response` (Turnstile writes that input itself); nothing else is sent or stored.
 */

export type CheckState = "idle" | "ask" | "ok" | "bad";

interface Words {
  confirmPerson: string;
  oneTap: string;
  checked: string;
  byCloudflare: string;
  failed: string;
  tryAgain: string;
}

interface TurnstileApi {
  render(el: HTMLElement, o: Record<string, unknown>): string;
  reset(id?: string): void;
}

const SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

function loadTurnstile(): Promise<TurnstileApi> {
  const w = window as unknown as { turnstile?: TurnstileApi };
  if (w.turnstile) return Promise.resolve(w.turnstile);
  return new Promise((resolve, reject) => {
    let el = document.querySelector<HTMLScriptElement>(`script[src="${SRC}"]`);
    if (!el) {
      el = document.createElement("script");
      el.src = SRC;
      el.async = true;
      document.head.appendChild(el);
    }
    el.addEventListener("load", () =>
      w.turnstile ? resolve(w.turnstile) : reject(new Error("no turnstile")),
    );
    el.addEventListener("error", () => reject(new Error("turnstile blocked")));
  });
}

export function Challenge({
  siteKey,
  locale,
  words,
  onState,
  failedFromServer,
  resetKey,
}: {
  siteKey: string;
  locale: string;
  words: Words;
  /** The check's state and token, so the form can wait for it before sending. */
  onState: (state: CheckState, token: string | null) => void;
  /** The server refused the token: show the failed state. */
  failedFromServer: number;
  /** Changes after every answer from the server: a token works once, so a fresh one is made. */
  resetKey: number;
}) {
  const box = useRef<HTMLDivElement>(null);
  const id = useRef<string | null>(null);
  const api = useRef<TurnstileApi | null>(null);
  const [state, setState] = useState<CheckState>("idle");
  const asked = useRef(false);
  const report = useRef(onState);
  useEffect(() => {
    report.current = onState;
  });

  useEffect(() => {
    let gone = false;
    const set = (s: CheckState, token: string | null = null) => {
      if (gone) return;
      setState(s);
      report.current(s, token);
    };
    loadTurnstile()
      .then((t) => {
        if (gone || !box.current) return;
        api.current = t;
        id.current = t.render(box.current, {
          sitekey: siteKey,
          language: locale,
          appearance: "interaction-only",
          "response-field-name": "cf-turnstile-response",
          "before-interactive-callback": () => {
            asked.current = true;
            set("ask");
          },
          callback: (token: string) => set(asked.current ? "ok" : "idle", token),
          "error-callback": () => set("bad"),
          "expired-callback": () => set("idle"),
        });
      })
      .catch(() => set("bad"));
    return () => {
      gone = true;
    };
    // The widget renders once per form; a retry resets it.
    // oxlint-disable-next-line exhaustive-deps
  }, [siteKey, locale]);

  // An answer from the server moves the state in the same render (no extra pass through an effect);
  // the effect below only tells the form and asks Cloudflare for a fresh token.
  const failedHere = resetKey !== 0 && failedFromServer > 0 && failedFromServer === resetKey;
  const [seen, setSeen] = useState({ resetKey: 0, failedFromServer: 0 });
  if (seen.resetKey !== resetKey || seen.failedFromServer !== failedFromServer) {
    setSeen({ resetKey, failedFromServer });
    if (resetKey !== 0) setState(failedHere ? "bad" : "idle");
  }
  useEffect(() => {
    if (resetKey === 0) return;
    if (failedFromServer > 0 && failedFromServer === resetKey) {
      report.current("bad", null);
      return;
    }
    asked.current = false;
    report.current("idle", null);
    if (api.current && id.current) api.current.reset(id.current);
  }, [resetKey, failedFromServer]);

  const retry = () => {
    setState("idle");
    report.current("idle", null);
    if (api.current && id.current) api.current.reset(id.current);
  };

  return (
    <>
      {state === "bad" ? (
        <>
          <div className="w4-cf bad" role="alert">
            <span>
              <Ic name="warning" size={18} />
            </span>
            <span className="w4-cfw">
              <b className="st-small">{words.failed}</b>
            </span>
          </div>
          <div className="st-actions">
            <SiteButton className="st-btn st-btn-ghost" onPress={retry} type="button">
              <Ic name="refresh" size={16} />
              {words.tryAgain}
            </SiteButton>
          </div>
        </>
      ) : state === "ok" ? (
        <div className="w4-cf ok" role="status">
          <span className="ap-eic ok">
            <Ic name="check" size={18} />
          </span>
          <span className="w4-cfw">
            <b className="st-small">{words.checked}</b>
            <span className="st-meta">{words.byCloudflare}</span>
          </span>
        </div>
      ) : null}
      <div
        aria-label={words.byCloudflare}
        className={state === "ask" ? "w4-cf" : "sr"}
        role="group"
      >
        <div className="bf-ts" ref={box} />
        {state === "ask" ? (
          <span className="w4-cfw">
            <b className="st-small">{words.confirmPerson}</b>
            <span className="st-meta">{words.oneTap}</span>
          </span>
        ) : null}
      </div>
    </>
  );
}
