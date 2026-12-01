"use client";

/**
 * The controls of the app screen drawn in a phone (./phone-screen) when the picture answers a press
 * (ui.md "Frames"; inside a `kit/example-picture` box): the screen's button shows the example note,
 * the tab bar is a row of tabs that switches (the chosen tab gets the mark tint and its weight) and
 * shows the note, since the example has one screen. A chosen tab goes back to the first after 20 s
 * untouched. Local state only.
 */
import {
  PictureChoice,
  PicturePress,
  useExampleState,
  usePicture,
} from "#components/land/kit/example-picture";
import { useExampleWords } from "#components/land/kit/example-press";

export function PhoneButton({ text }: { text: string }) {
  return <PicturePress className="pf-ps-btn">{text}</PicturePress>;
}

export function PhoneTabs({ tabs }: { tabs: readonly string[] }) {
  const words = useExampleWords();
  const { note } = usePicture();
  const [tab, setTab] = useExampleState("0");
  return (
    <PictureChoice
      className="pf-ps-tabs live"
      itemClassName="pf-ps-tab"
      items={tabs.map((t, i) => ({
        id: String(i),
        label: (
          <>
            <i aria-hidden="true" />
            {t}
          </>
        ),
      }))}
      label={words.options}
      value={tab}
      onChange={(id) => {
        setTab(id);
        note();
      }}
    />
  );
}
