"use client";

import { Check } from "@gravity-ui/icons";
import { useId, useState } from "react";

import type { StudioFormations } from "@/lib/marketing/content";

import { ShapeBoard } from "./pitch";

/**
 * The formations tile's drawing (client island): shape chips (a real radio group) and the pitch,
 * whose players slide to the chosen shape's places (transform only; at once under reduced motion),
 * with the shape cards beside it.
 */
export function ShapeChooser({ formations }: { formations: StudioFormations }) {
  const name = useId();
  const [shape, setShape] = useState(formations.options[0]?.key ?? "332");
  const label = formations.options.find((o) => o.key === shape)?.label ?? shape;
  return (
    <div className="cx-form">
      <div className="flex min-w-0 flex-1 flex-col gap-4">
        <div aria-label={formations.label} className="cx-fchips" role="radiogroup">
          {formations.options.map((o) => (
            <label key={o.key} className="cx-fchip">
              <input
                checked={shape === o.key}
                className="sr-only"
                name={name}
                onChange={() => setShape(o.key)}
                type="radio"
                value={o.key}
              />
              <Check aria-hidden="true" />
              {o.label}
            </label>
          ))}
        </div>
        <ShapeBoard label={formations.boardLabel.replace("{shape}", label)} shape={shape} />
      </div>
      {formations.cards.length ? (
        <div className="cx-fmeta">
          <p className="ld-label m-0 text-muted">{formations.listLabel}</p>
          <ul className="m-0 flex list-none flex-col gap-3 p-0">
            {formations.cards.map((c) => (
              <li key={c.title} className="cx-fcard">
                <b>{c.title}</b>
                <small>{c.source}</small>
                <span>{c.use}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
