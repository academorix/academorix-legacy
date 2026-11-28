import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";

import { useActiveScope } from "../core/context";
import type { ScopeOption } from "../core/model";
import { cx, CheckIcon, ChevronIcon } from "./parts";

/*
 * The console header's scope switcher: "All branches ▾" → All branches / Downtown / Riyadh.
 * Renders nothing when there is only one thing to look at. Picking a scope sets the
 * provider's active scope (validated against grants); lists re-read through it.
 *
 * Plain React DOM + the console's Tailwind tokens (bg-overlay, text-muted, …) so the package
 * carries no UI-library copy of its own; the console adds this folder as a Tailwind @source.
 */

export interface ScopeSwitcherProps {
  className?: string;
  /** Accessible name of the trigger. Default "Scope". */
  label?: string;
  /** Show a search field above this many options. Default 8. */
  searchThreshold?: number;
}

export function ScopeSwitcher({
  className,
  label = "Scope",
  searchThreshold = 8,
}: ScopeSwitcherProps) {
  const { scope, setScope, options } = useActiveScope();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const wrapper = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const listId = useId();

  const current = options.find((o) => o.id === (scope?.id ?? null)) ?? options[0];
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? options.filter((o) => o.id === null || o.label.toLowerCase().includes(q)) : options;
  }, [options, query]);

  // Close on outside click.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!wrapper.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  // Focus the selected option when the panel opens.
  useEffect(() => {
    if (!open) return;
    const el =
      list.current?.querySelector<HTMLElement>('[aria-selected="true"]') ??
      list.current?.querySelector<HTMLElement>('[role="option"]');
    if (options.length <= searchThreshold) el?.focus();
  }, [open, options.length, searchThreshold]);

  if (options.length < 2 || !current) return null;

  const close = () => {
    setOpen(false);
    setQuery("");
    trigger.current?.focus();
  };
  const pick = (o: ScopeOption) => {
    setScope(o.id);
    close();
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      close();
      return;
    }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp" && e.key !== "Home" && e.key !== "End") return;
    const items = [...(list.current?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])];
    if (!items.length) return;
    e.preventDefault();
    const at = items.indexOf(document.activeElement as HTMLElement);
    const next =
      e.key === "Home"
        ? 0
        : e.key === "End"
          ? items.length - 1
          : e.key === "ArrowDown"
            ? (at + 1) % items.length
            : (at - 1 + items.length) % items.length;
    items[next]?.focus();
  };

  // Group by level for the panel ("Organizations", "Branches").
  const groups: { title: string | null; items: ScopeOption[] }[] = [];
  for (const o of filtered) {
    const title = o.levelLabel;
    const g = groups.at(-1);
    if (g && g.title === title) g.items.push(o);
    else groups.push({ title, items: [o] });
  }

  return (
    <div ref={wrapper} className={cx("relative", className)} onKeyDown={onKeyDown}>
      <button
        ref={trigger}
        aria-controls={open ? listId : undefined}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label={`${label}: ${current.label}`}
        className="inline-flex h-9 max-w-32 items-center sm:max-w-64 gap-2 rounded-lg border border-separator bg-surface px-3 text-sm font-medium text-foreground outline-none transition-colors hover:bg-surface-secondary focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-1"
        type="button"
        onClick={() => (open ? close() : setOpen(true))}
      >
        <span className="bidi-name truncate" dir="auto">
          {current.label}
        </span>
        <ChevronIcon className="size-3.5 shrink-0 text-muted" />
      </button>
      {open ? (
        <div className="fixed inset-x-4 top-16 z-50 overflow-hidden rounded-xl border border-separator bg-overlay shadow-lg sm:absolute sm:inset-x-auto sm:end-0 sm:top-full sm:mt-1.5 sm:w-72">
          {options.length > searchThreshold ? (
            <div className="border-b border-separator p-2">
              <input
                aria-label={`Search ${label.toLowerCase()}`}
                autoFocus
                className="h-8 w-full rounded-md bg-surface-secondary px-2.5 text-sm text-foreground outline-none placeholder:text-muted focus-visible:ring-2 focus-visible:ring-focus"
                placeholder="Search…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
          ) : null}
          <div
            ref={list}
            aria-label={label}
            className="max-h-80 overflow-y-auto p-1"
            id={listId}
            role="listbox"
          >
            {groups.map((g, gi) => (
              <div key={`${g.title ?? "all"}-${gi}`} role="group" aria-label={g.title ?? undefined}>
                {g.title ? (
                  <div
                    aria-hidden
                    className="px-2.5 pb-1 pt-2 text-xs font-semibold uppercase tracking-wide text-muted"
                  >
                    {g.title}
                  </div>
                ) : null}
                {g.items.map((o) => {
                  const selected = o.id === current.id;
                  return (
                    <button
                      key={o.id ?? "all"}
                      aria-selected={selected}
                      className={cx(
                        "flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-start text-sm outline-none transition-colors hover:bg-surface-secondary focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus",
                        selected
                          ? "bg-accent-soft font-semibold text-foreground"
                          : "text-foreground",
                      )}
                      role="option"
                      tabIndex={-1}
                      type="button"
                      onClick={() => pick(o)}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="bidi-name block truncate" dir="auto">
                          {o.label}
                        </span>
                        {o.context ? (
                          <span className="block truncate text-xs text-muted">{o.context}</span>
                        ) : null}
                      </span>
                      {selected ? <CheckIcon className="size-4 shrink-0 text-success" /> : null}
                    </button>
                  );
                })}
              </div>
            ))}
            {filtered.length === 1 && query ? (
              <p className="px-2.5 py-3 text-sm text-muted">Nothing matches “{query}”.</p>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
