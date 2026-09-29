import { Tabs } from "@heroui/react";
import { clsx } from "clsx";
import type { ReactNode } from "react";

import { useUrlView } from "./view-segment";

/*
 * PageTabs — switches between *different panels / sections* of a record or page (athlete
 * profile, settings sections, Expenses / Recurring / Vendors). HeroUI Tabs, URL-synced by
 * default (`?tab=`), so a refresh or a shared link opens the same panel. The tab list scrolls
 * sideways on a phone instead of wrapping. For switching the view of the *same* content
 * (Unread / All, List / Map) use ViewSegment.
 */

export interface PageTab<T extends string> {
  id: T;
  label: ReactNode;
  /** A count after the label ("Queue 3"). */
  count?: number | null;
  /** The panel (or pass `<PageTabs.Panel id>` children instead). */
  content?: ReactNode;
  isDisabled?: boolean;
}

export interface PageTabsProps<T extends string> {
  tabs: readonly PageTab<T>[];
  ariaLabel: string;
  /**
   * URL param (default `tab`). `false` keeps it local; passing `value` without `param`
   * makes it controlled by the page (which may sync the URL itself).
   */
  param?: string | false;
  /** Controlled value (with `param: false`). */
  value?: T;
  onChange?: (v: T) => void;
  defaultValue?: T;
  className?: string;
  panelClassName?: string;
  /** `<PageTabs.Panel id>` children, when panels aren't given as `content`. */
  children?: ReactNode;
}

export function PageTabs<T extends string>({
  tabs,
  ariaLabel,
  param: paramProp,
  value,
  onChange,
  defaultValue,
  className,
  panelClassName = "pt-4",
  children,
}: PageTabsProps<T>) {
  const param = paramProp ?? (value !== undefined ? false : "tab");
  const ids = tabs.map((t) => t.id);
  const fallback = defaultValue ?? ids[0]!;
  const [urlValue, setUrl] = useUrlView(param || "__none", ids, fallback);
  const selected = param ? urlValue : (value ?? fallback);
  return (
    <Tabs
      className={clsx("min-w-0", className)}
      selectedKey={selected}
      onSelectionChange={(k) => {
        const v = String(k) as T;
        if (param) setUrl(v);
        onChange?.(v);
      }}
    >
      <Tabs.ListContainer className="-mx-1 overflow-x-auto px-1 [scrollbar-width:none]">
        <Tabs.List aria-label={ariaLabel} className="w-max">
          {tabs.map((t) => (
            <Tabs.Tab key={t.id} className="whitespace-nowrap" id={t.id} isDisabled={t.isDisabled}>
              {t.label}
              {t.count != null ? (
                <span className="ms-1.5 text-muted tabular-nums">{t.count}</span>
              ) : null}
              <Tabs.Indicator />
            </Tabs.Tab>
          ))}
        </Tabs.List>
      </Tabs.ListContainer>
      {tabs
        .filter((t) => t.content !== undefined)
        .map((t) => (
          <Tabs.Panel key={t.id} className={panelClassName} id={t.id}>
            {t.content}
          </Tabs.Panel>
        ))}
      {children}
    </Tabs>
  );
}

/** A panel of PageTabs (HeroUI Tabs.Panel). */
PageTabs.Panel = Tabs.Panel;
