import { CircleCheck, CircleExclamation, CircleInfo, TriangleExclamation } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import type { ReactNode } from "react";

type BadgeTone = "new" | "soon" | "example" | "neutral";

const TONE: Record<BadgeTone, string> = {
  // Volt fill: ink text, graphite keyline on paper (the keyline token is volt on night).
  new: "bg-volt text-ink shadow-[0_0_0_1.5px_var(--keyline)]",
  soon: "bg-accent-soft text-accent-soft-foreground",
  example: "bg-default text-muted",
  neutral: "bg-surface-secondary text-foreground",
};

/** Small uppercase badge: "New", "Coming soon", "Illustrative". Sentence case in content; the label style uppercases. */
export function Badge({
  children,
  tone = "soon",
  className,
}: {
  children: ReactNode;
  tone?: BadgeTone;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "type-label inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] leading-4 whitespace-nowrap",
        TONE[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

type StatusKind = "ok" | "info" | "warning" | "danger";

const STATUS: Record<StatusKind, { cls: string; Icon: typeof CircleCheck }> = {
  // Status is teal (the success token), never green.
  ok: { cls: "bg-success-soft text-success-soft-foreground", Icon: CircleCheck },
  info: { cls: "bg-default text-foreground", Icon: CircleInfo },
  warning: { cls: "bg-warning-soft text-warning-soft-foreground", Icon: TriangleExclamation },
  danger: { cls: "bg-danger-soft text-danger-soft-foreground", Icon: CircleExclamation },
};

/** A status chip: always icon + word, never colour alone. */
export function Status({
  kind,
  children,
  className,
}: {
  kind: StatusKind;
  children: ReactNode;
  className?: string;
}) {
  const { cls, Icon } = STATUS[kind];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap",
        cls,
        className,
      )}
    >
      <Icon aria-hidden className="size-3" />
      {children}
    </span>
  );
}
