import { answerTextBlocks } from "@academorix/api";
import { clsx } from "clsx";
import { Fragment, type ReactNode } from "react";

/*
 * The answer's text (docs/standards/ui.md "Assistant answers"). The model writes plain text with
 * light markdown; this renders paragraphs, bullet and numbered lists, headings as bold lines and
 * **bold** — as React elements, never HTML, and never a link or an image from the model (a URL
 * stays plain text). HeroUI Pro `Markdown` replaces it once its peers are approved for the bundle.
 */

/** `**bold**` as <strong>; everything else is text. */
function inline(text: string): ReactNode {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((p, i) =>
    p.startsWith("**") && p.endsWith("**") && p.length > 4 ? (
      <strong key={i} className="font-semibold">
        {p.slice(2, -2)}
      </strong>
    ) : (
      <Fragment key={i}>{p}</Fragment>
    ),
  );
}

export function AnswerText({ text, className }: { text: string; className?: string }) {
  const blocks = answerTextBlocks(text);
  return (
    <div className={clsx("type-body flex flex-col gap-2 break-words", className)}>
      {blocks.map((b, i) => {
        if (b.kind === "h")
          return (
            <p key={i} className="m-0 font-semibold">
              {inline(b.text)}
            </p>
          );
        if (b.kind === "p")
          return (
            <p key={i} className="m-0">
              {b.lines.map((l, j) => (
                <Fragment key={j}>
                  {j > 0 ? <br /> : null}
                  {inline(l)}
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
              <li key={j}>{inline(it)}</li>
            ))}
          </List>
        );
      })}
    </div>
  );
}
