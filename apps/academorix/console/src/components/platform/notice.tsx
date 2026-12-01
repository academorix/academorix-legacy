import {
  Bulb,
  CircleCheck,
  CircleExclamation,
  CircleInfo,
  Sparkles,
  TriangleExclamation,
  Xmark,
} from "@gravity-ui/icons";
import { Alert, Button, Spinner } from "@heroui/react";
import type { ComponentType, ReactNode, SVGProps } from "react";

import { useT } from "@/components/i18n/i18n";

import { noticeRole, type NoticeKind } from "./feedback-rules";

export type { NoticeKind } from "./feedback-rules";

/*
 * Notice: the one visual language for tips, inline notices and shell banners. It is HeroUI's `Alert`,
 * drawn by the shared feedback layer (`@academorix/ui/feedback.css`, apps/academorix/help/src/internal/standards/ui.md "Feedback"):
 * a soft tint, one 1 px edge all the way round, the surface corner, one icon and one word per status.
 * The six statuses of the feedback family, plus the tip:
 *
 *   info     neutral          something to know, nothing to do (never lime, never blue)
 *   tip      neutral          a "Get started" hint, with a light bulb (the sparkle belongs to AI only)
 *   success  success soft     it worked / it is on
 *   warning  warning soft     needs attention soon
 *   danger   danger soft      broken or blocked
 *   ai       neutral          Academorix AI: the AI mark and the AI edge, no colour of its own
 *   loading  neutral          work in progress, with a spinner that tracks the real work
 *
 * The icon and the word say the status, never the tint alone: the word is read first by a screen
 * reader (the icon is decorative). `layout="banner"` is a
 * full-bleed strip under the top bar (shell-wide state); `layout="card"` sits in a page. A notice
 * that can be dismissed shows one close button with an accessible name; what dismiss means
 * (remember per person, hide for the session) is the caller's. Only danger interrupts a screen
 * reader (`role="alert"`); every other kind is `role="status"` (`feedback-rules.ts`).
 */

type Icon = ComponentType<SVGProps<SVGSVGElement>>;

/** HeroUI's Alert status for each kind: info, tip, AI and loading take the neutral recipe. */
type AlertStatus = "default" | "success" | "warning" | "danger";

export const NOTICE_KINDS: Readonly<
  Record<NoticeKind, { icon: Icon | null; status: AlertStatus; feedback: string }>
> = {
  tip: { icon: Bulb, status: "default", feedback: "neutral" },
  info: { icon: CircleInfo, status: "default", feedback: "neutral" },
  success: { icon: CircleCheck, status: "success", feedback: "success" },
  warning: { icon: TriangleExclamation, status: "warning", feedback: "warning" },
  danger: { icon: CircleExclamation, status: "danger", feedback: "danger" },
  ai: { icon: Sparkles, status: "default", feedback: "ai" },
  // Loading draws a spinner in place of an icon.
  loading: { icon: null, status: "default", feedback: "neutral" },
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
    <Alert
      className={[
        "items-center gap-3",
        // The banner is a full-bleed strip: no corner, only the bottom edge.
        banner ? "rounded-none border-x-0 border-t-0 px-4 py-2 sm:px-6" : "p-3",
        className ?? "",
      ].join(" ")}
      data-feedback={spec.feedback}
      data-kind={kind}
      data-testid={testId}
      role={role ?? noticeRole(kind)}
      status={spec.status}
    >
      <Alert.Indicator className="shrink-0 p-0">
        {IconCmp ? <IconCmp aria-hidden className="size-5" /> : <Spinner aria-hidden size="sm" />}
      </Alert.Indicator>
      {/* Text and actions share one wrapping row between the icon and the close button. The text
          asks for 14rem before it gives way, so on a phone the actions drop below it instead of
          squeezing it to one word per line; on a wide screen everything stays on one line. */}
      <Alert.Content className="min-w-0 flex-1 flex-row flex-wrap items-center gap-x-3 gap-y-2">
        <div className="type-small min-w-0 grow basis-56" data-slot="notice-body">
          <span className="sr-only" data-slot="notice-word">
            {t(`console.notice.word.${kind}`)}
          </span>
          {title ? <Alert.Title className="leading-5">{title}</Alert.Title> : null}
          {/* The body may hold paragraphs and lists, so it is a block in the description's style
              (Alert.Description is a span). */}
          {children ? <div className="alert__description">{children}</div> : null}
        </div>
        {actions ? (
          <div className="flex flex-wrap items-center gap-2" data-slot="notice-actions">
            {actions}
          </div>
        ) : null}
      </Alert.Content>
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
    </Alert>
  );
}
