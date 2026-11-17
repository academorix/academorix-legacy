import { useEffect, useRef, type ReactNode } from "react";

import { Pressable } from "@/components/pressable";
import { useT } from "@/lib/i18n";

/*
 * One row of a list drawn as a card (a phone, a tablet, a docked Assistant) that opens its target
 * as a whole, as the table's row does at desktop width: a press, Enter or Space anywhere on the
 * card, with hover, pressed and focus looks. The press target is one `Pressable` that covers the
 * card behind its content; the card's own controls (the name button, a checkbox, the row menu)
 * stay buttons of their own on top of it, and text lets a tap through to it, so one tap fires one
 * target. A card with no target (`opens` false) is plain.
 *
 * One target is one tab stop: where the card's title (the element marked `data-card-title`) holds
 * a link or a button of its own (the academy's name), that control leaves the tab order while the
 * cover button is there, and keeps its click. The card's other controls (a checkbox, the row menu)
 * are different targets and stay tab stops.
 */
const TITLE_CONTROLS = "a[href], button, [tabindex]";
export function CardRow({
  title,
  opens,
  onOpen,
  children,
}: {
  /** Names the card's target for assistive technology ("Open Ace Tennis Club"). */
  title: string;
  opens: boolean;
  onOpen?: () => void;
  children: ReactNode;
}) {
  const t = useT();
  const li = useRef<HTMLLIElement>(null);
  const covered = Boolean(opens && onOpen);
  // Every render: the title's controls are the card's own content and may be drawn again.
  useEffect(() => {
    if (!covered) return;
    const controls = li.current?.querySelectorAll<HTMLElement>(
      `[data-card-title] :is(${TITLE_CONTROLS})`,
    );
    controls?.forEach((el) => el.setAttribute("tabindex", "-1"));
  });
  return (
    <li ref={li} className="relative isolate text-sm">
      {opens && onOpen ? (
        <Pressable
          className="absolute inset-0"
          label={t("oversight.kit.table.open", { name: title })}
          look="row"
          onPress={onOpen}
        >
          <span />
        </Pressable>
      ) : null}
      <div
        className={
          opens && onOpen ? "card-row__content relative space-y-3 px-4 py-3" : "space-y-3 px-4 py-3"
        }
      >
        {children}
      </div>
    </li>
  );
}
