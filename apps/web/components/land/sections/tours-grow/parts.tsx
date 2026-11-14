/**
 * Small parts the "tours-grow" sections share: the warning notice beside a picture or an action,
 * and the footnote under a part. Server components.
 */
import { CircleInfo, TriangleExclamation } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";

import type { GrowNotice, IconKey } from "@/lib/marketing/content";

import { Icon } from "../../brand/icon";

/** A caution: a warning chip (an icon and a word) and an optional quiet line beside it. */
export function Notice({ notice, className }: { notice?: GrowNotice; className?: string }) {
  if (!notice) return null;
  return (
    <p className={cn("ld-fine flex flex-wrap items-center gap-x-3 gap-y-1.5", className)}>
      <span className="ld-st warn">
        <TriangleExclamation aria-hidden="true" />
        {notice.label}
      </span>
      {notice.body ? <span>{notice.body}</span> : null}
    </p>
  );
}

/** A footnote under a part of a tour, behind an info icon (or the icon the content names). */
export function Footnote({
  children,
  icon,
  className,
}: {
  children?: string;
  icon?: IconKey;
  className?: string;
}) {
  if (!children) return null;
  return (
    <p className={cn("ld-small flex items-start gap-2.5 text-muted", className)}>
      {icon ? (
        <Icon className="mt-0.5 size-4 shrink-0" name={icon} />
      ) : (
        <CircleInfo aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      )}
      <span>{children}</span>
    </p>
  );
}
