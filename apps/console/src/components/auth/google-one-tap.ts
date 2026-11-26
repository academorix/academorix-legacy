import { createElement, useEffect, useRef } from "react";

/*
 * Google One Tap on web (Google Identity Services, FedCM). Only the PUBLIC OAuth client id is
 * used (`VITE_GOOGLE_CLIENT_ID`) and only when the server lists Google among its providers; the
 * ID token Google returns is verified by the identity service, which holds the secret. Dismissing
 * or ignoring the prompt is silent — the buttons below stay the way in.
 */

interface GoogleId {
  initialize(config: {
    client_id: string;
    callback: (r: { credential?: string }) => void;
    use_fedcm_for_prompt: boolean;
    /** Where the prompt renders when the browser does not use FedCM (Google's own iframe). */
    prompt_parent_id?: string;
    cancel_on_tap_outside: boolean;
    auto_select: boolean;
    itp_support: boolean;
  }): void;
  prompt(): void;
  cancel(): void;
}
declare global {
  interface Window {
    google?: { accounts?: { id?: GoogleId } };
  }
}

export const GOOGLE_CLIENT_ID = (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined) || "";
const SRC = "https://accounts.google.com/gsi/client";

/** The element our non-FedCM prompt renders into (`GoogleOneTapHost`). */
export const ONE_TAP_HOST_ID = "google-one-tap-host";

/**
 * The client script for the page's language (ACA-2098): Google words its prompt from `hl`, so an
 * Arabic page gets an Arabic prompt. Only the language part of the locale ("ar-AE" -> "ar").
 */
export function gsiSrc(locale: string | null | undefined): string {
  const hl = (locale ?? "").split(/[-_]/)[0]?.toLowerCase() ?? "";
  return /^[a-z]{2,3}$/.test(hl) ? `${SRC}?hl=${hl}` : SRC;
}

let loading: Promise<void> | null = null;
let loadedSrc: string | null = null;
function loadGsi(src: string): Promise<void> {
  // The script reads `hl` once: a page whose language changed loads it again in the new one.
  if (loadedSrc && loadedSrc !== src) {
    document.querySelector(`script[data-gsi]`)?.remove();
    if (window.google) delete window.google.accounts;
    loading = null;
  }
  if (window.google?.accounts?.id && loadedSrc === src) return Promise.resolve();
  loadedSrc = src;
  loading ??= new Promise<void>((resolve, reject) => {
    const s = document.createElement("script");
    s.src = src;
    s.async = true;
    s.dataset.gsi = "";
    s.addEventListener("load", () => resolve());
    s.addEventListener("error", () => {
      loading = null;
      loadedSrc = null;
      reject(new Error("gsi"));
    });
    document.head.appendChild(s);
  });
  return loading;
}

/**
 * Where Google's prompt renders when the browser does not use FedCM: at the top inline end, under
 * the sign-in header (so it covers neither the language menu nor the consent card, which sits at
 * the bottom start, a bottom sheet on phones). Where Chrome uses FedCM the BROWSER draws the
 * prompt, in its own corner and its own language: no page can move or reword it.
 */
export function GoogleOneTapHost() {
  return createElement("div", {
    id: ONE_TAP_HOST_ID,
    className: "pointer-events-auto fixed end-4 top-16 z-50 max-w-[calc(100vw-2rem)]",
    "data-testid": "google-one-tap-host",
  });
}

/** Shows One Tap while `enabled`; calls `onCredential` with Google's ID token. */
export function useGoogleOneTap(
  enabled: boolean,
  onCredential: (idToken: string) => void,
  locale?: string,
) {
  const cb = useRef(onCredential);
  cb.current = onCredential;
  useEffect(() => {
    if (!enabled || !GOOGLE_CLIENT_ID) return;
    let live = true;
    loadGsi(gsiSrc(locale))
      .then(() => {
        const id = window.google?.accounts?.id;
        if (!live || !id) return;
        id.initialize({
          client_id: GOOGLE_CLIENT_ID,
          callback: (r) => {
            if (live && r.credential) cb.current(r.credential);
          },
          use_fedcm_for_prompt: true,
          // Used only where FedCM is not (Safari, Firefox): Google's iframe goes in our host.
          ...(document.getElementById(ONE_TAP_HOST_ID)
            ? { prompt_parent_id: ONE_TAP_HOST_ID }
            : {}),
          cancel_on_tap_outside: false,
          auto_select: false,
          itp_support: true,
        });
        id.prompt();
      })
      .catch(() => undefined); // blocked or offline: the buttons remain
    return () => {
      live = false;
      window.google?.accounts?.id?.cancel();
    };
  }, [enabled, locale]);
}
