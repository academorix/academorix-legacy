"use client";

import { useActiveAnchor, useItems } from "fumadocs-core/toc";
import { useEffect, useState } from "react";

import type { Lang } from "@/lib/i18n";
import { plural, SHELL } from "@/lib/shell-copy";

/** How far through the article the reader is, 0 to 100: from its top edge to its bottom edge. */
export function readPercent(articleTop: number, articleHeight: number, viewport: number): number {
  const travel = articleHeight - viewport;
  if (travel <= 0) return 100;
  return Math.round(Math.min(1, Math.max(0, -articleTop / travel)) * 100);
}

/** The whole minutes still to read, never below zero. */
export function minutesLeft(minutes: number, percent: number): number {
  return Math.max(0, Math.ceil((minutes * (100 - percent)) / 100));
}

/**
 * Reading progress in "On this page" (Help Centre style v2; docs/standards/ui.md "Reading progress
 * in On this page"): a 2 px track filled in `mark` and "18% of the page read · 3 min left", the
 * number in Latin digits in every language. `compact` is the phone's folded "On this page"
 * (Fumadocs' TOC popover footer): "2 of 6" headings beside the same track. It reads the page's own
 * article (Fumadocs' `#nd-page`) as the reader scrolls and the heading Fumadocs' TOC holds active;
 * nothing is kept or sent.
 */
export function ReadingProgress({
  lang,
  minutes,
  compact = false,
}: {
  lang: Lang;
  /** The page's reading time in whole minutes. */
  minutes: number;
  compact?: boolean;
}) {
  const words = SHELL[lang].progress;
  const [percent, setPercent] = useState(0);
  const items = useItems();
  const active = useActiveAnchor();

  useEffect(() => {
    const update = () => {
      const article = document.getElementById("nd-page");
      if (!article) return;
      const box = article.getBoundingClientRect();
      setPercent(readPercent(box.top, box.height, window.innerHeight));
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, []);

  const at = items.findIndex((item) => item.id === active);
  return (
    <div className="help-progress" data-compact={compact || undefined}>
      <div
        aria-label={words.label}
        aria-valuemax={100}
        aria-valuemin={0}
        aria-valuenow={percent}
        className="help-track"
        role="progressbar"
      >
        <i style={{ inlineSize: `${percent}%` }} />
      </div>
      {compact ? (
        <span className="help-progress-words">
          {words.of
            .replace("{n}", String(Math.max(at + 1, 1)))
            .replace("{m}", String(items.length))}
        </span>
      ) : (
        <span className="help-progress-words">
          <b dir="ltr">{percent}%</b> {words.read} ·{" "}
          {plural(words.left, minutesLeft(minutes, percent), lang)}
        </span>
      )}
    </div>
  );
}
