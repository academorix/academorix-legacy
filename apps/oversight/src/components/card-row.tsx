import type { ReactNode } from "react";

import { Pressable } from "@/components/pressable";
import { useT } from "@/lib/i18n";

/*
 * One row of a list drawn as a card (a phone, a tablet, a docked Assistant) that opens its target
 * as a whole, as the table's row does at desktop width: a press, Enter or Space anywhere on the
 * card, with hover, pressed and focus looks. The press target is one `Pressable` that covers the
 * card behind its content; the card's own controls (the name button, a checkbox, the row menu)
 * stay buttons of their own on top of it, and text lets a tap through to it, so one tap fires one
 * target. A card with no target (`opens` false) is plain.
 */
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
  return (
    <li className="relative isolate text-sm">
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
