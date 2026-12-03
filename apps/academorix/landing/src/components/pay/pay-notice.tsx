/**
 * One state line of the pay page (board PayLinkPage): a tinted strip with an icon, the bold lead and the
 * sentence. Colour is never the only signal: each tone has its own icon. `paid`, `processing` and
 * `notSetUp` speak politely (`status`); `gone`, `error` and a decline interrupt (`alert`). No state, no
 * server-only import: the card step draws it too. On an end state of the link (paid, processing, gone,
 * error) `PayOpen` draws the brand illustration above this strip (ACA-3885, `payEndArt`): ui.md's
 * full-page-state rule wins over the board, which shows the strip alone.
 */
import { CircleCheck, Clock, CreditCard, TriangleExclamation } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import type { ReactNode } from "react";

export type PayTone = "paid" | "processing" | "gone" | "notSetUp" | "error";

const ICON = {
  paid: CircleCheck,
  processing: Clock,
  gone: TriangleExclamation,
  notSetUp: CreditCard,
  error: TriangleExclamation,
} as const;

export function PayNotice({
  tone,
  title,
  children,
  className,
}: {
  tone: PayTone;
  title: string;
  children: ReactNode;
  className?: string;
}) {
  const Icon = ICON[tone];
  return (
    <div
      className={cn("pay-note", className)}
      data-tone={tone}
      role={tone === "gone" || tone === "error" ? "alert" : "status"}
    >
      <Icon aria-hidden="true" />
      <p>
        <b>{title}</b> {children}
      </p>
    </div>
  );
}
