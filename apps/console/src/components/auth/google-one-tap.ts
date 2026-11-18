import { useEffect, useRef } from "react";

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

let loading: Promise<void> | null = null;
function loadGsi(): Promise<void> {
  if (window.google?.accounts?.id) return Promise.resolve();
  loading ??= new Promise<void>((resolve, reject) => {
    const s = document.createElement("script");
    s.src = SRC;
    s.async = true;
    s.addEventListener("load", () => resolve());
    s.addEventListener("error", () => {
      loading = null;
      reject(new Error("gsi"));
    });
    document.head.appendChild(s);
  });
  return loading;
}

/** Shows One Tap while `enabled`; calls `onCredential` with Google's ID token. */
export function useGoogleOneTap(enabled: boolean, onCredential: (idToken: string) => void) {
  const cb = useRef(onCredential);
  cb.current = onCredential;
  useEffect(() => {
    if (!enabled || !GOOGLE_CLIENT_ID) return;
    let live = true;
    loadGsi()
      .then(() => {
        const id = window.google?.accounts?.id;
        if (!live || !id) return;
        id.initialize({
          client_id: GOOGLE_CLIENT_ID,
          callback: (r) => {
            if (live && r.credential) cb.current(r.credential);
          },
          use_fedcm_for_prompt: true,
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
  }, [enabled]);
}
