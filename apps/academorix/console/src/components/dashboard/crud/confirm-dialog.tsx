import {
  ConfirmDialog as SharedConfirmDialog,
  type ConfirmDialogProps,
  type ConfirmShortcut,
} from "@academorix/web-ui/overlays";
import type { ReactElement, ReactNode } from "react";

import { ShortcutTip } from "@/components/platform/command-center/shortcut-tip";
import { ariaKeyShortcuts, SHORTCUTS } from "@/components/platform/command-center/shortcuts";
import { useShortcut } from "@/components/platform/command-center/use-shortcut";
import { useSheetOverlays } from "@/components/platform/responsive-menu";

/*
 * The console's confirmation: the shared `ConfirmDialog` (`@academorix/web-ui/overlays`) with the two
 * things only the console knows: a phone sheet only under the new frame (`useSheetOverlays`) and the
 * ⌘↵ confirm key, bound through the console's shortcut system and shown in the button's tooltip.
 */

function BindPrimary({ onTrigger, enabled }: { onTrigger: () => void; enabled: boolean }) {
  useShortcut(SHORTCUTS.primary, onTrigger, enabled);
  return null;
}

function PrimaryTip({ label, children }: { label: ReactNode; children: ReactElement }) {
  return (
    <ShortcutTip label={label} shortcut={SHORTCUTS.primary}>
      {children}
    </ShortcutTip>
  );
}

const CONFIRM_SHORTCUT: ConfirmShortcut = {
  ariaKeyShortcuts: ariaKeyShortcuts(SHORTCUTS.primary),
  Tip: PrimaryTip,
  Bind: BindPrimary,
};

export function ConfirmDialog(props: ConfirmDialogProps) {
  const sheet = useSheetOverlays();
  return <SharedConfirmDialog {...props} asSheet={sheet} shortcut={CONFIRM_SHORTCUT} />;
}
