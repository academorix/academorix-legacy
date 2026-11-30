import { useLogoUrl } from "@academorix/api/react";
import { useTenant } from "@academorix/tenancy";
import { ScopeChip } from "@academorix/tenancy/native";
import * as Haptics from "@/src/functions/haptics.function";
import { router } from "expo-router";
import { Pressable, Text, View } from "react-native";
import { useUniwind } from "uniwind";

import { NotificationBell } from "@/src/components/notifications/bell";
import { ProfileButton } from "@/src/components/tab-stack/tab-stack";
import { Title, useEnergy } from "@/src/components/ui/typography";
import { PERSONAS } from "@/src/functions/persona.function";
import { useSignedIn } from "@/src/components/session/session";
import { useAppTheme } from "@/src/components/theme-runtime/theme-runtime";

import { Crest } from "./crest";
import { SpeedBar } from "./speed-bar";
import { useI18n } from "@/src/components/i18n/i18n";

/**
 * The home-tab header: the academy lockup — crest in the shield frame, academy name and the
 * persona ("Elite Sports Academy · Family") with the profile button; the lockup opens the
 * academy switcher for people in more than one academy, and a scope chip appears for people
 * with grants on more than one scope — then the page line:
 * "Hi, Sara" for family and athlete, "Today" + date · branch for the coach. On energy 3 the
 * speed bar leads the headline on the reading-start side.
 */
export function AcademyHeader({ title, subtitle }: { title: string; subtitle?: string }) {
  const { t } = useI18n();
  const { me, persona } = useSignedIn();
  // The academy comes from TenantProvider (the session's active tenant), never a constant.
  const { branding, canSwitchTenant } = useTenant();
  const energy = useEnergy();
  const membership = me.memberships.find((m) => m.tenant.id === me.activeTenantId);
  const name = branding?.name ?? membership?.tenant.name ?? "Your academy";
  const color = branding?.color ?? membership?.tenant.brandColor ?? "#2D2F29";
  // The academy theme's logo for the current mode (spec 043), else the legacy profile logo.
  const { output } = useAppTheme();
  const { theme } = useUniwind();
  const themeLogo = useLogoUrl(theme === "dark" ? output.logo.dark : output.logo.light);
  const logoUrl = themeLogo ?? branding?.logoUrl ?? membership?.tenant.logoUrl ?? null;
  const personaLabel = t(PERSONAS[persona].labelKey);

  const lockup = (
    <>
      <Crest name={name} color={color} logoUrl={logoUrl} height={40} />
      <View className="flex-1">
        <View className="flex-row items-center gap-1">
          <Text numberOfLines={1} className="shrink font-body-semibold text-base text-foreground">
            {name}
          </Text>
          {canSwitchTenant ? (
            <Text accessible={false} className="font-body-semibold text-xs text-muted">
              ▾
            </Text>
          ) : null}
        </View>
        <Text className="font-body-semibold text-xs uppercase tracking-wider text-muted">
          {personaLabel}
        </Text>
      </View>
    </>
  );

  return (
    <View className="gap-5 pb-1">
      <View className="flex-row items-center gap-3">
        {canSwitchTenant ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${name}, ${personaLabel}`}
            accessibilityHint={t("mobile.brand.switchAcademy")}
            className="flex-1 flex-row items-center gap-3"
            onPress={() => {
              void Haptics.selectionAsync();
              router.push("/switch-academy");
            }}
          >
            {lockup}
          </Pressable>
        ) : (
          <View
            accessible
            accessibilityRole="header"
            accessibilityLabel={`${name}, ${personaLabel}`}
            className="flex-1 flex-row items-center gap-3"
          >
            {lockup}
          </View>
        )}
        <NotificationBell />
        <ProfileButton />
      </View>
      {/* Only for people with grants on more than one scope (e.g. a coach with two teams). */}
      <ScopeChip onPress={() => router.push("/switch-scope")} />
      <View className="flex-row items-center gap-3">
        {energy === 3 ? <SpeedBar width={8} height={26} /> : null}
        <View className="flex-1 gap-1">
          <Title numberOfLines={1}>{title}</Title>
          {subtitle ? (
            <Text numberOfLines={1} className="font-body-medium text-sm text-muted">
              {subtitle}
            </Text>
          ) : null}
        </View>
      </View>
    </View>
  );
}
