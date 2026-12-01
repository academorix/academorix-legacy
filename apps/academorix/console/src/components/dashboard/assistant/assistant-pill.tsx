import { sanitizeAssistantContext } from "@academorix/api";
import { Tooltip } from "@heroui/react";
import { useState } from "react";
import { useLocation } from "react-router";

import { AiAction } from "@/components/platform/ai-action";
import { ShortcutKbd } from "@/components/platform/command-center/shortcut-kbd";
import { SHORTCUTS } from "@/components/platform/command-center/shortcuts";
import { useLabel, useT } from "@/components/i18n/i18n";

import { currentNavItem } from "../nav";
import { nameableRoute, pillWords } from "./assistant-pill-model";

/*
 * The Assistant's opener (apps/academorix/docs/src/internal/standards/ui.md, "The Assistant's fixed places", ACA-906): the top
 * bar's one Assistant control. It is an `AiAction` (one mark, one edge, no glow, no fill, the
 * edge's one sweep on appearance, hover or focus, then still), never a floating pill over the page.
 * It names the page the person is on ("Ask about Athletes") and opens the docked panel, which
 * names the same page in its "Looking at" chip.
 */

/**
 * The page's name from the nav (Settings for its own pages), or null on a page it may not name.
 * The route goes through the same sanitizer as the Assistant's context, read from the address at
 * once (the registry hears of a new route an effect later, and the top bar would flicker).
 */
export function useAssistantPageName(): string | null {
  const label = useLabel();
  const { pathname, search } = useLocation();
  const here = nameableRoute(sanitizeAssistantContext({ route: pathname }).route, pathname);
  if (!here) return null;
  const item = currentNavItem(here, search);
  if (item) return label("nav.item", item.id, item.label);
  if (here === "/settings" || here.startsWith("/settings/"))
    return label("nav.item", "settings", "Settings");
  return null;
}

/**
 * From 1024 px the words show ("Ask about Athletes"); below, the mark alone inside its edge (44 px
 * on a phone) with the words in its accessible name and its tooltip. `aria-pressed` while the
 * panel is open; ⌘J / Ctrl+J press it too.
 */
export function AssistantPill({
  isOpen,
  showWords,
  onPress,
}: {
  isOpen: boolean;
  showWords: boolean;
  onPress: () => void;
}) {
  const t = useT();
  const words = pillWords(useAssistantPageName());
  const action =
    words.key === "console.assistant.pill.askAbout" ? t(words.key, words.vars) : t(words.key);
  // Once the person has opened it, the edge stays still (ui.md "Academorix AI", point 3).
  const [used, setUsed] = useState(false);
  const pill = (
    <AiAction
      action={action}
      compact={!showWords}
      data-testid="assistant-button"
      isPressed={isOpen}
      keyshortcuts="Meta+J Control+J"
      used={used || isOpen}
      onPress={() => {
        setUsed(true);
        onPress();
      }}
    />
  );
  if (showWords) return pill;
  return (
    <Tooltip>
      <Tooltip.Trigger>{pill}</Tooltip.Trigger>
      <Tooltip.Content placement="bottom">
        <span className="flex items-center gap-2">
          {action}
          <ShortcutKbd shortcut={SHORTCUTS.assistant} />
        </span>
      </Tooltip.Content>
    </Tooltip>
  );
}
