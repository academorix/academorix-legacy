import { createContext, useContext, type ReactNode } from "react";
import { createPortal } from "react-dom";

/*
 * The top bar's room for page actions. The shell provides the slot (an element in the top bar);
 * a screen renders `<PageActions>…</PageActions>` and its buttons appear there, next to the
 * breadcrumb, instead of inside the page. Outside the shell it renders nothing.
 */
export const PageActionsSlot = createContext<HTMLElement | null>(null);

export function PageActions({ children }: { children: ReactNode }) {
  const slot = useContext(PageActionsSlot);
  return slot ? createPortal(children, slot) : null;
}
