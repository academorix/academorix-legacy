import { Chip, Popover } from "@heroui/react";
import { useEffect, useRef, type RefObject } from "react";
import { Link } from "react-router";

import { useTrack } from "@academorix/analytics/react";
import { navItemById } from "@/components/dashboard/nav";
import { Pictogram } from "@/components/dashboard/pictogram";
import { useLabel, useT } from "@/components/i18n/i18n";

import { useCountName } from "./rail-count";
import { countText, type RailSection } from "./rail-model";

/*
 * The folded rail's flyout (ui.md 4, Navigation; Where a menu opens): pressing a section opens a panel
 * beside its icon, level with its top, listing the section's pages as real links with their count and
 * a one-line description. The current page has `aria-current`, the selected look (the accent tint and
 * its `--lit-edge` ring; CN-1a, never a bar on one side) and a bold name, so it is never marked by
 * colour alone. Stacked items keep 4 px between them, the panel 6 px padding.
 *
 * Not modal (ui.md 5e, Overlays: the rail's flyout is a side panel that works WITH the page): no
 * underlay, and nothing outside it is hidden or locked, so the page stays usable even if the flyout
 * misbehaves (the owner's 27 Nov "nothing on the page is clickable"). The rail mounts it only while it
 * shows. React Aria closes a non-modal popover on Escape and when focus moves out, and returns focus to
 * where it came from; a press outside is ours. A press on the row it opened from is the rail's own
 * toggle, so neither counts it as outside.
 */

/** The pressable the flyout opened from: the rail row or strip button around its anchor. */
const TRIGGER = '[role="row"], button';

function inTrigger(anchor: HTMLElement | null, el: Element): boolean {
  const trigger = anchor?.closest(TRIGGER) ?? anchor;
  return !!trigger?.contains(el);
}

export function SectionFlyout({
  section,
  title,
  anchor,
  currentPage,
  onClose,
}: {
  section: RailSection;
  /** The section's name in the reader's language. */
  title: string;
  anchor: RefObject<HTMLElement | null>;
  /** The rail page that holds the current item. */
  currentPage: string | undefined;
  onClose: () => void;
}) {
  const t = useT();
  const label = useLabel();
  const track = useTrack();
  const countName = useCountName();
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      if (!(e.target instanceof Element)) return;
      if (panel.current?.contains(e.target) || inTrigger(anchor.current, e.target)) return;
      onClose();
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => document.removeEventListener("pointerdown", onPointerDown, true);
  }, [anchor, onClose]);
  return (
    <Popover isOpen onOpenChange={(o) => (o ? undefined : onClose())}>
      <Popover.Content
        ref={panel}
        isNonModal
        className="w-72 max-w-[90vw]"
        placement="end top"
        shouldCloseOnInteractOutside={(el) => !inTrigger(anchor.current, el)}
        triggerRef={anchor}
      >
        <Popover.Dialog aria-label={title} className="p-1.5">
          <p className="type-label px-2.5 pt-1 pb-2 text-muted">{title}</p>
          <ul className="flex flex-col gap-1">
            {section.pages.map((p) => {
              const item = navItemById(p.id);
              if (!item) return null;
              const name = label("nav.item", item.id, item.label);
              const current = currentPage === p.id;
              return (
                <li key={p.id}>
                  <Link
                    aria-current={current ? "page" : undefined}
                    aria-label={countName(name, p.count)}
                    className="flex items-start gap-3 rounded-control px-2.5 py-2 text-start hover:bg-default focus-visible:outline-2 focus-visible:outline-focus aria-[current=page]:bg-accent-soft aria-[current=page]:text-accent-soft-foreground aria-[current=page]:inset-ring aria-[current=page]:inset-ring-(--lit-edge)"
                    to={p.href}
                    onClick={() => {
                      track("click", { target: `nav.${p.id}`, area: "rail", href: p.href });
                      onClose();
                    }}
                  >
                    <span className="mt-0.5 text-muted">
                      <Pictogram name={item.pictogram} size={20} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span
                        className={`type-body block ${current ? "font-semibold!" : "font-medium"}`}
                      >
                        {name}
                      </span>
                      <span className="type-small block text-muted">
                        {t.dynamic(`nav.desc.${p.id}`, "")}
                      </span>
                    </span>
                    {p.count ? (
                      <Chip aria-hidden data-count={p.count.look} size="sm">
                        {countText(p.count.value)}
                      </Chip>
                    ) : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        </Popover.Dialog>
      </Popover.Content>
    </Popover>
  );
}
