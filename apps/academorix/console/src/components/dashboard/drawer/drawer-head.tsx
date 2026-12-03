import { ArrowsExpandHorizontal, ArrowUpRightFromSquare } from "@gravity-ui/icons";
import { Button, Dropdown, Label } from "@heroui/react";
import { createContext, useContext } from "react";
import { useNavigate } from "react-router";

import { useT } from "@/components/i18n/i18n";
import { formatTime } from "../datetime";
import { DRAWER_WIDTH_CHOICES, type DrawerWidthChoice } from "./drawer-model";
import { useOverlayLayer } from "./layer";

/*
 * The parts of a drawer's head that the board DrawerSystem adds (ACA-3773):
 *
 *   - the width menu: Narrow 560, Standard 760, Wide 1040 and Full screen, the current one ticked.
 *     The drag edge stays; both set the same remembered width (use-drawer-width.ts),
 *   - "Draft saved 10:14" beside the title, for a flow that keeps drafts,
 *   - "Open as a page" for a record peek and the third layer.
 *
 * OverlaySheet hands the width controls down through `DrawerSizingContext`; a layer that can't be
 * resized (a phone sheet, a page, a focus sheet) has none, and the menu draws nothing.
 */

export interface DrawerSizing {
  /** The ticked choice; null for a width dragged between the snaps. */
  choice: DrawerWidthChoice | null;
  /** The choices that fit the window. */
  choices: readonly DrawerWidthChoice[];
  choose(choice: DrawerWidthChoice): void;
}

export const DrawerSizingContext = createContext<DrawerSizing | null>(null);

const CHOICE_LABEL = {
  narrow: "console.drawer.shell.width.narrow",
  standard: "console.drawer.shell.width.standard",
  wide: "console.drawer.shell.width.wide",
  full: "console.drawer.shell.width.full",
} as const satisfies Record<DrawerWidthChoice, string>;

/** The head's width menu; nothing when the layer can't be resized. */
export function DrawerWidthMenu() {
  const sizing = useContext(DrawerSizingContext);
  const t = useT();
  if (!sizing) return null;
  const label = t("console.drawer.shell.width.menu");
  const offered = DRAWER_WIDTH_CHOICES.filter((c) => sizing.choices.includes(c.id));
  return (
    <Dropdown>
      <Button
        isIconOnly
        aria-label={label}
        className="shrink-0"
        data-testid="drawer-width-menu"
        size="sm"
        variant="ghost"
      >
        <ArrowsExpandHorizontal aria-hidden className="size-4" />
      </Button>
      <Dropdown.Popover className="min-w-[220px]" placement="bottom end">
        <Dropdown.Menu
          aria-label={label}
          selectedKeys={new Set(sizing.choice ? [sizing.choice] : [])}
          selectionMode="single"
          onAction={(key) => sizing.choose(String(key) as DrawerWidthChoice)}
        >
          {offered.map((c) => {
            const name = t(CHOICE_LABEL[c.id]);
            return (
              <Dropdown.Item key={c.id} id={c.id} textValue={name}>
                <Label>{name}</Label>
                <span className="type-small ms-auto text-muted tabular-nums">
                  {c.width === null
                    ? t("console.drawer.shell.width.fullDetail")
                    : t("console.drawer.shell.width.px", { width: c.width })}
                </span>
                <Dropdown.ItemIndicator />
              </Dropdown.Item>
            );
          })}
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  );
}

/** "Draft saved 10:14": beside the title while the flow keeps a draft. Announced politely. */
export function DraftSavedNote({ at }: { at: string }) {
  const t = useT();
  return (
    <span
      aria-live="polite"
      className="type-small shrink-0 text-muted tabular-nums"
      data-testid="drawer-draft-saved"
    >
      {t("console.drawer.shell.draftSaved", { time: formatTime(at) })}
    </span>
  );
}

/**
 * "Open as a page": the same record drawn as a page. A dirty layer asks "Discard unsaved changes?"
 * first, as any way out of the layer does.
 */
export function OpenAsPageButton({ href }: { href: string }) {
  const t = useT();
  const navigate = useNavigate();
  const layer = useOverlayLayer();
  const label = t("console.drawer.shell.openAsPage");
  return (
    <Button
      isIconOnly
      aria-label={label}
      className="shrink-0"
      data-testid="drawer-open-as-page"
      size="sm"
      variant="ghost"
      onPress={() => layer.guard(() => void navigate(href))}
    >
      <ArrowUpRightFromSquare aria-hidden className="size-4 rtl:-scale-x-100" />
    </Button>
  );
}
