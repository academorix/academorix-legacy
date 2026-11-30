import { useEffect, useRef } from "react";

import { useI18n } from "@/components/i18n/i18n";
import { failureBus } from "@/functions/failure-bus.function";
import { failureMessageOf, isAnnouncedEverywhere } from "@/functions/failure-message.function";
import { notify } from "@/components/notify/notify";
import { writeFailureOf } from "@/functions/write-failure.function";

/*
 * Says, once and the same on every screen, what a refused write means when no screen has a better
 * sentence (apps/academorix/docs/src/internal/standards/ui.md 5g.8, one toast for the result of what the person just did):
 *
 *   no connection         "No connection. Nothing was saved." (a write is never queued, `lib/network.ts`)
 *   too many tries        "Too many tries. You can try again in 0:45." (the server's `Retry-After`)
 *   not available         "Not available" (a principal the endpoint does not serve; nothing of why)
 *   a step-up, a 401      no toast: the step-up sheet or the sign-in is the answer
 *   a replay              "Already done." (the server answered the same intent's first result)
 *
 * It listens to the one bus the mutation cache and the transport's response observer write to
 * (`lib/failure-bus.ts`) and hushes the screen's own toast for the same press, so the two never
 * contradict each other. A refusal with a better sentence of the screen's own (the fields to mark, a
 * stale revision, a named refusal) is left to the screen: nothing here speaks for it. Mounted once,
 * inside the providers.
 */

/** The same sentence is not spoken twice inside this many milliseconds (three writes, one outage). */
const SAME_SENTENCE_MS = 4000;

export function FailureHost() {
  const { t, td } = useI18n();
  // The latest words, read by the listeners without resubscribing on every language change.
  const words = useRef({ t, td });
  useEffect(() => {
    words.current = { t, td };
  }, [t, td]);
  const spoken = useRef<{ text: string; at: number } | null>(null);

  useEffect(() => {
    const say = (text: string, kind: "error" | "info") => {
      const last = spoken.current;
      const now = Date.now();
      if (last && last.text === text && now - last.at < SAME_SENTENCE_MS) {
        // Said a moment ago: stay quiet, and keep the screen's own toast quiet too.
        notify.quiet(kind);
        return;
      }
      spoken.current = { text, at: now };
      notify.announce(text, kind);
    };

    const offFailed = failureBus.onFailed((error) => {
      // A session that ended (401) is answered by the sign-in itself, never by a toast.
      if (
        typeof error === "object" &&
        error !== null &&
        (error as { code?: unknown }).code === "unauthenticated"
      ) {
        failureBus.hush("error");
        return;
      }
      const failure = writeFailureOf(error);
      if (!isAnnouncedEverywhere(failure)) return;
      const message = failureMessageOf(failure);
      // A step-up opens its own sheet: hush the screen's "That did not work", say nothing.
      if (!message) {
        failureBus.hush("error");
        return;
      }
      const { t: tr, td: dyn } = words.current;
      say(dyn(message.key, tr("oversight.settings.error.generic"), message.values), "error");
    });

    const offReplayed = failureBus.onReplayed(() => {
      say(words.current.t("oversight.write.alreadyDone"), "info");
    });

    return () => {
      offFailed();
      offReplayed();
    };
  }, []);

  return null;
}
