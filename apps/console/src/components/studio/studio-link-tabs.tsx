import { Tabs } from "@heroui/react";
import { createElement, type ReactNode } from "react";

/*
 * Tabs used as links (ui.md "Tabs or segments", 5g.3): HeroUI Tabs whose every tab is an anchor
 * with its own address (React Aria's RouterProvider navigates in the app), the current one marked
 * `aria-current="page"` as well as selected. Activation is manual: the arrow keys only move focus
 * along the tabs, and Enter / Space (or a press) follows the link, so arrowing never leaves the page.
 * The tab element is React Aria's own (an anchor because the tab has an `href`, with every state on
 * it); the render override only adds `aria-current`, which React Aria's tab does not pass through.
 */
export interface LinkTab<T extends string> {
  id: T;
  label: ReactNode;
  href: string;
}

export function StudioLinkTabs<T extends string>({
  tabs,
  current,
  ariaLabel,
  className,
}: {
  tabs: readonly LinkTab<T>[];
  current: T;
  ariaLabel: string;
  className?: string;
}) {
  return (
    <Tabs className={className} keyboardActivation="manual" selectedKey={current}>
      <Tabs.ListContainer className="-mx-1 overflow-x-auto px-1 [scrollbar-width:none]">
        <Tabs.List aria-label={ariaLabel} className="w-max">
          {tabs.map((tab) => (
            <Tabs.Tab
              key={tab.id}
              className="whitespace-nowrap"
              href={tab.href}
              id={tab.id}
              render={(props) =>
                "href" in props ? (
                  createElement("a", {
                    ...props,
                    "aria-current": tab.id === current ? "page" : undefined,
                  })
                ) : (
                  <div {...props} />
                )
              }
            >
              {tab.label}
              <Tabs.Indicator />
            </Tabs.Tab>
          ))}
        </Tabs.List>
      </Tabs.ListContainer>
    </Tabs>
  );
}
