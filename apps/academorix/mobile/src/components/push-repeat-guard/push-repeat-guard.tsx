import { useEffect } from "react";
import { AppState, Platform } from "react-native";

import { dismissTrayRepeats } from "../../functions/push.function";

/**
 * Repeated pushes in the tray (ACA-2252). While the app is open, `functions/push.function.ts` hides a push whose
 * delivery id was already shown. A push that arrives while the app is in the background or closed
 * is drawn by the OS before any JavaScript runs, so a resend can sit in the tray next to the
 * original: on launch and on every return to the foreground this clears those repeats, keeping
 * the first one shown. Importing `push.function` also installs the foreground handler at start-up.
 */
export function PushRepeatGuard() {
  useEffect(() => {
    if (Platform.OS === "web") return;
    void dismissTrayRepeats();
    let last = AppState.currentState;
    const sub = AppState.addEventListener("change", (next) => {
      if (last !== "active" && next === "active") void dismissTrayRepeats();
      last = next;
    });
    return () => sub.remove();
  }, []);
  return null;
}
