import { lazy, Suspense, useEffect } from "react";

import { useRegisterPanel, usePanelSlot } from "@/components/platform/shell";

import { useAssistant } from "./assistant-context";

/*
 * The Assistant in the new shell's panel slot (R1-09). Mounted once by the shell, inside the
 * panel slot and assistant providers; it registers the panel body for `assistant`, so the top bar
 * opens the slot instead of the old drawer, and keeps the two open states one:
 *
 *   - the top bar button / Escape / opening Activity or Help change the slot; the Assistant's own
 *     `isOpen` (what ⌘J, the ?assistant= deep link and the "Summarise" chips drive) follows;
 *   - ⌘J, the deep link and the chips change `isOpen`; the slot follows.
 *
 * Each side only reacts to its own change, so they cannot ping-pong. The body (the HeroUI Pro chat
 * parts) loads on the first open, as the old panel did.
 */

const Docked = lazy(() =>
  import("./assistant-panel").then((m) => ({ default: m.AssistantDocked })),
);

export function AssistantRegistrar() {
  const slot = usePanelSlot();
  const assistant = useAssistant();
  const inSlot = slot.openId === "assistant";

  useRegisterPanel("assistant", () => (
    <Suspense fallback={null}>
      <Docked />
    </Suspense>
  ));

  // The Assistant asked to open or close (⌘J, deep link, chip).
  const { isOpen } = assistant;
  const { open: openSlot, close: closeSlot } = slot;
  useEffect(() => {
    if (isOpen && !inSlot) openSlot("assistant");
    else if (!isOpen && inSlot) closeSlot();
    // Only a change of `isOpen` is the Assistant's request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  // The slot changed (top bar, Escape, another panel).
  const { open: openAssistant, close: closeAssistant } = assistant;
  useEffect(() => {
    if (inSlot && !isOpen) openAssistant();
    else if (!inSlot && isOpen) closeAssistant();
    // Only a change of the slot is the slot's request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inSlot]);

  return null;
}
