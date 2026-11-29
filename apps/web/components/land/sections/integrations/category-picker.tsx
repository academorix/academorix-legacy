"use client";

/**
 * The directory's category filter: the searchable picker (ui.md "Choosing a value": more than seven
 * options, so a HeroUI `ComboBox` with a search field, never a raw `<select>`). A text field that
 * filters the list as you type, a listbox of the options, a check on the chosen one, keyboard first
 * (arrows, Enter, Escape, type to filter). It only reports the chosen key; the filter state lives in
 * the directory, the same as the buttons beside it.
 *
 * Typing focuses the first match, so Enter chooses it without an arrow press (with the field empty
 * Enter is a no-op: the category stays, unless "All categories" is picked from the list). Escape and leaving the
 * field put the chosen label back. When nothing matches, the line under the list is a plain element
 * and a polite live region (outside the listbox) says the same words, so a screen reader announces
 * "no matches" as you type instead of reading an empty list.
 *
 * The chevron that opens the list is icon-only, so it is named from the directory's copy
 * (`triggerLabel`, "Show categories", in the page's language) with a tooltip of the same words
 * (ui.md 5g: an icon-only button has a name and a matching tooltip), never React Aria's built-in
 * English "Show suggestions". The name is exactly those words: `aria-labelledby` points at a hidden
 * span holding them (React Aria would otherwise append the field's label to the button's name).
 * Copy that lacks the word (an older dataset) leaves React Aria's own name and shows no tooltip.
 */
import { ComboBox, Input, Label, ListBox, Tooltip } from "@heroui/react";
import { useContext, useEffect, useId, useMemo, useRef, useState } from "react";
import { ComboBoxStateContext } from "react-aria-components";

import { firstMatchId, matchOptions, nextCategory, type CategoryOption } from "./category-match";

export type { CategoryOption };

/** Puts the list's focus on the first match each time the typed words change (the field keeps the caret). */
function FocusFirstMatch({
  typed,
  firstId,
}: {
  typed: string | null;
  firstId: string | undefined;
}) {
  const state = useContext(ComboBoxStateContext);
  const latest = useRef(state);
  useEffect(() => {
    latest.current = state;
  });
  useEffect(() => {
    if (typed === null || firstId === undefined) return;
    latest.current?.selectionManager.setFocusedKey(firstId);
  }, [typed, firstId]);
  return null;
}

export function CategoryPicker({
  label,
  options,
  value,
  onChange,
  emptyLabel,
  triggerLabel,
}: {
  /** The field's accessible name (visually hidden: the placeholder and value say what it is). */
  label: string;
  options: readonly CategoryOption[];
  value: string;
  onChange: (id: string) => void;
  /** The words under the list when nothing matches. */
  emptyLabel: string;
  /** Accessible name and tooltip of the icon-only button that opens the list ("Show categories"). */
  triggerLabel: string;
}) {
  const chosen = options.find((o) => o.id === value)?.label ?? "";
  const [typed, setTyped] = useState<string | null>(null);
  // The field shows the chosen label until the visitor types; then the typed words filter the list.
  const text = typed ?? chosen;
  const visible = useMemo(() => matchOptions(options, typed ?? ""), [options, typed]);
  const triggerNameId = useId();

  return (
    <ComboBox
      allowsEmptyCollection
      className="ig-sel"
      defaultFilter={() => true}
      fullWidth
      inputValue={text}
      menuTrigger="focus"
      value={value}
      variant="secondary"
      onBlur={() => setTyped(null)}
      onChange={(key) => {
        // A commit with nothing chosen (Enter on an empty field) keeps the current category.
        const next = nextCategory(value, key);
        if (next !== value) onChange(next);
        setTyped(null);
      }}
      onInputChange={(v) => setTyped(v === chosen ? null : v)}
    >
      <Label className="sr-only">{label}</Label>
      <ComboBox.InputGroup>
        <Input className="w-full" placeholder={label} />
        {triggerLabel ? (
          <Tooltip delay={400}>
            <ComboBox.Trigger aria-label={triggerLabel} aria-labelledby={triggerNameId} />
            <Tooltip.Content>{triggerLabel}</Tooltip.Content>
          </Tooltip>
        ) : (
          <ComboBox.Trigger />
        )}
      </ComboBox.InputGroup>
      {triggerLabel ? (
        <span hidden id={triggerNameId}>
          {triggerLabel}
        </span>
      ) : null}
      <FocusFirstMatch firstId={firstMatchId(options, typed)} typed={typed} />
      <p aria-live="polite" className="sr-only">
        {visible.length === 0 ? emptyLabel : ""}
      </p>
      <ComboBox.Popover>
        <ListBox
          aria-label={label}
          className="max-h-80 overflow-y-auto"
          renderEmptyState={() => <div className="px-3 py-2 text-sm text-muted">{emptyLabel}</div>}
        >
          {visible.map((o) => (
            <ListBox.Item key={o.id} id={o.id} textValue={o.label}>
              {o.label}
              <ListBox.ItemIndicator />
            </ListBox.Item>
          ))}
        </ListBox>
      </ComboBox.Popover>
    </ComboBox>
  );
}
