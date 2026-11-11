import { CircleCheck, CircleExclamation, CircleQuestion, Clock, Gear } from "@gravity-ui/icons";
import { Chip } from "@heroui/react";

import type { Billing, Lifecycle } from "@/lib/lifecycle";
import { useI18n } from "@/lib/i18n";

/*
 * An academy's two states as the ops console shows them everywhere (lib/lifecycle.ts): the
 * lifecycle as a chip (icon + word, colour is never the only signal) and the billing state as a
 * word, with a chip only when it needs an operator's eye.
 */

const LIFECYCLE_STYLE = {
  setup: { color: "warning", Icon: Gear },
  live: { color: "success", Icon: CircleCheck },
  suspended: { color: "danger", Icon: CircleExclamation },
  closing: { color: "danger", Icon: Clock },
  unknown: { color: "default", Icon: CircleQuestion },
} as const;

export function LifecycleChip({
  lifecycle,
  size = "sm",
}: {
  lifecycle: Lifecycle;
  size?: "sm" | "md";
}) {
  const { t } = useI18n();
  const { color, Icon } = LIFECYCLE_STYLE[lifecycle];
  return (
    <Chip color={color} size={size} variant="soft">
      <Icon aria-hidden className="size-3" />
      <Chip.Label>{t(`ops.lifecycle.${lifecycle}`)}</Chip.Label>
    </Chip>
  );
}

const BILLING_COLOR = {
  pastDue: "danger",
  readOnly: "warning",
  cancelling: "warning",
} as const;

export function BillingLabel({ billing }: { billing: Billing }) {
  const { t } = useI18n();
  const label = t(`ops.billing.${billing}`);
  if (billing === "pastDue" || billing === "readOnly" || billing === "cancelling")
    return (
      <Chip color={BILLING_COLOR[billing]} size="sm" variant="soft">
        <Chip.Label>{label}</Chip.Label>
      </Chip>
    );
  return <span className={billing === "none" ? "text-muted" : undefined}>{label}</span>;
}
