import { useState } from "react";
import { ActivityIndicator, Pressable, Text, View } from "react-native";

import { useTenant } from "../core/context";
import { Check, TenantMark } from "./parts";

/*
 * The app's academy list for the switcher sheet opened from the header lockup. Picking another
 * academy calls the provider's `switchTenant` (the server validates it against memberships).
 * The app wraps it in a formSheet route and adds haptics / navigation via the callbacks.
 */

export interface TenantListProps {
  /** Persona line under each academy (e.g. "Family · Coach"). */
  describe?: (m: { tenant: { id: string; name: string }; personas: readonly string[] }) => string;
  onSwitched?: (tenantId: string) => void;
  /** Asked before switching to another academy (e.g. unsent offline work); `false` stays. */
  confirmSwitch?: (tenantId: string) => boolean | Promise<boolean>;
  onError?: (message: string) => void;
}

export function TenantList({ describe, onSwitched, onError, confirmSwitch }: TenantListProps) {
  const { tenant, memberships, switchTenant, switching } = useTenant();
  const [pending, setPending] = useState<string | null>(null);
  if (!tenant) return null;

  return (
    <View accessibilityRole="list" className="gap-2">
      {memberships.map((m) => {
        const current = m.tenant.id === tenant.id;
        const busy = pending === m.tenant.id;
        return (
          <Pressable
            key={m.tenant.id}
            testID={current ? "tenantList.current" : `tenantList.${m.tenant.id}`}
            accessibilityRole="button"
            accessibilityLabel={`${m.tenant.name}${current ? ", current academy" : ""}`}
            accessibilityHint={current ? undefined : "Switches the app to this academy"}
            accessibilityState={{ selected: current, busy, disabled: switching }}
            disabled={switching}
            className={`flex-row items-center gap-3 rounded-md border border-border p-3 active:opacity-70 ${current ? "bg-surface-secondary" : "bg-surface"} ${switching && !busy ? "opacity-60" : ""}`}
            onPress={async () => {
              if (current) return onSwitched?.(m.tenant.id);
              if (confirmSwitch && !(await confirmSwitch(m.tenant.id))) return;
              setPending(m.tenant.id);
              try {
                await switchTenant(m.tenant.id);
                onSwitched?.(m.tenant.id);
              } catch (e) {
                onError?.(e instanceof Error ? e.message : "Couldn't switch academy");
              } finally {
                setPending(null);
              }
            }}
          >
            <TenantMark
              name={m.tenant.name}
              color={m.tenant.brandColor}
              logoUrl={m.tenant.logoUrl}
              size={40}
            />
            <View className="flex-1">
              <Text numberOfLines={1} className="font-body-semibold text-base text-foreground">
                {m.tenant.name}
              </Text>
              <Text numberOfLines={1} className="font-body text-sm text-muted">
                {describe?.(m) ?? m.personas.join(" · ")}
              </Text>
            </View>
            {busy ? <ActivityIndicator /> : current ? <Check /> : null}
          </Pressable>
        );
      })}
    </View>
  );
}
