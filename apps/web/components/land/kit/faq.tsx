import { ChevronDown } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";

/**
 * Questions and answers as native disclosure widgets: keyboard- and screen-reader-ready with no
 * client JavaScript. `name` groups them so opening one closes the others (an accordion).
 */
export function Faq({
  items,
  className,
  group,
}: {
  items: readonly { q: string; a: string }[];
  className?: string;
  /** Shared `name` of the group; leave out to let several stay open. */
  group?: string;
}) {
  return (
    <div className={cn("ld-faq", className)}>
      {items.map((item) => (
        <details key={item.q} name={group}>
          <summary className="ld-faq-q">
            <span>{item.q}</span>
            <ChevronDown aria-hidden="true" />
          </summary>
          <p className="ld-faq-a">{item.a}</p>
        </details>
      ))}
    </div>
  );
}
