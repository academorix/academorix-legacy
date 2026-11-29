import { ArrowRight } from "@gravity-ui/icons";
import { Link } from "@heroui/react";
import type { ReactNode } from "react";

/*
 * The standalone arrow link of the Ops Website pages (owner rule, 15 Nov night): the words, then an
 * arrow. Only the arrow moves, 4 px toward where it points, on hover and keyboard focus (the other
 * way in right-to-left, where it is also mirrored); the words get no underline. Reduced motion keeps
 * it still. `ArrowMark` is the same arrow for a ghost button that reads as a link: give the button
 * `className="group"`. HeroUI's Link with `href`: the shell's router navigates.
 */

export function ArrowMark() {
  return (
    <span
      aria-hidden
      className="inline-flex motion-safe:transition-transform motion-safe:duration-150 group-hover:translate-x-1 group-focus-visible:translate-x-1 rtl:group-hover:-translate-x-1 rtl:group-focus-visible:-translate-x-1"
    >
      <ArrowRight aria-hidden className="size-4 text-mark rtl:-scale-x-100" />
    </span>
  );
}

export function ArrowLink({
  to,
  children,
  className,
}: {
  to: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Link
      className={`group inline-flex min-h-9 items-center gap-1 type-small font-semibold no-underline focus-visible:rounded-control focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus ${className ?? ""}`}
      href={to}
    >
      {children}
      <ArrowMark />
    </Link>
  );
}
