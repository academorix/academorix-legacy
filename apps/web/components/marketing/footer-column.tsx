"use client";

import { ChevronDown } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import { useId, useState } from "react";

import type { NavItem } from "@/lib/marketing/content";

import { Badge } from "./badge";
import { SmartLink } from "./smart-link";

const linkCls =
  // Wraps so a badge ("Signature", "New") drops under a long label instead of into the next column.
  "inline-flex min-h-8 flex-wrap items-center gap-x-2 gap-y-1 rounded-(--radius) text-sm text-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";

/**
 * One footer column. Below 768px it is a disclosure (collapsed by default); from 768px up
 * the heading is plain text and the list is always shown.
 */
export function FooterColumn({
  heading,
  items,
  newBadge,
}: {
  heading: string;
  items: NavItem[];
  newBadge: string;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className="border-b border-separator md:border-0">
      <h2 className="type-label text-foreground">
        <button
          aria-controls={id}
          aria-expanded={open}
          className="flex w-full items-center justify-between py-4 text-start focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus md:hidden"
          type="button"
          onClick={() => setOpen((o) => !o)}
        >
          {heading}
          <ChevronDown
            aria-hidden
            className={cn(
              "size-4 transition-transform motion-reduce:transition-none",
              open && "rotate-180",
            )}
          />
        </button>
        <span className="mb-4 hidden md:block">{heading}</span>
      </h2>
      <ul className={cn("flex-col gap-2 pb-4 md:flex md:pb-0", open ? "flex" : "hidden")} id={id}>
        {items.map((l) => (
          <li key={l.href + l.title}>
            <SmartLink className={linkCls} href={l.href}>
              {l.title}
              {l.badge ? (
                <Badge tone={l.badge === newBadge ? "new" : "soon"}>{l.badge}</Badge>
              ) : null}
            </SmartLink>
          </li>
        ))}
      </ul>
    </div>
  );
}
