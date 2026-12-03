import { OPEN_HELP_EVENT } from "@/components/platform/events";

/** Opens Help on the Contact support form; support stays reachable while an academy is suspended. */
export function contactSupport(): void {
  window.dispatchEvent(new CustomEvent(OPEN_HELP_EVENT, { detail: { contact: "account" } }));
}
