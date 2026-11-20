"use client";

import { useEffect, useState } from "react";

import { Cta } from "../../kit/cta";

/**
 * The phone's sticky action bar (`.ld-sticky`, below 768px only; LandOversightPhone boards):
 * "Request a briefing", in reach once the hero's own actions have scrolled away, and out of the way
 * while the briefing form is on screen, so a view never shows two lime actions. It is fixed, so
 * showing it never moves the page.
 */
export function OvsStickyBar({
  watchIds,
  label,
  href,
  text,
}: {
  /** [the hero's actions, the target section]: the bar shows once the first is above the viewport and the second is not on screen. */
  watchIds: [string, string | null];
  /** Accessible name of the bar. */
  label: string;
  href: string;
  text: string;
}) {
  const [heroGone, setHeroGone] = useState(false);
  const [targetOn, setTargetOn] = useState(false);
  const [heroId, targetId] = watchIds;
  useEffect(() => {
    const hero = document.getElementById(heroId);
    const target = targetId ? document.getElementById(targetId) : null;
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (e.target === hero) setHeroGone(!e.isIntersecting && e.boundingClientRect.top < 0);
        else if (e.target === target) setTargetOn(e.isIntersecting);
      }
    });
    if (hero) io.observe(hero);
    else setHeroGone(true);
    if (target) io.observe(target);
    return () => io.disconnect();
  }, [heroId, targetId]);
  const show = heroGone && !targetOn;
  return (
    <aside aria-label={label} className="ld-sticky ov-sticky" data-show={show ? "" : undefined}>
      <Cta block href={href} size="lg" track="oversight.sticky.briefing">
        {text}
      </Cta>
    </aside>
  );
}
