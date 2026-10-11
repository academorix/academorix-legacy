import { navItemById } from "@/components/dashboard/nav";
import { OPEN_PALETTE_EVENT } from "@/components/platform/events";

import { createPathFor } from "./create-path";

/*
 * What an "action" call to action can do (spec 053). The dialog hides the button when the
 * viewer can't run it.
 */

const pathFor = (action: string) => createPathFor(action, (id) => navItemById(id)?.href);

export function storyActionAvailable(action: string, canOpen: (path: string) => boolean): boolean {
  if (action === "openCommandCenter") return true;
  const path = pathFor(action);
  return path !== null && canOpen(path);
}

export function runStoryAction(action: string, navigate: (path: string) => void): void {
  if (action === "openCommandCenter") {
    window.dispatchEvent(new Event(OPEN_PALETTE_EVENT));
    return;
  }
  const path = pathFor(action);
  if (path) navigate(path);
}
