"use client";

import { Tabs } from "@heroui/react";
import { useState, type ReactNode } from "react";

import { SliderLocale } from "#components/land/util/slider-locale";

/**
 * The sport switcher's row: the words with the sport chips on one side, the chosen sport's card on
 * the other. Words and cards are rendered on the server and passed in; this island keeps which
 * card is shown. The library Tabs (arrows mirror in right-to-left; Home and End jump to the ends);
 * every card stays in the page and the others are hidden.
 */
export function SportChips({
  label,
  chips,
  cards,
  head,
  after,
}: {
  /** Accessible name of the chip list ("Choose a sport"). */
  label: string;
  chips: readonly { key: string; label: string }[];
  cards: readonly ReactNode[];
  /** Above the chips: eyebrow, title, words. */
  head: ReactNode;
  /** Under the chips: the link. */
  after?: ReactNode;
}) {
  const [key, setKey] = useState(chips[0]?.key);
  return (
    <SliderLocale>
      <Tabs className="contents" selectedKey={key} onSelectionChange={(k) => setKey(String(k))}>
        <div className="ld-frow">
          <div className="ld-ftext">
            {head}
            <Tabs.ListContainer className="max-w-full min-w-0">
              <Tabs.List aria-label={label}>
                {chips.map((c) => (
                  <Tabs.Tab key={c.key} id={c.key}>
                    {c.label}
                    <Tabs.Indicator />
                  </Tabs.Tab>
                ))}
              </Tabs.List>
            </Tabs.ListContainer>
            {after}
          </div>
          <div>
            {cards.map((card, i) => {
              const id = chips[i]?.key ?? String(i);
              return (
                <Tabs.Panel
                  key={id}
                  shouldForceMount
                  className="m-0 p-0"
                  hidden={id !== key}
                  id={id}
                >
                  {card}
                </Tabs.Panel>
              );
            })}
          </div>
        </div>
      </Tabs>
    </SliderLocale>
  );
}
