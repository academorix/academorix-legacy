import { useMemo } from "react";

import { useCanOpen } from "@/lib/access";
import { moduleOn } from "@/lib/config";
import { useT } from "@/lib/i18n";

import {
  availableCommands,
  COMMAND_DECLARATIONS,
  localiseCommands,
  type LocalisedCommand,
} from "./command-registry";

/**
 * The command registry for the signed-in person (ACA-2856): the commands their server-given
 * access allows, in the active language. Feeds ⌘K, the shortcuts sheet and the desktop menus.
 */
export function useCommandRegistry(): readonly LocalisedCommand[] {
  const canOpen = useCanOpen();
  const t = useT();
  return useMemo(
    () => localiseCommands(availableCommands(COMMAND_DECLARATIONS, { canOpen, moduleOn }), t),
    [canOpen, t],
  );
}
