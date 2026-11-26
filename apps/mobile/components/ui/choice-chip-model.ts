/**
 * The pure part of `ChoiceChip` and `ChoiceGroup`: how a selection changes, which role a chip and
 * its group carry, which accessibility state a chip reads out, and what it says. Kept out of the
 * components so the rules are testable without rendering.
 *
 * Roles, as the app used them before this piece existed:
 * - "radio" (default): one of several, inside a radiogroup;
 * - "checkbox": one of several that can be on together (`multiple`);
 * - "tab": a tab in a tablist (a picker that switches what is shown below it);
 * - "button": a filter that toggles (state `selected` only).
 */

export type ChoiceRole = "radio" | "checkbox" | "tab" | "button";

/** The role of the wrapping group, or `undefined` where React Native has none (checkboxes). */
export type ChoiceGroupRole = "radiogroup" | "tablist" | undefined;

/** The role a chip carries: an explicit one wins, otherwise `multiple` decides. */
export function choiceRole(multiple?: boolean, role?: ChoiceRole): ChoiceRole {
  if (role) return role;
  return multiple ? "checkbox" : "radio";
}

/**
 * Whether a press gives the selection haptic. Pressing the chip that is already chosen in a single
 * choice (radio, tab) changes nothing, so it gives nothing either; a checkbox or a button always
 * changes something.
 */
export function choiceHapticOnPress(role: ChoiceRole, selected: boolean): boolean {
  return !(selected && (role === "radio" || role === "tab"));
}

/** The role of the group that holds chips of `role`. Checkboxes and buttons have no group role. */
export function choiceGroupRole(role: ChoiceRole): ChoiceGroupRole {
  if (role === "radio") return "radiogroup";
  if (role === "tab") return "tablist";
  return undefined;
}

export type ChoiceA11yStateInput = {
  role: ChoiceRole;
  selected: boolean;
  disabled?: boolean;
  busy?: boolean;
};

export type ChoiceA11yState = {
  selected: boolean;
  checked?: boolean;
  disabled?: boolean;
  busy?: boolean;
};

/**
 * What a chip reads out. Radios and checkboxes carry both `selected` and `checked` (iOS reads
 * the one, Android the other); tabs and buttons carry `selected`. Keys that were not asked for
 * (`disabled`, `busy` as `undefined`) are left out.
 */
export function choiceA11yState({
  role,
  selected,
  disabled,
  busy,
}: ChoiceA11yStateInput): ChoiceA11yState {
  const state: ChoiceA11yState = { selected };
  if (role === "radio" || role === "checkbox") state.checked = selected;
  if (disabled !== undefined) state.disabled = disabled;
  if (busy !== undefined) state.busy = busy;
  return state;
}

/**
 * The label a screen reader gets: the caller's own label when given, else the visible label, then
 * the count when there is one ("Late, 3"). The selected state is not spelled out here: the state
 * object announces it, and saying it twice reads badly.
 */
export function choiceSpokenLabel({
  label,
  count,
  accessibilityLabel,
}: {
  label: string;
  count?: number;
  accessibilityLabel?: string;
}): string {
  if (accessibilityLabel !== undefined) return accessibilityLabel;
  return count === undefined ? label : `${label}, ${count}`;
}

/** The hint: the reason a chip cannot be chosen, only while it is disabled. */
export function choiceHint(disabled?: boolean, disabledReason?: string): string | undefined {
  return disabled ? disabledReason : undefined;
}

/** Whether `value` is the chosen one (single) or one of the chosen (multiple). */
export function isChoiceSelected(
  current: string | null | readonly string[],
  value: string,
): boolean {
  if (Array.isArray(current)) return current.includes(value);
  return current === value;
}

/**
 * The next selection after `value` is pressed. A single choice becomes `value` (pressing the
 * chosen one again keeps it: a radio cannot be switched off). A multiple choice toggles `value`
 * and keeps the order of the options: `order` lists every value in display order.
 */
export function nextChoice(
  current: string | null | readonly string[],
  value: string,
  multiple: boolean,
  order?: readonly string[],
): string | readonly string[] {
  if (!multiple) return value;
  const list = Array.isArray(current) ? (current as readonly string[]) : [];
  if (list.includes(value)) return list.filter((v) => v !== value);
  const next = [...list, value];
  if (!order) return next;
  return next.slice().sort((a, b) => order.indexOf(a) - order.indexOf(b));
}

/** The test id of a chip in a group: its own, else `prefix.value`, else none. */
export function choiceTestID(
  prefix: string | undefined,
  value: string,
  own?: string,
): string | undefined {
  if (own !== undefined) return own;
  return prefix === undefined ? undefined : `${prefix}.${value}`;
}
