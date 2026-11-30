import { splitMarks } from "./highlight-model";

/*
 * The found-row rule (R9): the words that matched carry the `--mark` underline, never a fill and
 * never colour alone (the underline is the signal). Screen readers read the text as it is.
 */
export function Highlight({ text, term }: { text: string; term: string }) {
  const parts = splitMarks(text, term);
  if (parts.length === 1 && !parts[0]!.mark) return text;
  return (
    <>
      {parts.map((p, i) =>
        p.mark ? (
          <mark
            key={i}
            className="bg-transparent text-inherit underline decoration-(--mark) decoration-2 underline-offset-4"
          >
            {p.text}
          </mark>
        ) : (
          <span key={i}>{p.text}</span>
        ),
      )}
    </>
  );
}
