/**
 * The add-on pages' own marked headline (the kit's `Marked`, one difference): a phrase of more than
 * one word carries `data-wrap`, so on a phone, where the phrase is longer than a line, the lime slab
 * wraps with the words (`.ld-hl[data-wrap]` in src/styles/land/addons.css). A single word keeps the kit's
 * slanted slab and its sweep. The kit is not edited.
 */
import { splitMark } from "@/src/functions/marketing/mark-split.function";

export function AoMarked({ title, mark }: { title: string; mark?: string }) {
  const m = splitMark(title, mark);
  if (!m) return title;
  return (
    <>
      {m.before}
      <span className="ld-hl" data-wrap={/\s/.test(m.mark.trim()) ? "" : undefined}>
        {m.mark}
      </span>
      {m.after}
    </>
  );
}
