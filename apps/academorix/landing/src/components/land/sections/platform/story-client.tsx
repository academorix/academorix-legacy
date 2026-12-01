"use client";

/**
 * The chapters of the safety story (`platformStory`, ACA-2306): the library Tabs, upright, on the
 * reading-start side; the chosen chapter's screen in the phone beside them. Manual only (the page
 * has one auto-advancing showcase, the day; a second would be noise). Every screen is mounted and
 * stacked inside the phone, so changing chapters never moves the page; the change is a crossfade,
 * none under reduced motion (src/styles/land/platform.css). Arrow keys move between the chapters.
 *
 * The phone answers a press (ui.md "Frames"; `kit/example-picture`, a labelled group): the screen's
 * button shows the example note and its tab bar switches (./phone-screen-client, as the duo's phone);
 * a change goes back after 20 s untouched. Only the chosen chapter's screen takes a press (the others
 * are inert).
 */
import { Tabs } from "@heroui/react";
import { useState, type ReactNode } from "react";
import type { Key } from "react-aria-components";

import { ExamplePicture } from "#components/land/kit/example-picture";
import { PhoneFrame } from "#components/land/kit/frames";

export interface StoryChapter {
  key: string;
  title: string;
  body: string;
}

export function StoryTabs({
  label,
  chapters,
  phoneLabel,
  screens,
}: {
  label: string;
  chapters: readonly StoryChapter[];
  /** The phone's accessible name. */
  phoneLabel: string;
  screens: readonly ReactNode[];
}) {
  const [selected, setSelected] = useState<Key>(chapters[0]?.key ?? "");
  return (
    <Tabs
      className="pf-story-tabs"
      orientation="vertical"
      selectedKey={selected}
      onSelectionChange={setSelected}
    >
      <Tabs.ListContainer className="pf-story-lc">
        <Tabs.List aria-label={label} className="pf-story-list">
          {chapters.map((c, i) => (
            <Tabs.Tab key={c.key} className="pf-story-tab" id={c.key}>
              <span aria-hidden="true" className="pf-story-k">
                {i + 1}
              </span>
              <strong>{c.title}</strong>
              <span className="pf-story-b">{c.body}</span>
            </Tabs.Tab>
          ))}
        </Tabs.List>
      </Tabs.ListContainer>
      <ExamplePicture className="pf-story-phone" label={phoneLabel}>
        <PhoneFrame>
          <span className="pf-story-screens">
            {chapters.map((c, i) => (
              <Tabs.Panel key={c.key} shouldForceMount className="pf-story-panel" id={c.key}>
                {screens[i]}
              </Tabs.Panel>
            ))}
          </span>
        </PhoneFrame>
      </ExamplePicture>
    </Tabs>
  );
}
