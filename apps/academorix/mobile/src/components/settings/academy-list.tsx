/*
 * The academy list of the switcher sheet (mobile revamp B6, board `MobileArrivalSwitch` frames 1, 2,
 * 13 to 16): one card per academy the person belongs to, the crest on the academy's own colour, the
 * name and the roles they hold there, the current one marked with a pill and a tick (never colour
 * alone), the one being switched to showing a spinner while the others dim.
 *
 * The behaviour is the tenancy package's `TenantList` (`@academorix/tenancy/native`), written again
 * here only so the words come from the catalogue and the rows use the kit: the provider's
 * `switchTenant` (the server checks the choice against memberships), `confirmSwitch` first for
 * unsent offline work, `onSwitched` / `onError` for the sheet's haptics and navigation. The test ids
 * are the same (`tenantList.current`, `tenantList.<id>`), so the journeys keep working.
 */
import type { TenantListProps } from "@academorix/tenancy/native";
import { useTenant } from "@academorix/tenancy";
import { useState } from "react";
import { ActivityIndicator, Text, View } from "react-native";

import { Crest } from "@/src/components/brand/crest";
import { Pill } from "@/src/components/ui/pill";
import { PressableScale } from "@/src/components/ui/press";
import { Rise } from "@/src/components/ui/rise";
import { useI18n } from "@/src/components/i18n/i18n";

import { academyRows } from "./academy-list-model";

export function AcademyList({ describe, onSwitched, onError, confirmSwitch }: TenantListProps) {
  const { t } = useI18n();
  const { tenant, memberships, switchTenant, switching } = useTenant();
  const [pending, setPending] = useState<string | null>(null);
  if (!tenant) return null;
  const rows = academyRows(memberships, tenant.id);

  return (
    <View accessibilityRole="list" className="gap-3">
      {memberships.map((m, i) => {
        const row = rows[i];
        if (!row) return null;
        const current = row.current;
        const busy = pending === m.tenant.id;
        const dimmed = switching && !busy;
        return (
          <Rise key={m.tenant.id} index={i + 1}>
            <PressableScale
              testID={row.testID}
              accessibilityRole="button"
              accessibilityLabel={
                current
                  ? t("mobile.switch.profile.currentAcademy", { name: m.tenant.name })
                  : m.tenant.name
              }
              accessibilityHint={current ? undefined : t("mobile.switch.academy.rowHint")}
              accessibilityState={{ selected: current, busy, disabled: switching }}
              disabled={switching}
              className={`min-h-16 flex-row items-center gap-3 rounded-lg border p-3 ${
                current ? "border-accent bg-accent-soft" : "border-border bg-surface"
              } ${dimmed ? "opacity-60" : ""}`}
              onPress={async () => {
                if (current) return onSwitched?.(m.tenant.id);
                if (confirmSwitch && !(await confirmSwitch(m.tenant.id))) return;
                setPending(m.tenant.id);
                try {
                  await switchTenant(m.tenant.id);
                  onSwitched?.(m.tenant.id);
                } catch (e) {
                  onError?.(
                    e instanceof Error ? e.message : t("mobile.switch.academy.couldNotSwitch"),
                  );
                } finally {
                  setPending(null);
                }
              }}
            >
              <Crest
                name={m.tenant.name}
                color={m.tenant.brandColor}
                logoUrl={m.tenant.logoUrl}
                height={44}
              />
              <View className="min-w-0 flex-1 gap-0.5">
                <Text
                  numberOfLines={2}
                  maxFontSizeMultiplier={1.4}
                  className="font-body-semibold text-base text-foreground"
                >
                  {m.tenant.name}
                </Text>
                <Text
                  numberOfLines={1}
                  maxFontSizeMultiplier={1.4}
                  className="font-body text-sm text-muted"
                >
                  {describe?.(m) ?? m.personas.join(" · ")}
                </Text>
              </View>
              {busy ? (
                <ActivityIndicator accessibilityLabel={t("mobile.switch.academy.switching")} />
              ) : current ? (
                <Pill label={t("mobile.switch.academy.current")} tone="success" />
              ) : null}
            </PressableScale>
          </Rise>
        );
      })}
    </View>
  );
}
