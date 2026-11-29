"use client";

/**
 * The About chapters' rail (ACA-2336): the chapters as numbered links, sticky beside them from
 * 1100 px (hidden below, where the hero's index does the job). The chapter nearest the middle of
 * the window is the current one: `aria-current`, a heavier weight and the leaning lime marker, so
 * colour is never the only signal. One IntersectionObserver over the chapters; no scroll handler,
 * no motion of its own.
 */
import { useEffect, useState } from "react";

export function ChapterRail({
  label,
  items,
}: {
  label: string;
  items: readonly { anchor: string; label: string }[];
}) {
  const [current, setCurrent] = useState(items[0]?.anchor ?? "");
  useEffect(() => {
    const els = items
      .map((i) => document.getElementById(i.anchor))
      .filter((el): el is HTMLElement => Boolean(el));
    if (!els.length || !("IntersectionObserver" in window)) return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) setCurrent(e.target.id);
      },
      // a line across the middle of the window: the chapter crossing it is the one being read
      { rootMargin: "-45% 0px -50% 0px" },
    );
    for (const el of els) io.observe(el);
    return () => io.disconnect();
  }, [items]);
  return (
    <nav aria-label={label} className="co-ab-rail">
      <ol>
        {items.map((i, n) => (
          <li key={i.anchor}>
            <a
              aria-current={current === i.anchor ? "location" : undefined}
              className="co-ab-link"
              href={`#${i.anchor}`}
            >
              <b aria-hidden="true">{String(n + 1).padStart(2, "0")}</b>
              {i.label}
            </a>
          </li>
        ))}
      </ol>
    </nav>
  );
}
