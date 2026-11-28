import { useLogoUrl } from "@academorix/api/react";
import { isBaselineInput, toHex, toOklch } from "@academorix/theming";
import { ListGroup } from "heroui-native";
import { Image, Text, View } from "react-native";

import { Wordmark } from "@/components/brand/wordmark";
import { Eyebrow } from "@/components/ui/typography";
import { useI18n } from "@/lib/i18n";
import { useAppTheme } from "@/lib/theme-runtime";

/*
 * Spec 043 on mobile: the academy's branding shown read-only to staff (7.7, "Branding is
 * edited in the console") and the "Powered by Academorix" mark (4.2) while an academy brand
 * is active — in Academorix colours on a surface that passes the contrast gate (4.4).
 */

const hex = (v: string) => toHex(toOklch(v));

export function BrandingReadOnly() {
  const { t } = useI18n();
  const { output } = useAppTheme();
  const logo = useLogoUrl(output.logo.light);
  const swatch = (label: string, value: string) => (
    <View
      accessible
      accessibilityLabel={`${label} ${hex(value)}`}
      className="flex-row items-center gap-2"
    >
      <View
        className="size-5 rounded-sm border border-separator"
        style={{ backgroundColor: hex(value) }}
      />
      <Text className="font-body text-sm text-foreground">{label}</Text>
    </View>
  );
  return (
    <View className="gap-3">
      <Eyebrow className="px-1">{t("theming.branding.card")}</Eyebrow>
      <ListGroup className="rounded-md">
        <ListGroup.Item accessible={false}>
          <ListGroup.ItemContent>
            <View className="flex-row flex-wrap items-center gap-4 py-1">
              {logo ? (
                <Image
                  accessibilityIgnoresInvertColors
                  className="size-10 rounded-md"
                  source={{ uri: logo }}
                />
              ) : null}
              {/* Colour roles: the main colour is the academy family, the accent the academy's own accent. */}
              {swatch(t("theming.branding.primary"), output.light["academy-accent"])}
              {swatch(t("theming.branding.accent"), output.light["chart-accent"])}
            </View>
            <ListGroup.ItemDescription className="font-body">
              {t("theming.branding.mobileReadOnly")}
            </ListGroup.ItemDescription>
          </ListGroup.ItemContent>
        </ListGroup.Item>
      </ListGroup>
    </View>
  );
}

/** Shown while a non-baseline academy theme is active (sign-in: the last academy's). */
export function PoweredBy() {
  const { t } = useI18n();
  const { tenantInput, output } = useAppTheme();
  if (isBaselineInput(tenantInput)) return null;
  const mode = output.mode === "light" ? "light" : "dark";
  const p = output.poweredBy[mode];
  return (
    <View
      accessible
      accessibilityLabel={`${t("theming.poweredBy")} Academorix`}
      className="flex-row items-center gap-2 self-center rounded-md px-3 py-2"
      style={{ backgroundColor: hex(p.background) }}
    >
      <Text className="font-body text-xs" style={{ color: hex(p.foreground) }}>
        {t("theming.poweredBy")}
      </Text>
      <Wordmark height={14} />
    </View>
  );
}
