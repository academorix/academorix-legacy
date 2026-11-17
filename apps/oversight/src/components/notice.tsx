import { Alert } from "@heroui/react";
import type { ReactNode } from "react";

/*
 * Inline notices and shell banners (ui.md §3: a `Notice`, never a hand-styled soft strip), on the
 * HeroUI Alert: an icon, a soft tint and the words. `strip` is the full-width banner form.
 */

export type NoticeKind = "info" | "success" | "warning" | "danger";

const STATUS = {
  info: "accent",
  success: "success",
  warning: "warning",
  danger: "danger",
} as const;

/** The soft tint of each kind. This primitive is the one place a notice is tinted. */
const TINT: Record<NoticeKind, string> = {
  info: "bg-surface-secondary",
  success: "bg-success-soft text-success-soft-foreground",
  warning: "bg-warning-soft text-warning-soft-foreground",
  danger: "bg-danger-soft text-danger-soft-foreground",
};

export function Notice({
  kind = "info",
  title,
  children,
  strip = false,
  large = false,
  role,
}: {
  kind?: NoticeKind;
  /** The notice in a few words. With `children`, the heading above them. */
  title: ReactNode;
  children?: ReactNode;
  /** A banner across the top of a screen: square corners, one centred line. */
  strip?: boolean;
  /** Wall mode: read from a distance, nothing under 18px. */
  large?: boolean;
  role?: "status" | "alert" | "note";
}) {
  return (
    <Alert
      className={`${TINT[kind]} ${
        strip
          ? `shrink-0 items-center justify-center rounded-none border-0 px-3 shadow-none ${large ? "py-1.5" : "py-1"}`
          : "items-start"
      }`}
      role={role}
      status={STATUS[kind]}
    >
      <Alert.Indicator className={strip ? "mt-0" : undefined} />
      <Alert.Content className={strip ? "min-w-0 flex-initial text-center" : undefined}>
        <Alert.Title className={strip ? (large ? "text-lg" : "text-xs font-semibold") : undefined}>
          {title}
        </Alert.Title>
        {children ? <Alert.Description>{children}</Alert.Description> : null}
      </Alert.Content>
    </Alert>
  );
}
