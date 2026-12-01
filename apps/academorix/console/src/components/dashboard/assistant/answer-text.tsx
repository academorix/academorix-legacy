import { answerTextBlocks } from "@academorix/api";
import { clsx } from "clsx";
import { Fragment, type ReactNode } from "react";

import { useHasVideoPlayer } from "@/functions/video-seek.function";

import { textHasVideoTimes } from "./video-times";
import { ClockText, VideoJumpHint } from "./video-times-view";

/*
 * The answer's text (apps/academorix/help/src/internal/standards/ui.md "Assistant answers"). The model writes plain text with
 * light markdown; this renders paragraphs, bullet and numbered lists, headings as bold lines and
 * **bold** — as React elements, never HTML, and never a link or an image from the model (a URL
 * stays plain text). HeroUI Pro `Markdown` replaces it once its peers are approved for the bundle.
 */

/** `**bold**` as <strong>; everything else is text (with jump buttons for video times: ClockText). */
function inline(text: string, jump: boolean): ReactNode {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((p, i) =>
    p.startsWith("**") && p.endsWith("**") && p.length > 4 ? (
      <strong key={i} className="font-semibold">
        {p.slice(2, -2)}
      </strong>
    ) : (
      <ClockText key={i} jump={jump} text={p} />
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
      <VideoJumpHint present={textHasVideoTimes(text)} />
    </div>
  );
}
