/*
 * The hover card of a shape on the plan (W9): its name, what it is and its size in metres, shown beside the
 * shape the pointer is over or the keyboard is on. It floats over the surface (one of the few things that may),
 * is never a target itself, and repeats what the shape's own accessible name already says, so a screen reader
 * does not hear it twice (aria-hidden). Places only: a shape has a name and a size, never a person.
 */

const HALF = 112;

export function ShapeCard(p: {
  /** Screen position of the shape's top middle, in the plan's pixels. */
  x: number;
  y: number;
  /** The plan's own size in pixels, to keep the card inside it. */
  width: number;
  dir: "ltr" | "rtl";
  name: string;
  /** "Padel court · 20 x 10 m". */
  detail: string;
}) {
  const left = Math.min(Math.max(p.x, HALF), Math.max(HALF, p.width - HALF));
  const below = p.y < 72;
  return (
    <div
      aria-hidden
      className={`pointer-events-none absolute w-max max-w-56 -translate-x-1/2 rounded-surface border border-separator bg-overlay px-3 py-2 shadow-[var(--overlay-shadow)] ${below ? "" : "-translate-y-full"}`}
      data-testid="shape-card"
      dir={p.dir}
      // rtl-physical: a screen position on a drawing that never mirrors
      style={{ left, top: below ? p.y + 14 : p.y - 10 }}
    >
      <p className="truncate type-label">{p.name}</p>
      <p className="truncate type-caption text-muted">{p.detail}</p>
    </div>
  );
}
