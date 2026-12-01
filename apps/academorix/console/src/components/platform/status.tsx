/*
 * The console's status chips: the kit's chips (packages/platform/console-kit, ACA-1292: one
 * `StatusChip`, the tone and icon of every status, the three token sets of spec 056 §9) with the
 * console's catalogue word as the default label. `status-tokens.ts` lists the colour pairs each set
 * paints (pinned by packages/figentra/theming/__tests__/status-contrast.test.ts).
 */
import {
  AttentionChip as KitAttentionChip,
  EligibilityChip as KitEligibilityChip,
  LifecycleChip as KitLifecycleChip,
  type Attention,
  type Eligibility,
  type Lifecycle,
} from "@academorix/console-kit";

import { useT } from "@/components/i18n/i18n";

import type { StatusDimension, StatusTone } from "./status-tokens";

export { StatusChip } from "@academorix/console-kit";
export type { Attention, Eligibility, Lifecycle, StatusDimension, StatusTone };

/**
 * A record's lifecycle status, in the catalogue's word unless the caller names it.
 *
 * @param props.status - the status
 * @param props.label - the word; `status.lifecycle.<status>` by default
 */
export function LifecycleChip({ status, label }: { status: Lifecycle; label?: string }) {
  const t = useT();
  return (
    <KitLifecycleChip
      label={label ?? t.dynamic(`status.lifecycle.${status}`, status)}
      status={status}
    />
  );
}

/**
 * Whether something qualifies, in the catalogue's word unless the caller names it.
 *
 * @param props.status - the eligibility
 * @param props.label - the word; `status.eligibility.<status>` by default
 */
export function EligibilityChip({ status, label }: { status: Eligibility; label?: string }) {
  const t = useT();
  return (
    <KitEligibilityChip
      label={label ?? t.dynamic(`status.eligibility.${status}`, status)}
      status={status}
    />
  );
}

/**
 * Something that needs the person, in the catalogue's word unless the caller names it.
 *
 * @param props.status - the kind of attention
 * @param props.label - the word; `status.attention.<status>` by default
 */
export function AttentionChip({ status, label }: { status: Attention; label?: string }) {
  const t = useT();
  return (
    <KitAttentionChip
      label={label ?? t.dynamic(`status.attention.${status}`, status)}
      status={status}
    />
  );
}
