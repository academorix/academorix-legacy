import { Chip } from "@heroui/react";
import type { ReactNode } from "react";
import { Link } from "react-router";

import { useT } from "@/components/i18n/i18n";

import { Notice } from "./notice";

/*
 * Says whose setting a page is: the academy's default (what members start with) or the
 * signed-in person's own (what only they see, on every device). The academy and personal
 * twins of one topic (notifications, appearance and language) each carry one, pointing at
 * the other, so nobody edits the wrong one. The chip is text, never colour alone.
 */
export function AudienceNote({
  audience,
  children,
  link,
}: {
  audience: "academy" | "personal";
  /** The sentence: what this page is, and what the other one is. */
  children: ReactNode;
  /** Where the twin page is. Omit when the reader cannot open it. */
  link?: { label: string; to?: string; onPress?: () => void };
}) {
  const t = useT();
  return (
    <Notice kind="info">
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1" data-audience={audience}>
        <Chip color={audience === "academy" ? "accent" : "default"} size="sm" variant="soft">
          <Chip.Label>
            {t(audience === "academy" ? "console.audience.academy" : "console.audience.personal")}
          </Chip.Label>
        </Chip>
        <span>{children}</span>
        {link?.to ? (
          <Link className="font-medium text-link underline-offset-2 hover:underline" to={link.to}>
            {link.label}
          </Link>
        ) : link?.onPress ? (
          <button
            className="rounded-control font-medium text-link underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-focus"
            type="button"
            onClick={link.onPress}
          >
            {link.label}
          </button>
        ) : null}
      </span>
    </Notice>
  );
}
