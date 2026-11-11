/**
 * E19: should Escape raise the unsaved-changes prompt? Only for a dirty top layer, and not when
 * the key comes from inside an open picker (combobox list, menu), where Escape closes the picker.
 */
export function shouldAskOnEscape(
  armed: boolean,
  key: string,
  target: EventTarget | null,
): boolean {
  if (!armed || key !== "Escape") return false;
  const el = typeof Element !== "undefined" && target instanceof Element ? target : null;
  return !el?.closest('[aria-expanded="true"]');
}
