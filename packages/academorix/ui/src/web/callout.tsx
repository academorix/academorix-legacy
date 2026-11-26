import { CircleCheck, CircleExclamation, CircleInfo, TriangleExclamation } from "@gravity-ui/icons";
import type { ComponentType, ReactNode, SVGProps } from "react";

/*
 * THE callout family (C4): one radius, one padding, one icon slot, one tint and edge rule for
 * info, warning, danger and success, in a frame and in the text alike ("The pain" is a danger or
 * warning callout, never a red-edged box of its own). The words come from the caller. The tone is
 * carried by the icon and the title, never by colour alone. All of it is `parts.css`.
 */
export type CalloutTone = "info" | "warning" | "danger" | "success";

const ICON: Record<CalloutTone, ComponentType<SVGProps<SVGSVGElement>>> = {
  info: CircleInfo,
  warning: TriangleExclamation,
  danger: CircleExclamation,
  success: CircleCheck,
};

export function Callout({
  tone = "info",
  title,
  children,
  className,
  role = "note",
}: {
  tone?: CalloutTone;
  title?: ReactNode;
  children?: ReactNode;
  className?: string;
  /** `alert` for something that just went wrong and must be announced. */
  role?: "note" | "alert" | "status";
}) {
  const Icon = ICON[tone];
  return (
    <div
      className={["callout", `callout--${tone}`, className].filter(Boolean).join(" ")}
      role={role}
    >
      <Icon aria-hidden className="callout__icon size-5" />
      <div className="callout__body">
        {title ? <div className="callout__title">{title}</div> : null}
        {children ? <div>{children}</div> : null}
      </div>
    </div>
  );
}
