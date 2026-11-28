import { ChevronDown } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";

import { LIST_GROUP } from "./surface";

/**
 * Questions and answers as native disclosure widgets: keyboard- and screen-reader-ready with no
 * client JavaScript. `name` groups them so opening one closes the others (an accordion).
 */
export function Faq({
  items,
  className,
  group,
  openFirst,
}: {
  items: readonly { q: string; a: string }[];
  className?: string;
  /** Shared `name` of the group; leave out to let several stay open. */
  group?: string;
  /** The first question starts open (rendered open on the server: nothing moves after load). */
  openFirst?: boolean;
}) {
  return (
    <div className={cn("ld-faq", LIST_GROUP, className)}>
      {items.map((item, i) => (
        <details key={item.q} name={group} open={openFirst && i === 0 ? true : undefined}>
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
