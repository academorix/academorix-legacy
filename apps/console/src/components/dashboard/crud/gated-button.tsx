
import { Button, Tooltip } from "@heroui/react";
import type { ReactNode } from "react";

import { availableIn, type ModuleId } from "../nav";

/**
 * A button whose write arrives with a later module. Without `onPress` it renders
 * disabled inside a focusable tooltip trigger that says "Available in M#".
 */
type Variant = "primary" | "secondary" | "tertiary" | "ghost" | "danger" | "danger-soft";

export function GatedButton({
  onPress,
  module,
  children,
  label,
  variant,
  size,
  className,
  isPending,
  isIconOnly,
}: {
  variant?: Variant;
  size?: "sm" | "md" | "lg";
  className?: string;
  isPending?: boolean;
  isIconOnly?: boolean;
  onPress?: () => void;
  module: ModuleId;
  children: ReactNode;
  /** Plain-text name for the tooltip trigger when `children` is an icon. */
  label?: string;
}) {
  if (onPress)
    return (
      <Button
        aria-label={isIconOnly ? label : undefined}
        className={className}
        isIconOnly={isIconOnly}
        isPending={isPending}
        size={size}
        variant={variant}
        onPress={onPress}
      >
        {children}
      </Button>
    );
  const hint = availableIn(module);
  return (
    <Tooltip delay={200}>
      <Tooltip.Trigger
        aria-label={`${label ?? (typeof children === "string" ? children : "Action")} — ${hint}`}
        className="inline-flex rounded-[var(--radius)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-background"
      >
        <Button
          isDisabled
          aria-hidden
          className={className}
          excludeFromTabOrder
          isIconOnly={isIconOnly}
          size={size}
          variant={variant}
        >
          {children}
        </Button>
      </Tooltip.Trigger>
      <Tooltip.Content placement="bottom">{hint}</Tooltip.Content>
    </Tooltip>
  );
}
