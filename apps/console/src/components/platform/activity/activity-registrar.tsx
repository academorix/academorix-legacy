import { useRegisterPanel } from "../shell/panel-slot";
import { ActivityPanel } from "./activity-panel";

/** Mounted once in the new shell: puts Activity in the panel slot, which shows its top-bar button. */
export function ActivityRegistrar(): null {
  useRegisterPanel("activity", () => <ActivityPanel />);
  return null;
}
