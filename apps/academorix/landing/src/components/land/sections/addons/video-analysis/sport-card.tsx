"use client";

/**
 * The video check's card: the sport switch (Football / Basketball, the library Segment) and the
 * card it drives. The chosen sport is `data-sport` on the card; the CSS shows that sport's words
 * and map (`.ao-va-sport[data-sport="basketball"]`). Everything inside is drawn on the server and
 * passed in; this island only holds which sport is chosen.
 *
 * The card is a picture that answers a press (ui.md "Frames", `kit/example-picture`): its box holds
 * the example note and the drawer a clip mark opens, and the chosen sport goes back to the first one
 * after 20 s untouched. LOCAL STATE ONLY: nothing here is fetched, saved or sent.
 */
import { Segment } from "@heroui-pro/react/segment";
import type { ReactNode } from "react";

import { ExamplePicture, useExampleState } from "#components/land/kit/example-picture";
import { SliderLocale } from "#components/land/util/slider-locale";

interface SportCardProps {
  /** The card's title and meta, left of the switch. */
  head: ReactNode;
  /** Accessible name of the switch. */
  label: string;
  sports: readonly { key: string; tab: string; icon: ReactNode }[];
  /** The timeline, the selected player and the approval steps. */
  children: ReactNode;
}

export function VideoSportCard({
  alt,
  ...props
}: SportCardProps & {
  /** What the picture shows (the name of its box). */
  alt: string;
}) {
  return (
    <ExamplePicture className="rounded-[18px]" label={alt}>
      <SportCard {...props} />
    </ExamplePicture>
  );
}

function SportCard({ head, label, sports, children }: SportCardProps) {
  const [sport, setSport] = useExampleState(sports[0]?.key ?? "football");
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
