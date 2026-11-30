import { Kbd, Spinner } from "@heroui/react";
import type { ReactNode } from "react";

import { useT } from "@/components/i18n/i18n";

export interface SuggestionItem {
  id: string;
  label: string;
  description?: string;
  group: string;
  icon?: ReactNode;
  keywords?: string[];
}

export type SuggestionStatus = "ready" | "loading" | "error";

/**
 * The listbox under the caret for `@` (people) and `/` (fields and blocks). Focus never leaves
 * the editable: it points at the active row with `aria-activedescendant` (the id is `optionId`),
 * so a press keeps the caret. The footer shows the keys.
 */
export function SuggestionMenu({
  id,
  label,
  items,
  status,
  emptyText,
  activeIndex,
  style,
  onActive,
  onPick,
  onRetry,
}: {
  id: string;
  label: string;
  items: readonly SuggestionItem[];
  status: SuggestionStatus;
  emptyText: string;
  activeIndex: number;
  style: React.CSSProperties;
  onActive: (index: number) => void;
  onPick: (item: SuggestionItem) => void;
  onRetry?: () => void;
}) {
  const t = useT();
  const groups: { name: string; rows: { item: SuggestionItem; index: number }[] }[] = [];
  items.forEach((item, index) => {
    const last = groups[groups.length - 1];
    if (last && last.name === item.group) last.rows.push({ item, index });
    else groups.push({ name: item.group, rows: [{ item, index }] });
  });
  return (
    <div
      className="absolute z-30 w-72 max-w-full overflow-hidden rounded-surface border border-border bg-overlay shadow-overlay"
      data-testid="rich-text-menu"
      style={style}
      // Keep the caret in the text: a press on the menu must not blur the editable.
      onMouseDown={(e) => e.preventDefault()}
    >
      <div aria-label={label} className="max-h-60 overflow-y-auto p-1" id={id} role="listbox">
        {status === "loading" ? (
          <p
            className="flex items-center gap-2 px-2 py-2 type-small text-muted"
            role="presentation"
          >
            <Spinner size="sm" />
            {t("console.richText.menu.loading")}
          </p>
        ) : status === "error" ? (
          <p
            className="flex items-center justify-between gap-2 px-2 py-2 type-small text-danger"
            role="presentation"
          >
            {t("console.richText.menu.error")}
            {onRetry ? (
              <button
                className="rounded-control px-1 text-accent underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                type="button"
                onClick={onRetry}
              >
                {t("console.richText.menu.retry")}
              </button>
            ) : null}
          </p>
        ) : items.length === 0 ? (
          <p className="px-2 py-2 type-small text-muted" role="presentation">
            {emptyText}
          </p>
        ) : (
          groups.map((g) => (
            <div key={g.name} aria-label={g.name} role="group">
              <p aria-hidden className="px-2 pt-1 pb-0.5 type-caption font-semibold text-muted">
                {g.name}
              </p>
              {g.rows.map(({ item, index }) => (
                <div
                  key={item.id}
                  aria-selected={index === activeIndex}
                  className="flex cursor-pointer items-center gap-2 rounded-control px-2 py-1.5 type-small aria-selected:bg-default"
                  id={optionId(id, index)}
                  role="option"
                  onClick={() => onPick(item)}
                  onMouseMove={() => index !== activeIndex && onActive(index)}
                >
                  {item.icon ? (
                    <span
                      aria-hidden
                      className="grid size-5 shrink-0 place-items-center text-muted"
                    >
                      {item.icon}
                    </span>
                  ) : null}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{item.label}</span>
                    {item.description ? (
                      <span className="block truncate type-caption text-muted">
                        {item.description}
                      </span>
                    ) : null}
                  </span>
                </div>
              ))}
            </div>
          ))
        )}
      </div>
      <div
        aria-hidden
        className="flex items-center gap-3 border-t border-separator px-2 py-1 type-caption text-muted"
      >
        <span className="inline-flex items-center gap-1">
          <Kbd>
            <Kbd.Content>↑↓</Kbd.Content>
          </Kbd>
          {t("console.richText.menu.move")}
        </span>
        <span className="inline-flex items-center gap-1">
          <Kbd>
            <Kbd.Content>↵</Kbd.Content>
          </Kbd>
          {t("console.richText.menu.pick")}
        </span>
        <span className="inline-flex items-center gap-1">
          <Kbd>
            <Kbd.Content>{"Esc" /* i18n-ignore: the key cap's own name */}</Kbd.Content>
          </Kbd>
          {t("console.richText.menu.close")}
        </span>
      </div>
    </div>
  );
}

export const optionId = (menuId: string, index: number) => `${menuId}-opt-${index}`;
