import {
  CircleCheck,
  CircleExclamation,
  CircleMinus,
  CircleQuestion,
  Clock,
  CreditCard,
  Gear,
  Lock,
} from "@gravity-ui/icons";

import { ToneChip, type ChipIcon, type ChipTone } from "@/components/tone-chip/tone-chip";
import type { Billing, Lifecycle } from "@/functions/lifecycle.function";
import { useI18n } from "@/components/i18n/i18n";

/*
 * An academy's two states as the ops console shows them everywhere (lib/lifecycle.ts): the
 * lifecycle as a chip (icon + word, colour is never the only signal) and the billing state as a
 * word, with a chip only when it needs an operator's eye. Both render the shared `ToneChip`.
 */

const LIFECYCLE_STYLE: Record<Lifecycle, { tone: ChipTone; icon: ChipIcon }> = {
  setup: { tone: "warning", icon: Gear },
  live: { tone: "success", icon: CircleCheck },
  suspended: { tone: "danger", icon: CircleExclamation },
  closing: { tone: "danger", icon: Clock },
  unknown: { tone: "default", icon: CircleQuestion },
};

export function LifecycleChip({
  lifecycle,
  size = "sm",
}: {
  lifecycle: Lifecycle;
  size?: "sm" | "md";
}) {
  const { t } = useI18n();
  const { tone, icon } = LIFECYCLE_STYLE[lifecycle];
  return <ToneChip icon={icon} label={t(`ops.lifecycle.${lifecycle}`)} size={size} tone={tone} />;
}

const BILLING_STYLE = {
  pastDue: { tone: "danger", icon: CreditCard },
  readOnly: { tone: "warning", icon: Lock },
  cancelling: { tone: "warning", icon: CircleMinus },
} as const satisfies Partial<Record<Billing, { tone: ChipTone; icon: ChipIcon }>>;

export function BillingLabel({ billing }: { billing: Billing }) {
  const { t } = useI18n();
  const label = t(`ops.billing.${billing}`);
  if (billing === "pastDue" || billing === "readOnly" || billing === "cancelling") {
    const { tone, icon } = BILLING_STYLE[billing];
    return <ToneChip icon={icon} label={label} tone={tone} />;
  }
  return <span className={billing === "none" ? "text-muted" : undefined}>{label}</span>;
}
