import { useEffect, useRef } from "react";

import { useT } from "@/components/i18n/i18n";
import { isKioskPath } from "@/functions/desktop-env.function";
import {
  readPromptedAt,
  reloadForUpdate,
  startVersionWatch,
  updateWatchEnabled,
  writePromptedAt,
} from "@/functions/app-version.function";
import { promptDue, promptHeldBy } from "@/functions/app-version-model.function";

import { notify } from "./notify";
import { modalOverlayOpen } from "./overlay-open";

/** While something holds the prompt back (an open drawer, the station), try again after this long. */
const RETRY_MS = 30_000;

/*
 * "A new version is ready" (ACA-2936; ui.md "App updates"): a neutral toast with Reload, at most once a
 * day. The page asks which build is live (`/version.json`, written by every build), and when it is not
 * the one this tab runs the toast says so. It is the soft prompt only: Reload is the one thing that
 * reloads, so nothing the person is typing is thrown away by the page itself.
 *
 * It waits, and tries again, while a drawer, sheet or dialog is open (the person is in the middle of
 * something) and never shows on the check-in station. A tab whose lazy chunk is already gone is
 * recovered by `@academorix/chunk-reload` (main.tsx); this toast is for the tab that is still working.
 *
 * Mounted once in app/providers.tsx, beside the toast region, so it covers every page of the console.
 */
export function AppUpdateHost() {
  const t = useT();
  // The latest translator, read when the toast shows, so a language change does not restart the watch.
  const words = useRef(t);
  useEffect(() => {
    words.current = t;
  }, [t]);

  useEffect(() => {
    if (!updateWatchEnabled()) return;
    let retry: number | undefined;
    const offer = () => {
      window.clearTimeout(retry);
      if (!promptDue(readPromptedAt(), Date.now())) return;
      const held = promptHeldBy({
        modalOpen: modalOverlayOpen(),
        station: isKioskPath(window.location.pathname),
      });
      if (held !== null) {
        retry = window.setTimeout(offer, RETRY_MS);
        return;
      }
      writePromptedAt(Date.now());
      const say = words.current;
      notify.info(say("console.update.ready"), {
        description: say("console.update.body"),
        action: { label: say("console.update.reload"), onPress: reloadForUpdate },
      });
    };
    const stop = startVersionWatch(offer);
    return () => {
      stop();
      window.clearTimeout(retry);
    };
  }, []);

  return null;
}
