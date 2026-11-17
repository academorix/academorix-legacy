"use client";

/**
 * The video check's card: the sport switch (Football / Basketball, the library Segment) and the
 * card it drives. The chosen sport is `data-sport` on the card; the CSS shows that sport's words
 * and map (`.ao-va-sport[data-sport="basketball"]`). Everything inside is drawn on the server and
 * passed in; this island only holds which sport is chosen.
 */
import { Segment } from "@heroui-pro/react/segment";
import { useState, type ReactNode } from "react";

import { SliderLocale } from "../../../util/slider-locale";

export function VideoSportCard({
  head,
  label,
  sports,
  children,
}: {
  /** The card's title and meta, left of the switch. */
  head: ReactNode;
  /** Accessible name of the switch. */
  label: string;
  sports: readonly { key: string; tab: string; icon: ReactNode }[];
  /** The timeline, the selected player and the approval steps. */
  children: ReactNode;
}) {
  const [sport, setSport] = useState(sports[0]?.key ?? "football");
  return (
    <div className="ao-va-card ao-va-sport" data-sport={sport}>
      <div className="ao-va-card-h">
        {head}
        <SliderLocale>
          <Segment
            aria-label={label}
            selectedKey={sport}
            onSelectionChange={(k) => setSport(String(k))}
          >
            {sports.map((sp) => (
              <Segment.Item key={sp.key} id={sp.key}>
                {sp.icon}
                {sp.tab}
              </Segment.Item>
            ))}
          </Segment>
        </SliderLocale>
      </div>
      {children}
    </div>
  );
}
