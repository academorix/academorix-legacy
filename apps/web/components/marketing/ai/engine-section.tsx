"use client";

import { cn } from "@heroui/styles";
import { useEffect, useRef, useState } from "react";

import type { AiEngineSection } from "@/lib/marketing/content";

import { Faq } from "../faq";
import { EngineIllustration } from "./engine-illustration";

/**
 * The scroll-driven engine. Desktop (`lg`+): a sticky numbered index on the start side, the
 * sticky illustration in the middle, and one phase card per screen on the end side; the phase
 * crossing the middle of the viewport is the active one (IntersectionObserver). Below `lg`:
 * a sticky, horizontally scrolling chip row, and each card carries its own static illustration.
 *
 * Without JavaScript, or with reduced motion, every phase is still in the page and readable:
 * the index is plain in-page links and only the highlight follows the scroll.
 */
export function EngineSection({ section, rtl }: { section: AiEngineSection; rtl: boolean }) {
  const [active, setActive] = useState(0);
  const cards = useRef<(HTMLElement | null)[]>([]);
  const chips = useRef<(HTMLAnchorElement | null)[]>([]);
  const byScroll = useRef(false);
  const id = (i: number) => `${section.engineAnchor}-${i + 1}`;
  const labels = { dataIn: section.dataInLabel, dataOut: section.dataOutLabel };

  useEffect(() => {
    const els = cards.current.filter((e): e is HTMLElement => e !== null);
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          const i = els.indexOf(e.target as HTMLElement);
          if (i >= 0) {
            byScroll.current = true;
            setActive(i);
          }
        }
      },
      // A card is active while it crosses the middle band of the viewport.
      { rootMargin: "-45% 0px -45% 0px" },
    );
    for (const el of els) io.observe(el);
    return () => io.disconnect();
  }, []);

  // Old `/ai` anchors (the four assistant sections, principles, the old diagram) land on
  // their closest place in the one-page engine.
  useEffect(() => {
    const hash = decodeURIComponent(window.location.hash.slice(1));
    const safety = section.phases.findIndex((p) => p.illustrationStep === 7);
    const legacy: Record<string, string> = {
      engine: section.engineAnchor,
      principles: safety >= 0 ? `${section.engineAnchor}-${safety + 1}` : section.engineAnchor,
    };
    for (const old of [
      "coach-assistant",
      "academy-assistant",
      "athlete-assistant",
      "parent-summaries",
      "video-analysis",
      "ai-coach",
      "ai-owner",
      "ai-athlete",
      "ai-parent",
      "ai-video",
    ])
      legacy[old] = section.outputsAnchor;
    legacy["ai-principles"] = legacy.principles!;
    const target = legacy[hash];
    if (target && !document.getElementById(hash)) document.getElementById(target)?.scrollIntoView();
  }, [section]);

  // Keep the active chip in view in the mobile chip row (horizontal only).
  useEffect(() => {
    if (!byScroll.current) return;
    const chip = chips.current[active];
    const row = chip?.parentElement?.parentElement;
    if (!chip || !row || row.offsetParent === null) return;
    const target = chip.offsetLeft - (row.clientWidth - chip.clientWidth) / 2;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    row.scrollTo({ left: target, behavior: reduce ? "auto" : "smooth" });
  }, [active]);

  const step = section.phases[active]?.illustrationStep ?? 1;

  return (
    <div className="relative">
      {/* Below lg: sticky chip row */}
      <nav
        aria-label={section.indexLabel}
        className="sticky top-16 z-10 -mx-4 mb-6 border-y border-separator bg-background/90 backdrop-blur sm:-mx-6 lg:hidden"
      >
        <ol className="flex snap-x gap-2 overflow-x-auto px-4 py-3 [scrollbar-width:none] sm:px-6">
          {section.phases.map((p, i) => (
            <li key={p.label} className="shrink-0 snap-start">
              <a
                ref={(el) => {
                  chips.current[i] = el;
                }}
                aria-current={active === i ? "step" : undefined}
                className={cn(
                  "flex items-center gap-2 rounded-full border px-3 py-1.5 font-mono text-[11px] tracking-[0.08em] whitespace-nowrap uppercase focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus",
                  active === i
                    ? "border-volt bg-volt text-ink"
                    : "border-separator text-muted hover:text-foreground",
                )}
                href={`#${id(i)}`}
              >
                <span className="tabular-nums">{String(i + 1).padStart(2, "0")}</span>
                {p.label}
              </a>
            </li>
          ))}
        </ol>
      </nav>

      <div className="grid gap-10 lg:grid-cols-[200px_minmax(0,1fr)_minmax(0,440px)] lg:gap-12">
        {/* lg+: sticky numbered index */}
        <nav aria-label={section.indexLabel} className="hidden lg:block">
          <ol className="sticky top-28 flex flex-col">
            {section.phases.map((p, i) => (
              <li key={p.label} className="border-t border-separator last:border-b">
                <a
                  aria-current={active === i ? "step" : undefined}
                  className={cn(
                    "group flex items-baseline gap-3 py-3 font-mono text-[11px] tracking-[0.1em] uppercase transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus motion-reduce:transition-none",
                    active === i ? "text-foreground" : "text-muted hover:text-foreground",
                  )}
                  href={`#${id(i)}`}
                >
                  <span className="tabular-nums">{String(i + 1).padStart(2, "0")}</span>
                  <span
                    className={cn(
                      "border-b-2 pb-0.5 transition-colors motion-reduce:transition-none",
                      active === i ? "border-volt" : "border-transparent",
                    )}
                  >
                    {p.label}
                  </span>
                </a>
              </li>
            ))}
          </ol>
        </nav>

        {/* lg+: sticky illustration */}
        <div className="hidden lg:block">
          <div className="sticky top-24 flex h-[calc(100vh-8rem)] max-h-[760px] items-center justify-center">
            <figure className="w-full max-w-[440px]">
              <EngineIllustration labels={labels} rtl={rtl} step={step} />
              <figcaption className="sr-only">{section.illustrationLabel}</figcaption>
            </figure>
          </div>
        </div>

        {/* phase cards */}
        <ol className="flex flex-col gap-10 lg:gap-0">
          {section.phases.map((p, i) => (
            <li
              key={p.label}
              ref={(el) => {
                cards.current[i] = el;
              }}
              className="flex scroll-mt-32 flex-col gap-6 lg:min-h-[78vh] lg:justify-center lg:py-10"
              id={id(i)}
            >
              <figure className="mx-auto w-full max-w-[300px] lg:hidden">
                <EngineIllustration
                  animated={false}
                  labels={labels}
                  rtl={rtl}
                  step={p.illustrationStep}
                />
                <figcaption className="sr-only">{section.illustrationLabel}</figcaption>
              </figure>
              <article
                aria-labelledby={`${id(i)}-title`}
                className={cn(
                  "flex flex-col gap-4 rounded-[6px] border bg-surface p-6 transition-colors motion-reduce:transition-none sm:p-8",
                  active === i ? "border-volt/60" : "border-separator",
                )}
              >
                <p className="flex items-center gap-2 font-mono text-[11px] tracking-[0.12em] text-mark uppercase">
                  <span aria-hidden>■</span>
                  {section.phaseLabel} {i + 1}
                </p>
                <h3 className="type-h2 text-balance" id={`${id(i)}-title`}>
                  {p.title}
                </h3>
                <p className="text-muted">{p.body}</p>
                {p.specs.length ? (
                  <div className="mt-2 flex flex-col gap-2">
                    <h4 className="font-mono text-[11px] tracking-[0.12em] text-muted uppercase">
                      {section.specsLabel}
                    </h4>
                    <ol className="divide-y divide-separator border-y border-separator">
                      {p.specs.map((s) => (
                        <li key={s.code} className="flex gap-4 py-3 text-sm">
                          <span className="w-8 shrink-0 font-mono text-xs text-muted tabular-nums">
                            {s.code}
                          </span>
                          <span>{s.text}</span>
                        </li>
                      ))}
                    </ol>
                  </div>
                ) : null}
                {p.showFaqs && section.faqs.length ? <Faq items={section.faqs} /> : null}
              </article>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
