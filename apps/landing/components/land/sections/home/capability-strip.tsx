"use client";

import { useEffect, useState, type ReactNode } from "react";

/** One entry of the strip: a group's anchor, its name and line, and its glyph (drawn on the server). */
export interface StripEntry {
  anchor: string;
  title: string;
  line: string;
  glyph: ReactNode;
}

/**
 * The strip of capability groups under the head of `homeCapabilities`: each entry is a link to its
 * group. The group in view is marked (`aria-current`, the accent tint and its ring); the first one
 * is marked on the server, so nothing changes size when the page wakes up.
 */
export function CapabilityStrip({ label, entries }: { label: string; entries: StripEntry[] }) {
  const [current, setCurrent] = useState(entries[0]?.anchor);

  useEffect(() => {
    const targets = entries
      .map((e) => document.getElementById(e.anchor))
      .filter((el): el is HTMLElement => el !== null);
    if (!targets.length || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      (records) => {
        const seen = records.filter((r) => r.isIntersecting);
        const top = seen.sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (top) setCurrent(top.target.id);
      },
      // A group counts as "in view" while it crosses the band just under the header.
      { rootMargin: "-30% 0px -60% 0px" },
    );
    for (const t of targets) io.observe(t);
    return () => io.disconnect();
  }, [entries]);

  return (
    <nav aria-label={label} className="home-cap-strip">
      {entries.map((e) => {
        const on = e.anchor === current;
        return (
          <a
            key={e.anchor}
            aria-current={on ? "location" : undefined}
            className="home-cap-st"
            href={`#${e.anchor}`}
            onClick={() => setCurrent(e.anchor)}
          >
            <span aria-hidden="true" className="ld-picto">
              {e.glyph}
            </span>
            <b>{e.title}</b>
            <small>{e.line}</small>
          </a>
        );
      })}
    </nav>
  );
}
