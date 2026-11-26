import type { HelpCopy } from "@/lib/copy";

import { HelpLanguageSelect } from "./language-select";
import { HelpThemeSwitch } from "./theme-switch";

/**
 * The foot of the help centre's left menu, on desktop and in the phone drawer (ACA-2350): the
 * language button over the theme group, both the full width of the menu and one control height.
 * Fumadocs' own pickers are off (layout.tsx): its theme switch sat in a bordered row built for icon
 * links, which left an empty box beside three squeezed icons.
 */
export function SidebarFoot({ copy }: { copy: HelpCopy }) {
  return (
    <div className="flex flex-col gap-2 pt-2" data-help-sidebar-foot>
      <HelpLanguageSelect />
      <HelpThemeSwitch copy={copy.theme} />
    </div>
  );
}
