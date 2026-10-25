import { useEffect, useRef } from "react";

/*
 * Google One Tap on web (Google Identity Services, FedCM). Only the PUBLIC OAuth client id is
 * used (`VITE_GOOGLE_CLIENT_ID`) and only when the server lists Google among its providers (the
 * caller gates `enabled` on it); the ID token Google returns is verified by the identity service,
 * which holds the secret. Dismissing or ignoring the prompt is silent — the buttons stay the way in.
 *
 * CON-002: GSI is initialised once per page (a second `initialize()` logs a warning), and the
 * prompt is cancelled only while it may still be open — cancelling one FedCM already ended
 * (a visitor not signed in to Google) makes GSI log an AbortError. Chrome's own "accounts list is
 * empty" line comes from the browser and can't be silenced by the page.
 */

interface GoogleId {
  initialize(config: {
    client_id: string;
    callback: (r: { credential?: string }) => void;
    use_fedcm_for_prompt: boolean;
    cancel_on_tap_outside: boolean;
    auto_select: boolean;
    itp_support: boolean;
  }): void;
  prompt(moment?: (n: { getMomentType(): "display" | "skipped" | "dismissed" }) => void): void;
  cancel(): void;
}
declare global {
  interface Window {
    google?: { accounts?: { id?: GoogleId } };
  }
}

export const GOOGLE_CLIENT_ID = (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined) || "";
const SRC = "https://accounts.google.com/gsi/client";

let loading: Promise<void> | null = null;
function loadGsi(): Promise<void> {
  if (window.google?.accounts?.id) return Promise.resolve();
  loading ??= new Promise<void>((resolve, reject) => {
    const s = document.createElement("script");
    s.src = SRC;
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => {
      loading = null;
      reject(new Error("gsi"));
    };
    document.head.appendChild(s);
  });
  return loading;
}

/** The mounted hook's credential handler; GSI's one callback (set at initialise) calls it. */
let receiver: ((idToken: string) => void) | null = null;
let initialized = false;

/** Shows One Tap while `enabled`; calls `onCredential` with Google's ID token. */
export function useGoogleOneTap(enabled: boolean, onCredential: (idToken: string) => void) {
  const cb = useRef(onCredential);
  cb.current = onCredential;
  useEffect(() => {
    if (!enabled || !GOOGLE_CLIENT_ID) return;
    let live = true;
    let open = false;
    loadGsi()
      .then(() => {
        const id = window.google?.accounts?.id;
        if (!live || !id) return;
        if (!initialized) {
          id.initialize({
            client_id: GOOGLE_CLIENT_ID,
            callback: (r) => {
              if (r.credential) receiver?.(r.credential);
            },
            use_fedcm_for_prompt: true,
            cancel_on_tap_outside: false,
            auto_select: false,
            itp_support: true,
          });
          initialized = true;
        }
        receiver = (t) => cb.current(t);
        open = true;
        // Skipped (no Google session, FedCM refused) or dismissed: nothing left to cancel.
        id.prompt((n) => {
          if (n.getMomentType() !== "display") open = false;
        });
      })
      .catch(() => undefined); // blocked or offline: the buttons remain
    return () => {
      live = false;
      receiver = null;
      if (open) window.google?.accounts?.id?.cancel();
    };
  }, [enabled]);
}
