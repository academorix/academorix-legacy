import {
  CircleCheck,
  CircleExclamation,
  CircleInfo,
  Sparkles,
  TriangleExclamation,
  Xmark,
} from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import type { ComponentType, ReactNode, SVGProps } from "react";

import { useT } from "@/lib/i18n";

/*
 * Notice: the one visual language for tips, inline notices and shell banners. Five kinds, each
 * with its own icon and a tinted surface from the semantic soft pairs (the foreground is the
 * pair's own, so text meets AA in light and dark; the contrast gate is `status-tokens`):
 *
 *   tip      accent soft      a "Get started" hint, a nudge to try something
 *   info     neutral          something to know, nothing to do
 *   success  success soft     it worked / it is on
 *   warning  warning soft     needs attention soon
 *   danger   danger soft      broken or blocked
 *
 * The icon and the first words say the kind, never the tint alone. `layout="banner"` is a
 * full-bleed strip under the top bar (shell-wide state); `layout="card"` sits in a page. A notice
 * that can be dismissed shows one close button with an accessible name; what dismiss means
 * (remember per person, hide for the session) is the caller's.
 */

export type NoticeKind = "tip" | "info" | "success" | "warning" | "danger";

type Icon = ComponentType<SVGProps<SVGSVGElement>>;

export const NOTICE_KINDS: Readonly<
  Record<NoticeKind, { icon: Icon; surface: string; border: string }>
> = {
  tip: {
    icon: Sparkles,
    surface: "bg-accent-soft text-accent-soft-foreground",
    border: "border-accent-soft-foreground/25",
  },
  info: {
    icon: CircleInfo,
    surface: "bg-surface-secondary text-surface-secondary-foreground",
    border: "border-separator",
  },
  success: {
    icon: CircleCheck,
    surface: "bg-success-soft text-success-soft-foreground",
    border: "border-success-soft-foreground/25",
  },
  warning: {
    icon: TriangleExclamation,
    surface: "bg-warning-soft text-warning-soft-foreground",
    border: "border-warning-soft-foreground/30",
  },
  danger: {
    icon: CircleExclamation,
    surface: "bg-danger-soft text-danger-soft-foreground",
    border: "border-danger-soft-foreground/30",
  },
};

export interface NoticeProps {
  kind: NoticeKind;
  /** A bold first line. */
  title?: ReactNode;
  children?: ReactNode;
  /** Replaces the kind's icon (a lock for read-only, a flask for setup mode). */
  icon?: Icon;
  /** Buttons / links on the end side. */
  actions?: ReactNode;
  /** Shows the close button. */
  onDismiss?: () => void;
  dismissLabel?: string;
  layout?: "card" | "banner";
  /** `alert` interrupts a screen reader; the default is `status` (`alert` for danger). */
  role?: "status" | "alert";
  className?: string;
  "data-testid"?: string;
}

export function Notice({
  kind,
  title,
  children,
  icon,
  actions,
  onDismiss,
  dismissLabel,
  layout = "card",
  role,
  className,
  "data-testid": testId,
}: NoticeProps) {
  const t = useT();
  const spec = NOTICE_KINDS[kind];
  const IconCmp = icon ?? spec.icon;
  const banner = layout === "banner";
  return (
    <div
      className={[
        "flex items-center gap-3",
        spec.surface,
        banner
          ? `border-b px-4 py-2 sm:px-6 ${spec.border}`
          : `rounded-surface border p-3 ${spec.border}`,
        className ?? "",
      ].join(" ")}
      data-kind={kind}
      data-testid={testId}
      role={role ?? (kind === "danger" ? "alert" : "status")}
    >
      <IconCmp aria-hidden className="size-5 shrink-0" />
      {/* Text and actions share one wrapping row between the icon and the close button. The text
          asks for 14rem before it gives way, so on a phone the actions drop below it instead of
          squeezing it to one word per line; on a wide screen everything stays on one line. */}
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-2">
        <div className="type-small min-w-0 grow basis-56" data-slot="notice-body">
          {title ? <p className="font-semibold">{title}</p> : null}
          {children}
        </div>
        {actions ? (
          <div className="flex flex-wrap items-center gap-2" data-slot="notice-actions">
            {actions}
          </div>
        ) : null}
      </div>
      {onDismiss ? (
        <Button
          isIconOnly
          aria-label={dismissLabel ?? t("console.notice.dismiss")}
          className="size-11 shrink-0 sm:size-8"
          size="sm"
          variant="ghost"
          onPress={onDismiss}
        >
          <Xmark aria-hidden className="size-4" />
        </Button>
      ) : null}
    </div>
  );
}
