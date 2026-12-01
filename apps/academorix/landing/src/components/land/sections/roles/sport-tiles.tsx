import type { CSSProperties } from "react";

import type { SportTilesSection } from "@/src/constants/marketing/content";
import { SmartLink } from "@/src/components/land/util/smart-link";

import { Section } from "#components/land/kit/base";
import type { SectionProps } from "../types";

/**
 * `sportTiles` — one link tile per sport: the sport family's stripe on the reading-start edge (a
 * stripe only, the lime stays the action colour), the sport's name and one line on its card. Four
 * across on a wide screen, two on a tablet, one on a phone. The tile is the link (`a.ld-feat`
 * carries hover, pressed and focus states in land.css).
 */
export function SportTiles({ section }: SectionProps<SportTilesSection>) {
  return (
    <Section section={section} tight>
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {section.items.map((s) => (
          <li key={s.href} className="flex">
            <SmartLink
              className="ld-feat ro-sport"
              href={s.href}
              icon={false}
              style={{ "--ro-tint": `var(--programme-${s.tint})` } as CSSProperties}
            >
              <h3 className="ld-h4">{s.name}</h3>
              <p className="ld-small">{s.line}</p>
            </SmartLink>
          </li>
        ))}
      </ul>
    </Section>
  );
}
