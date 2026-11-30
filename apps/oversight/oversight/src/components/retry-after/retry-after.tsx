import { useEffect, useState } from "react";

import { Notice } from "@/components/notice/notice";
import { useT } from "@/components/i18n/i18n";
import {
  clock,
  deadlineOf,
  retryAfterOf,
  secondsLeft,
  waitState,
  type WaitState,
} from "@/functions/countdown.function";

/*
 * "Too many tries. You can try again in 0:45": the server's `Retry-After` counted down, for the action
 * that was refused (apps/academorix/docs/src/internal/specs/oversight-api.md 7.2, `resource_exhausted`). `useRetryAfter(error)` is
 * the one reading of it: pass the failed call's error and it says whether the action must still wait
 * (disable it while `waiting`), how many seconds are left and, once the wait is over, that the action
 * may be tried again. The deadline is fixed when the refusal arrives and the clock reads from it, so a
 * hidden tab shows the right time on return. A new refusal starts a new wait; no error, no wait.
 */

export interface RetryAfter {
  state: WaitState;
  /** The action must not be offered yet. */
  waiting: boolean;
  /** Whole seconds left (0 once over). */
  seconds: number;
  /** The wait the server named, fixed at the refusal (for the one line a screen reader hears). */
  named: number | undefined;
  /** `m:ss`, or `h:mm:ss`. */
  clock: string;
}

export function useRetryAfter(error: unknown): RetryAfter {
  const named = retryAfterOf(error);
  const [track, setTrack] = useState<{ error: unknown; deadline: number | null }>(() => ({
    error,
    deadline: deadlineOf(named, Date.now()),
  }));
  // A new refusal is a new wait.
  // oxlint-disable-next-line react/purity -- the moment a refusal arrives is the one fact kept, read once per new error
  if (track.error !== error) setTrack({ error, deadline: deadlineOf(named, Date.now()) });
  const [now, setNow] = useState(() => Date.now());
  const { deadline } = track;
  useEffect(() => {
    if (deadline === null) return;
    // One tick a second until the deadline has passed, then the clock stops by itself.
    const tick = () => {
      const at = Date.now();
      setNow(at);
      if (at >= deadline) clearInterval(every);
    };
    const every = setInterval(tick, 1000);
    const first = setTimeout(tick, 0);
    return () => {
      clearInterval(every);
      clearTimeout(first);
    };
  }, [deadline]);
  const state = waitState(named, deadline, now);
  // The clock may read an older `now` for one render after a new refusal: never more than was named.
  const seconds = named === undefined ? 0 : Math.min(named, secondsLeft(deadline, now));
  return {
    state,
    waiting: state === "counting" || state === "long",
    seconds,
    named,
    clock: clock(seconds),
  };
}

/**
 * The notice of a refused write inside its sheet or section: what happened, the clock, and "You can
 * try again now" when it ends. It draws nothing for an error that is not a rate limit that named a wait.
 * The ticking numbers are hidden from the screen reader, which hears one sentence when the notice
 * appears and one when the wait is over.
 */
export function RateLimitNotice({ error }: { error: unknown }) {
  const t = useT();
  const wait = useRetryAfter(error);
  if (wait.state === "none" || wait.named === undefined) return null;
  const over = wait.state === "over";
  const long = wait.state === "long";
  return (
    <Notice kind="warning" role="status" title={t("oversight.write.limited.title")}>
      <span aria-hidden>
        {over
          ? t("oversight.write.limited.over")
          : long
            ? t("oversight.write.limited.later")
            : t("oversight.write.limited.wait", { time: wait.clock })}
      </span>
      <span className="sr-only">
        {over
          ? t("oversight.write.limited.over")
          : long
            ? t("oversight.write.limited.later")
            : t("oversight.write.limited.wait", { time: clock(wait.named) })}
      </span>
    </Notice>
  );
}
