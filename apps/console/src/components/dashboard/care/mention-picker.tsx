import { ListBox, ListBoxItem } from "@heroui/react";
import { useEffect, useRef } from "react";
import { useT } from "@/lib/i18n";
import type { MentionMember } from "./mentions";

/**
 * Popover anchored to the composer TextArea showing @mention suggestions.
 * Lists thread members (not the sender) filtered by the active query.
 * Keyboard (arrows, Enter, Escape) and pointer selectable.
 */
export function MentionPicker({
  query,
  members,
  rect,
  onSelect,
  onClose,
}: {
  query: string;
  members: readonly MentionMember[];
  rect: DOMRect | null;
  onSelect: (member: MentionMember) => void;
  onClose: () => void;
}) {
  const tr = useT();
  const listRef = useRef<HTMLDivElement>(null);

  // Filter members by query (case-insensitive)
  const filtered = members.filter((m) => m.name.toLowerCase().includes(query.toLowerCase()));

  // Focus the list when it opens
  useEffect(() => {
    if (filtered.length > 0) {
      // Focus the list container for keyboard navigation
      listRef.current?.focus();
    }
  }, [filtered.length]);

  // Position: anchored above/below the TextArea
  const style: React.CSSProperties | undefined = rect
    ? {
        position: "absolute",
        bottom: `calc(100% + 4px)`,
        left: rect.left,
        maxHeight: "12rem",
        minWidth: "10rem",
      }
    : undefined;

  if (!rect || filtered.length === 0) return null;

  return (
    <div
      ref={listRef}
      className="z-50 rounded-surface border border-border bg-overlay shadow-overlay motion-overlay"
      role="listbox"
      aria-label={tr("console.care.care.messages.mentionSuggestion")}
      style={style}
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          onClose();
        }
      }}
    >
      <ListBox aria-label={tr("console.care.care.messages.mentionSuggestion")} selectionMode="none">
        {filtered.map((member) => (
          <ListBoxItem
            key={member.userId}
            id={member.userId}
            textValue={member.name}
            className="px-3 py-2 hover:bg-surface-secondary cursor-pointer"
            onMouseDown={(e) => {
              // Use mouseDown to avoid clearing the textarea focus
              e.preventDefault();
              onSelect(member);
            }}
            onPress={() => onSelect(member)}
          >
            <span className="font-medium">{member.name}</span>
          </ListBoxItem>
        ))}
      </ListBox>
    </div>
  );
}
