import { ChevronDown } from "@gravity-ui/icons";

/**
 * Questions and answers as native disclosure widgets: keyboard- and screen-reader-ready
 * with no client JavaScript.
 */
export function Faq({ items }: { items: readonly { q: string; a: string }[] }) {
  return (
    <div className="max-w-3xl divide-y divide-separator border-y border-separator">
      {items.map((item) => (
        <details key={item.q} className="group">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-4 rounded-(--radius) py-5 font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus [&::-webkit-details-marker]:hidden">
            <span className="type-h3">{item.q}</span>
            <ChevronDown
              aria-hidden
              className="size-4 shrink-0 text-muted transition-transform duration-(--motion-snap) group-open:rotate-180 motion-reduce:transition-none"
            />
          </summary>
          <p className="type-body max-w-[72ch] pb-5 text-muted">{item.a}</p>
        </details>
      ))}
    </div>
  );
}
