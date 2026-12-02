"use client";

import { useActiveAnchor, useItems } from "fumadocs-core/toc";
import { useEffect, useState } from "react";

import type { Lang } from "@/src/functions/i18n.function";
import { plural, SHELL } from "@/src/functions/shell-copy";

/** How far through the article the reader is, 0 to 100: from its top edge to its bottom edge. */
export function readPercent(articleTop: number, articleHeight: number, viewport: number): number {
  const travel = articleHeight - viewport;
  if (travel <= 0) return 100;
  return Math.round(Math.min(1, Math.max(0, -articleTop / travel)) * 100);
}

/**
 * The phone's folded "On this page" card (Fumadocs' TOC popover trigger, restyled): its label line,
 * "On this page · 4 of 9", with the heading in view under it. `at` is the index of the active
 * heading (-1 before the first); the count never reads 0.
 */
export function tocCardFace(title: string, of: string, at: number, count: number): string {
  const n = String(Math.min(Math.max(at + 1, 1), Math.max(count, 1)));
  return `${title} · ${of.replace("{n}", n).replace("{m}", String(count))}`;
}

/** The whole minutes still to read, never below zero. */
export function minutesLeft(minutes: number, percent: number): number {
  return Math.max(0, Math.ceil((minutes * (100 - percent)) / 100));
}

/**
 * Reading progress in "On this page" (Help Centre style v2; apps/academorix/docs/src/internal/standards/ui.md "Reading progress
 * in On this page"): a 2 px track filled in `mark` and "18% of the page read · 3 min left", the
 * number in Latin digits in every language. `compact` is the phone's folded "On this page"
 * (Fumadocs' TOC popover footer): "2 of 6" headings beside the same track. It reads the page's own
 * article (Fumadocs' `#nd-page`) as the reader scrolls and the heading Fumadocs' TOC holds active;
 * nothing is kept or sent. The full part (mounted on every article, in the TOC footer) also feeds
 * the phone's folded card: the stock popover trigger gets `data-help-face` ("On this page · 4 of
 * 9") and `--help-read`, which the help stylesheet draws as the label line and the 3 px progress
 * line on its bottom edge (redraw HelpPhoneArticle); the trigger stays Fumadocs' own button.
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
  const face = tocCardFace(words.title, words.of, at, items.length);

  useEffect(() => {
    if (compact) return;
    const trigger = document.querySelector<HTMLElement>("[data-toc-popover-trigger]");
    if (!trigger) return;
    trigger.dataset.helpFace = face;
    trigger.style.setProperty("--help-read", `${percent}%`);
  }, [compact, face, percent]);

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
            .replace("{n}", String(Math.min(Math.max(at + 1, 1), Math.max(items.length, 1))))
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
