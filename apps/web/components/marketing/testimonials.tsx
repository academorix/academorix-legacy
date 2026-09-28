/**
 * Social proof, placeholder edition. Every name and academy here is invented and labelled as
 * such; swap in real quotes (with written permission) once pilot academies sign off. Quotes
 * describe workflow, never results nobody measured (brand voice rule 03).
 */
const QUOTES = [
  {
    quote:
      "Saturday used to start with forty messages asking who's playing. Now the coaches look at one list and the parents already know.",
    name: "Placeholder name",
    role: "Academy director · Sample multi-sport academy",
  },
  {
    quote:
      "I take the register at the poolside with no signal and it's there when I get back to reception. That alone changed my evenings.",
    name: "Placeholder name",
    role: "Head swim coach · Sample aquatics club",
  },
  {
    quote:
      "Two kids, two sports, one app. I can see both schedules and pay the term in the same place.",
    name: "Placeholder name",
    role: "Parent · Sample academy family",
  },
] as const;

export function Testimonials() {
  return (
    <div className="flex flex-col gap-4">
      <ul className="grid gap-4 lg:grid-cols-3">
        {QUOTES.map((q, i) => (
          <li key={i}>
            <figure className="flex h-full flex-col gap-6 rounded-[6px] bg-surface p-6 shadow-(--surface-shadow)">
              <span aria-hidden className="h-6 w-2.5 bg-mark [transform:skewX(var(--lean))]" />
              <blockquote className="type-body-lg flex-1">“{q.quote}”</blockquote>
              <figcaption className="text-sm">
                <span className="block font-semibold">{q.name}</span>
                <span className="text-muted">{q.role}</span>
              </figcaption>
            </figure>
          </li>
        ))}
      </ul>
      <p className="type-caption text-muted">
        Illustrative quotes — names and academies are placeholders until our pilot academies share
        theirs.
      </p>
    </div>
  );
}
