import { Chip, Popover } from "@heroui/react";
import type { RefObject } from "react";
import { Link } from "react-router";

import { useTrack } from "@academorix/analytics/react";
import { navItemById } from "@/components/dashboard/nav";
import { Pictogram } from "@/components/dashboard/pictogram";
import { useLabel, useT } from "@/lib/i18n";

import { useCountName } from "./rail-count";
import { countText, type RailSection } from "./rail-model";

/*
 * The folded rail's flyout (ui.md 4, Navigation; Where a menu opens): pressing a section opens a panel
 * beside its icon, level with its top, listing the section's pages as real links with their count and
 * a one-line description. The current page has `aria-current` and a bold name with a start bar, so it
 * is never marked by colour alone. Stacked items keep 4 px between them, the panel 6 px padding.
 */
export function SectionFlyout({
  section,
  title,
  anchor,
  currentPage,
  onClose,
}: {
  section: RailSection | null;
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
  return (
    <Popover isOpen={section !== null} onOpenChange={(o) => (o ? undefined : onClose())}>
      <Popover.Content className="w-72 max-w-[90vw]" placement="end top" triggerRef={anchor}>
        <Popover.Dialog aria-label={title} className="p-1.5">
          {section ? (
            <>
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
                        className="flex items-start gap-3 rounded-control border-s-2 border-transparent px-2.5 py-2 text-start hover:bg-default focus-visible:outline-2 focus-visible:outline-focus aria-[current=page]:border-s-keyline aria-[current=page]:bg-default"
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
                            className={`type-body block ${current ? "font-semibold" : "font-medium"}`}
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
            </>
          ) : null}
        </Popover.Dialog>
      </Popover.Content>
    </Popover>
  );
}
