"use client";

import { useEffect, useState } from "react";

import { Cta } from "../../kit/cta";

/**
 * The phone's sticky action bar (`.ld-sticky`, shown below 768px only): "Book a demo", always in
 * reach once the hero's own actions have scrolled away, so a view never shows two lime actions.
 */
export function StickyBar({
  watchId,
  label,
  href,
  text,
}: {
  /** id of the hero's actions; the bar shows once they are above the viewport. */
  watchId: string;
  /** Accessible name of the bar. */
  label: string;
  href: string;
  text: string;
}) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const el = document.getElementById(watchId);
    if (!el) {
      setShow(true);
      return;
    }
    const io = new IntersectionObserver(([e]) => {
      if (e) setShow(!e.isIntersecting && e.boundingClientRect.top < 0);
    });
    io.observe(el);
    return () => io.disconnect();
  }, [watchId]);
  return (
    <aside aria-label={label} className="ld-sticky home-sticky" data-show={show ? "" : undefined}>
      <Cta block href={href} size="lg" track="cta.home.sticky.demo">
        {text}
      </Cta>
    </aside>
  );
}
