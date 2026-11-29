import type { ComponentPropsWithRef } from "react";

/*
 * The anchor of a link tab (ui.md 5g.3 "Current place"; "Every interactive element has every
 * state"). A HeroUI `Tabs.Tab` with an `href` is React Aria's tab drawn as an `<a>`: React Aria
 * hands every prop of that anchor (role="tab", aria-selected, the roving tabIndex, the press, hover
 * and focus handlers, the data-* states, the ref) to the tab's `render` override, and its DOM prop
 * filter drops `aria-current`. This draws exactly that anchor and adds `aria-current="page"` on the
 * current tab, nothing else, so it is not a new pressable: every behaviour is React Aria's and
 * navigation goes through its RouterProvider. check-pressables lists this file as a React Aria
 * render target for the anchor rule only (`RENDER_TARGETS`).
 *
 *   <Tabs.Tab href={href} id={id}
 *     render={(props) => ("href" in props ? <LinkTabAnchor {...props} isCurrent={on} /> : <div {...props} />)} />
 */
export function LinkTabAnchor({
  isCurrent,
  ...props
}: ComponentPropsWithRef<"a"> & { isCurrent: boolean }) {
  return <a {...props} aria-current={isCurrent ? "page" : undefined} />;
}
