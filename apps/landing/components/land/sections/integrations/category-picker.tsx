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
 */
import { ComboBox, Input, Label, ListBox } from "@heroui/react";
import { useContext, useEffect, useMemo, useRef, useState } from "react";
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
}: {
  /** The field's accessible name (visually hidden: the placeholder and value say what it is). */
  label: string;
  options: readonly CategoryOption[];
  value: string;
  onChange: (id: string) => void;
  /** The words under the list when nothing matches. */
  emptyLabel: string;
}) {
  const chosen = options.find((o) => o.id === value)?.label ?? "";
  const [typed, setTyped] = useState<string | null>(null);
  // The field shows the chosen label until the visitor types; then the typed words filter the list.
  const text = typed ?? chosen;
  const visible = useMemo(() => matchOptions(options, typed ?? ""), [options, typed]);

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
        <ComboBox.Trigger />
      </ComboBox.InputGroup>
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
