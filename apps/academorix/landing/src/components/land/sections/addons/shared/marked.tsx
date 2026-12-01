/**
 * The add-on pages' own marked headline (the kit's `Marked`, one difference): a phrase of more than
 * one word carries `data-wrap`, so on a phone, where the phrase is longer than a line, the lime slab
 * wraps with the words (`.ld-hl[data-wrap]` in src/styles/land/addons.css). A single word keeps the kit's
 * slanted slab and its sweep. The kit is not edited.
 */
export function AoMarked({ title, mark }: { title: string; mark?: string }) {
  if (!mark) return title;
  const i = title.indexOf(mark);
  if (i < 0) return title;
  return (
    <>
      {title.slice(0, i)}
      <span className="ld-hl" data-wrap={/\s/.test(mark.trim()) ? "" : undefined}>
        {mark}
      </span>
      {title.slice(i + mark.length)}
    </>
  );
}
