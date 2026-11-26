"use client";

import { Display, Moon, Sun } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import { useTheme } from "next-themes";
import { useSyncExternalStore } from "react";

import { useSiteCopy } from "../util/site-copy";

const OPTIONS = [
  { id: "light", Icon: Sun },
  { id: "dark", Icon: Moon },
  { id: "system", Icon: Display },
] as const;

const subscribeNever = () => () => {};
const snapshotMounted = () => true;
const snapshotServer = () => false;

/**
 * Light / Dark / System as a segmented control (a radio group: one is always chosen). Nothing is
 * marked as chosen until mounted, so the server and the first client render agree.
 */
export function ThemeSwitch({
  className,
  compact,
}: {
  className?: string;
  /** Light and Dark only (the phone footer and menu). */
  compact?: boolean;
}) {
  const { theme, setTheme } = useTheme();
  const { theme: copy } = useSiteCopy().settings.land;
  const mounted = useSyncExternalStore(subscribeNever, snapshotMounted, snapshotServer);
  return (
    <div
      aria-label={copy.label}
      className={cn(
        "inline-flex gap-0.5 rounded-(--radius) bg-field-background p-0.5 shadow-[inset_0_0_0_1px_var(--field-border)]",
        className,
      )}
      role="radiogroup"
    >
      {(compact ? OPTIONS.filter((o) => o.id !== "system") : OPTIONS).map(({ id, Icon }) => {
        const on = mounted && theme === id;
        return (
          <button
            key={id}
            aria-checked={on}
            className={cn(
              "inline-flex h-9 items-center gap-1.5 rounded-[3px] px-2.5 text-[13px] font-medium whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus md:h-7",
              // Selected keeps its tint (and its filled look) while hovered; the others show hover and press.
              on
                ? "bg-accent-soft font-semibold text-accent-soft-foreground"
                : "text-muted hover:bg-default hover:text-foreground active:bg-surface-tertiary",
            )}
            role="radio"
            type="button"
            onClick={() => setTheme(id)}
          >
            <Icon aria-hidden="true" className="size-3.5" />
            {copy[id]}
          </button>
        );
      })}
    </div>
  );
}
