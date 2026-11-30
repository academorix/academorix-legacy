import { splitClockTimes, type ClockTime } from "@academorix/domain";
import { Button } from "@heroui/react";
import { Fragment, useLayoutEffect, useRef, useState } from "react";

import { useT } from "@/components/i18n/i18n";
import { seekVideo, useHasVideoPlayer } from "@/functions/video-seek.function";

/*
 * Match-video times in an Assistant answer (apps/academorix/docs/src/internal/standards/ui.md "Assistant answers"): a time
 * ("12:40", or a clip range "12:40–12:50", which jumps to its start) is a small button that jumps
 * the match page's player, only while such a player is on the page; otherwise it stays plain text.
 * The jump is a time in milliseconds and nothing else (no link, no address). The time itself
 * always reads left to right (dir="ltr"), also inside Arabic text.
 */

/** One time as a button: it says what it does ("Jump the video to 12:40"). */
export function JumpButton({ time }: { time: Pick<ClockTime, "text" | "fromMs"> }) {
  const t = useT();
  return (
    <Button
      aria-label={t("console.assistant.video.jumpTo", { time: time.text })}
      className="inline-flex h-auto min-h-0 px-1 py-0 align-baseline tabular-nums"
      dir="ltr"
      size="sm"
      variant="tertiary"
      onPress={() => seekVideo(time.fromMs)}
    >
      {time.text}
    </Button>
  );
}

/** Text with its video times as jump buttons while `jump` is true, else the text unchanged. */
export function ClockText({ text, jump }: { text: string; jump: boolean }) {
  if (!jump) return text;
  return (
    <>
      {splitClockTimes(text).map((p, i) =>
        p.kind === "text" ? <Fragment key={i}>{p.text}</Fragment> : <JumpButton key={i} time={p} />,
      )}
    </>
  );
}

/** A row's `at` that is a video clock: a jump button while a player is on the page, else text. */
export function ClockValue({ time, jump }: { time: ClockTime; jump: boolean }) {
  return jump ? <JumpButton time={time} /> : <span dir="ltr">{time.text}</span>;
}

/**
 * "Click a time to jump the video there." once under an answer: shown only when the answer holds
 * at least one time (`present`) and a player is on the page. The answer's text and its blocks are
 * two siblings that may both hold times, so only the first hint in the answer's container shows.
 */
export function VideoJumpHint({ present }: { present: boolean }) {
  const t = useT();
  const jump = useHasVideoPlayer();
  const ref = useRef<HTMLParagraphElement>(null);
  const [duplicate, setDuplicate] = useState(false);
  // Re-checks when the hint appears or disappears (its siblings render in the same pass).
  useLayoutEffect(() => {
    const el = ref.current;
    const scope = el?.parentElement?.parentElement;
    if (!el || !scope) return;
    const first = scope.querySelector("[data-video-jump-hint]");
    setDuplicate(first !== null && first !== el);
    // oxlint-disable-next-line react/exhaustive-effect-dependencies
  }, [present, jump]);
  if (!present || !jump) return null;
  return (
    <p ref={ref} className="type-small m-0 text-muted" data-video-jump-hint hidden={duplicate}>
      {t("console.assistant.video.hint")}
    </p>
  );
}
