"use client";

/**
 * The directory's category filter: the searchable picker (ui.md "Choosing a value": more than seven
 * options, so a HeroUI `ComboBox` with a search field, never a raw `<select>`). A text field that
 * filters the list as you type, a listbox of the options, a check on the chosen one, keyboard first
 * (arrows, Enter, Escape, type to filter). It only reports the chosen key; the filter state lives in
 * the directory, the same as the buttons beside it.
 */
import { ComboBox, Input, Label, ListBox } from "@heroui/react";
import { useMemo, useState } from "react";

export interface CategoryOption {
  id: string;
  label: string;
}

/** Case and accent insensitive "contains", so a search in any script behaves the same. */
const fold = (s: string) => s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();

export function matchOptions(options: readonly CategoryOption[], query: string) {
  const needle = fold(query.trim());
  return needle ? options.filter((o) => fold(o.label).includes(needle)) : [...options];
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
        if (key !== null && key !== undefined) onChange(String(key));
        setTyped(null);
      }}
      onInputChange={(v) => setTyped(v === chosen ? null : v)}
    >
      <Label className="sr-only">{label}</Label>
      <ComboBox.InputGroup>
        <Input className="w-full" placeholder={label} />
        <ComboBox.Trigger />
      </ComboBox.InputGroup>
      <ComboBox.Popover>
        <ListBox
          aria-label={label}
          className="max-h-80 overflow-y-auto"
          renderEmptyState={() => (
            <div className="px-3 py-2 text-sm text-muted" role="status">
              {emptyLabel}
            </div>
          )}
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
