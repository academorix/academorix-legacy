"use client";

import { useSyncExternalStore } from "react";

import type { PressAnchor } from "@/src/constants/marketing/content/schema/land/company.constant";

/**
 * The press kit's jump bar (ACA-2340): a plain row of chip links to each part of the page, not
 * sticky (the site's sub-nav keeps the top). The current chip follows the address's hash only (no
 * scroll spy): filled, with the lean tick before its words, and `aria-current`, so colour is never
 * the only sign. Before a hash is set the first chip is current.
 */
function subscribe(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}
const readHash = () => window.location.hash;
const serverHash = () => "";

export function PressJump({ label, items }: { label: string; items: PressAnchor[] }) {
  const hash = useSyncExternalStore(subscribe, readHash, serverHash);
  const current = items.some((i) => i.href === hash) ? hash : items[0]?.href;
  return (
    <nav aria-label={label} className="co-jump">
      <div className="ld-wrap co-jump-wrap">
        <span aria-hidden="true" className="co-jump-label">
          {label}
        </span>
        <ul className="co-jump-list">
          {items.map((i) => (
            <li key={i.href}>
              <a
                aria-current={i.href === current ? "location" : undefined}
                className="co-jump-chip"
                href={i.href}
              >
                {i.label}
              </a>
            </li>
          ))}
        </ul>
      </div>
    </nav>
  );
}
