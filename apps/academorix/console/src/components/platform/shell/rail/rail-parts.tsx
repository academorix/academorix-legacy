import { Ellipsis, Pin, PinSlash } from "@gravity-ui/icons";
import { Description, Dropdown, Label } from "@heroui/react";
import { Sidebar } from "@heroui-pro/react/sidebar";

import { useT } from "@/components/i18n/i18n";

import { countText, type RailCount } from "./rail-model";

/* Parts the rail styles share: the count chip and the pin action of a page row. */

/** The chip of a count: filled for what is waiting for you, outlined for what is overdue. */
export function Chip({ count }: { count: RailCount | null }) {
  if (!count) return null;
  return (
    <Sidebar.MenuChip aria-hidden data-count={count.look}>
      {countText(count.value)}
    </Sidebar.MenuChip>
  );
}

/** Folded: a section with a count shows an 8 px dot on its icon (the number stays in the row's name). */
export function RailPip({ count }: { count: RailCount | null }) {
  if (!count) return null;
  return <span aria-hidden className="rail-pip" data-pip={count.look} />;
}

/** Pin or unpin from a page's row menu. A full list (twelve) leaves "Pin" off with the reason. */
export function PinAction({
  id,
  name,
  pinned,
  full,
  onToggle,
}: {
  id: string;
  name: string;
  pinned: boolean;
  full: boolean;
  onToggle: (id: string) => void;
}) {
  const t = useT();
  const blocked = !pinned && full;
  return (
    <Sidebar.MenuActions>
      <Dropdown>
        <Sidebar.MenuAction aria-label={t("console.rail.pageActions", { page: name })}>
          <Ellipsis aria-hidden />
        </Sidebar.MenuAction>
        <Dropdown.Popover className="min-w-48" placement="bottom start">
          <Dropdown.Menu
            aria-label={t("console.rail.pageActions", { page: name })}
            disabledKeys={blocked ? ["pin"] : []}
            onAction={() => onToggle(id)}
          >
            <Dropdown.Item
              id="pin"
              textValue={
                pinned
                  ? t("console.rail.unpin", { page: name })
                  : t("console.rail.pin", { page: name })
              }
            >
              {pinned ? (
                <PinSlash aria-hidden className="size-4" />
              ) : (
                <Pin aria-hidden className="size-4" />
              )}
              <div className="flex min-w-0 flex-1 flex-col">
                <Label>
                  {pinned
                    ? t("console.rail.unpin", { page: name })
                    : t("console.rail.pin", { page: name })}
                </Label>
                {blocked ? <Description>{t("console.rail.pinFull")}</Description> : null}
              </div>
            </Dropdown.Item>
          </Dropdown.Menu>
        </Dropdown.Popover>
      </Dropdown>
    </Sidebar.MenuActions>
  );
}
