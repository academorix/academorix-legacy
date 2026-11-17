import { answerTextBlocks } from "@academorix/api";
import { splitClockTimes } from "@academorix/domain";
import { Button } from "@heroui/react";
import { clsx } from "clsx";
import { Fragment, type ReactNode } from "react";

import { useHasVideoPlayer, seekVideo } from "@/lib/video-seek";
import { useT } from "@/lib/i18n";

/*
 * The answer's text (docs/standards/ui.md "Assistant answers"). The model writes plain text with
 * light markdown; this renders paragraphs, bullet and numbered lists, headings as bold lines and
 * **bold** — as React elements, never HTML, and never a link or an image from the model (a URL
 * stays plain text). HeroUI Pro `Markdown` replaces it once its peers are approved for the bundle.
 */

/**
 * Match-video times in an answer ("12:34", "20:05–20:15") become buttons that jump the match
 * page's player, only while such a player is on the page. The text is the model's, the jump is a
 * time in milliseconds and nothing else (no link, no address).
 */
function Times({ text, jump }: { text: string; jump: boolean }) {
  const t = useT();
  if (!jump) return text;
  return (
    <>
      {splitClockTimes(text).map((p, i) =>
        p.kind === "text" ? (
          <Fragment key={i}>{p.text}</Fragment>
        ) : (
          <Button
            key={i}
            aria-label={t("console.assistant.video.jumpTo", { time: p.text })}
            className="inline-flex h-auto min-h-0 px-1 py-0 align-baseline tabular-nums"
            size="sm"
            variant="tertiary"
            onPress={() => seekVideo(p.fromMs)}
          >
            {p.text}
          </Button>
        ),
      )}
    </>
  );
}

/** `**bold**` as <strong>; everything else is text (with jump buttons for video times). */
function inline(text: string, jump: boolean): ReactNode {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((p, i) =>
    p.startsWith("**") && p.endsWith("**") && p.length > 4 ? (
      <strong key={i} className="font-semibold">
        {p.slice(2, -2)}
      </strong>
    ) : (
      <Times key={i} jump={jump} text={p} />
    ),
  );
}

export function AnswerText({ text, className }: { text: string; className?: string }) {
  const blocks = answerTextBlocks(text);
  const jump = useHasVideoPlayer();
  return (
    <div className={clsx("type-body flex flex-col gap-2 break-words", className)}>
      {blocks.map((b, i) => {
        if (b.kind === "h")
          return (
            <p key={i} className="m-0 font-semibold">
              {inline(b.text, jump)}
            </p>
          );
        if (b.kind === "p")
          return (
            <p key={i} className="m-0">
              {b.lines.map((l, j) => (
                <Fragment key={j}>
                  {j > 0 ? <br /> : null}
                  {inline(l, jump)}
                </Fragment>
              ))}
            </p>
          );
        const List = b.kind === "ul" ? "ul" : "ol";
        return (
          <List
            key={i}
            className={clsx(
              "m-0 flex flex-col gap-1 ps-5",
              b.kind === "ul" ? "list-disc" : "list-decimal",
            )}
          >
            {b.items.map((it, j) => (
              <li key={j}>{inline(it, jump)}</li>
            ))}
          </List>
        );
      })}
    </div>
  );
}
