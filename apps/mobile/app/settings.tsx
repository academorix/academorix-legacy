import { useMySecurity } from "@academorix/api/react";
import { ACADEMORIX_LOCALES } from "@academorix/i18n/definitions";
import Constants from "expo-constants";
import { router } from "expo-router";
import * as Haptics from "@/lib/haptics";
import { ListGroup, Switch } from "heroui-native";
import { Segment } from "heroui-native-pro";
import { Platform, Text, View } from "react-native";

import { SharedDeskSettings } from "@/components/settings/shared-desk-settings";
import { ToursSettings } from "@/components/settings/tours-settings";
import { UserSettings } from "@/components/settings/user-settings";
import { Pill } from "@/components/ui/pill";
import { PersonalSetupRow } from "@/components/onboarding/onboarding-cards";
import { Screen } from "@/components/ui/screen";
import { Eyebrow } from "@/components/ui/typography";
import { AppearanceEditor } from "@/components/appearance/appearance-editor";
import { AppIconPicker } from "@/components/appearance/app-icon-picker";
import { BrandingReadOnly, PoweredBy } from "@/components/appearance/branding";
import { useSession } from "@/lib/session";
import { biometricGate } from "@/lib/identity";
import { biometricName, setBiometricPref, useBiometrics } from "@/lib/biometrics";
import { useDigitsPreference, useI18n } from "@/lib/i18n";
import { staffLockRequired } from "@/lib/staff";

export default function Settings() {
  const { me, persona } = useSession();
  // 7.7: staff see the academy's branding read-only (it is edited in the console).
  const staff = !!me?.consoleRole || persona === "coach";
  const { t, locale, setLocale } = useI18n();
  const { digits, setDigits } = useDigitsPreference();
  const lockRequired = staffLockRequired(persona);
  const version = Constants.expoConfig?.version ?? "—";
  const build =
    Platform.OS === "ios"
      ? Constants.expoConfig?.ios?.buildNumber
      : Constants.expoConfig?.android?.versionCode?.toString();
  // QA pseudo-locales (accented / RTL English) only in development builds.
  const languages = ACADEMORIX_LOCALES.list({ includeQa: __DEV__ });
  const factors = useMySecurity().data;
  const { prefs, kind } = useBiometrics();
  const faceId = biometricName(kind, t);
  const canUseBiometrics = kind !== null && kind !== "none";
  // Turning a lock on proves the person can pass it first, so nobody locks themselves out.
  const toggleBiometric = async (key: "unlock" | "payments", on: boolean) => {
    if (on) {
      const r = await biometricGate.authenticate({
        reason: "sensitive",
        prompt: t("mobile.biometrics.turnOnPrompt", { method: faceId }),
      });
      if (!r.ok) return;
    }
    void Haptics.selectionAsync();
    await setBiometricPref(key, on);
  };

  return (
    <Screen contentClassName="gap-8">
      {/* Spec 045: finish the personal setup; the security reminder. */}
      <PersonalSetupRow />
      {/* Spec 043: mode, colour preset and text size (Settings → Appearance). */}
      <AppearanceEditor />
      <AppIconPicker />
      {staff ? <BrandingReadOnly /> : null}

      <View className="gap-3">
        <Eyebrow className="px-1">{t("mobile.settings.notifications")}</Eyebrow>
        <ListGroup className="rounded-md">
          <ListGroup.Item
            accessibilityRole="button"
            accessibilityLabel={t("mobile.settings.notificationSettings")}
            accessibilityHint={t("mobile.settings.notificationSettingsHint")}
            onPress={() => router.push("/notifications/preferences")}
          >
            <ListGroup.ItemContent>
              <ListGroup.ItemTitle className="font-body-semibold">
                {t("mobile.settings.notificationSettings")}
              </ListGroup.ItemTitle>
              <ListGroup.ItemDescription className="font-body">
                {t("mobile.settings.notificationSettingsDescription")}
              </ListGroup.ItemDescription>
            </ListGroup.ItemContent>
            <ListGroup.ItemSuffix />
          </ListGroup.Item>
          <ListGroup.Item
            accessibilityRole="button"
            accessibilityLabel={t("mobile.settings.inbox")}
            onPress={() => router.push("/notifications")}
          >
            <ListGroup.ItemContent>
              <ListGroup.ItemTitle className="font-body-semibold">
                {t("mobile.settings.inbox")}
              </ListGroup.ItemTitle>
            </ListGroup.ItemContent>
            <ListGroup.ItemSuffix />
          </ListGroup.Item>
        </ListGroup>
      </View>

      {/* Row 4.40: register this device as the academy's shared desk (admins; server decides). */}
      {staff ? <SharedDeskSettings /> : null}

      <View className="gap-3">
        <Eyebrow className="px-1">{t("mobile.settings.security")}</Eyebrow>
        <ListGroup className="rounded-md">
          {/* Spec 044: the account's sign-in factors. */}
          <ListGroup.Item
            accessibilityRole="button"
            accessibilityLabel={t("auth.security.passkeys")}
            onPress={() => router.push("/security/passkeys")}
          >
            <ListGroup.ItemContent>
              <ListGroup.ItemTitle className="font-body-semibold">
                {t("auth.security.passkeys")}
              </ListGroup.ItemTitle>
              {factors ? (
                <ListGroup.ItemDescription className="font-body">
                  {t("mobile.settings.passkeyCount", { count: factors.passkeys })}
                </ListGroup.ItemDescription>
              ) : null}
            </ListGroup.ItemContent>
            <ListGroup.ItemSuffix />
          </ListGroup.Item>
          <ListGroup.Item
            accessibilityRole="button"
            accessibilityLabel={t("auth.security.twoFactor")}
            onPress={() => router.push("/security/two-factor")}
          >
            <ListGroup.ItemContent>
              <ListGroup.ItemTitle className="font-body-semibold">
                {t("auth.security.twoFactor")}
              </ListGroup.ItemTitle>
              {factors ? (
                <ListGroup.ItemDescription className="font-body">
                  {t(factors.totp ? "auth.security.on" : "auth.security.off")}
                </ListGroup.ItemDescription>
              ) : null}
            </ListGroup.ItemContent>
            <ListGroup.ItemSuffix />
          </ListGroup.Item>
          <ListGroup.Item accessible={false}>
            <ListGroup.ItemContent>
              <ListGroup.ItemTitle className="font-body-semibold">
                {t("mobile.settings.unlockWith", { method: faceId })}
              </ListGroup.ItemTitle>
              <ListGroup.ItemDescription className="font-body">
                {lockRequired
                  ? t("mobile.settings.unlockRequiredStaff")
                  : canUseBiometrics
                    ? t("mobile.settings.unlockDescription")
                    : t("mobile.settings.unlockUnavailable")}
              </ListGroup.ItemDescription>
            </ListGroup.ItemContent>
            <ListGroup.ItemSuffix>
              <Switch
                testID="settings.biometricUnlock"
                isDisabled={lockRequired || !canUseBiometrics || !prefs}
                isSelected={lockRequired || !!prefs?.unlock}
                onSelectedChange={(on) => void toggleBiometric("unlock", on)}
                accessibilityLabel={t("mobile.settings.unlockWith", { method: faceId })}
              />
            </ListGroup.ItemSuffix>
          </ListGroup.Item>
          <ListGroup.Item accessible={false}>
            <ListGroup.ItemContent>
              <ListGroup.ItemTitle className="font-body-semibold">
                {t("mobile.settings.confirmPaymentsWith", { method: faceId })}
              </ListGroup.ItemTitle>
              <ListGroup.ItemDescription className="font-body">
                {t("mobile.settings.confirmPaymentsDescription")}
              </ListGroup.ItemDescription>
            </ListGroup.ItemContent>
            <ListGroup.ItemSuffix>
              <Switch
                isDisabled={!canUseBiometrics || !prefs}
                isSelected={canUseBiometrics && !!prefs?.payments}
                onSelectedChange={(on) => void toggleBiometric("payments", on)}
                accessibilityLabel={t("mobile.settings.confirmPaymentsWith", { method: faceId })}
              />
            </ListGroup.ItemSuffix>
          </ListGroup.Item>
          <ListGroup.Item
            accessibilityRole="button"
            accessibilityLabel={t("mobile.settings.privacyChoices")}
            onPress={() => router.push("/consent")}
          >
            <ListGroup.ItemContent>
              <ListGroup.ItemTitle className="font-body-semibold">
                {t("mobile.settings.privacyChoices")}
              </ListGroup.ItemTitle>
              <ListGroup.ItemDescription className="font-body">
                {t("mobile.settings.privacyChoicesDescription")}
              </ListGroup.ItemDescription>
            </ListGroup.ItemContent>
            <ListGroup.ItemSuffix />
          </ListGroup.Item>
        </ListGroup>
      </View>

      {me?.consoleRole ? (
        <ListGroup className="rounded-md">
          <ListGroup.Item
            testID="settings.invite"
            accessibilityRole="button"
            accessibilityLabel={t("mobile.shareAcademy.row")}
            accessibilityHint={t("mobile.shareAcademy.rowHint")}
            onPress={() => router.push("/share-academy")}
          >
            <ListGroup.ItemContent>
              <ListGroup.ItemTitle className="font-body-semibold">
                {t("mobile.shareAcademy.row")}
              </ListGroup.ItemTitle>
              <ListGroup.ItemDescription className="font-body">
                {t("mobile.shareAcademy.rowHint")}
              </ListGroup.ItemDescription>
            </ListGroup.ItemContent>
            <ListGroup.ItemSuffix />
          </ListGroup.Item>
        </ListGroup>
      ) : null}

      <ToursSettings />

      {/*
       * Language and digits are the person's own settings (spec 049, user scope): rendered from
       * the generated Form Metadata and saved on the server, then mirrored onto the device for
       * the next launch. The device-only rows below are the fallback while offline.
       */}
      <UserSettings
        fallback={
          <>
            <View className="gap-3">
              <Eyebrow className="px-1">{t("mobile.settings.language")}</Eyebrow>
              <ListGroup className="rounded-md">
                {languages.map((l) => {
                  const current = l.code === locale;
                  return (
                    <ListGroup.Item
                      key={l.code}
                      testID={`settings.language.${l.code}`}
                      accessibilityRole="radio"
                      accessibilityLabel={t("mobile.settings.languageRow", {
                        language: l.nativeLabel,
                        state: current ? "current" : "other",
                      })}
                      accessibilityState={{ selected: current }}
                      onPress={() => {
                        if (current) return;
                        void Haptics.selectionAsync();
                        setLocale(l.code);
                      }}
                    >
                      <ListGroup.ItemContent>
                        <ListGroup.ItemTitle className="font-body-semibold">
                          {l.nativeLabel}
                        </ListGroup.ItemTitle>
                        {l.nativeLabel !== l.label ? (
                          <ListGroup.ItemDescription className="font-body">
                            {l.label}
                          </ListGroup.ItemDescription>
                        ) : null}
                      </ListGroup.ItemContent>
                      <ListGroup.ItemSuffix>
                        {l.beta ? <Pill label={t("common.languageBeta")} icon={null} /> : null}
                        {current ? (
                          <Pill label={t("common.languageCurrent")} tone="success" />
                        ) : null}
                      </ListGroup.ItemSuffix>
                    </ListGroup.Item>
                  );
                })}
              </ListGroup>
            </View>

            <View className="gap-3">
              <Eyebrow className="px-1">{t("mobile.settings.digits")}</Eyebrow>
              {/* Western by default; Arabic-Indic pending the owner's confirmation. */}
              <Segment
                value={digits}
                onValueChange={(v: string) => {
                  void Haptics.selectionAsync();
                  setDigits(v === "arab" ? "arab" : "latn");
                }}
              >
                <Segment.Group>
                  <Segment.ScrollView>
                    <Segment.Indicator />
                    {(["latn", "arab"] as const).map((v) => (
                      <Segment.Item key={v} value={v}>
                        <Segment.Label className="font-body-semibold">
                          {t(`common.digits.${v}`)}
                        </Segment.Label>
                      </Segment.Item>
                    ))}
                  </Segment.ScrollView>
                </Segment.Group>
              </Segment>
              <Text className="px-1 font-body text-sm text-muted">{t("common.digits.hint")}</Text>
            </View>
          </>
        }
        // Language and digits reach the device through PreferencesSync once the save lands.
      />

      {/* Help & support (spec 046, 6.1). */}
      <View className="gap-3">
        <Eyebrow className="px-1">{t("support.help.title")}</Eyebrow>
        <ListGroup className="rounded-md">
          <ListGroup.Item
            accessibilityRole="button"
            accessibilityLabel={t("support.help.title")}
            onPress={() =>
              router.push({ pathname: "/help", params: { from: "/settings", entry: "settings" } })
            }
          >
            <ListGroup.ItemContent>
              <ListGroup.ItemTitle className="font-body-semibold">
                {t("support.help.title")}
              </ListGroup.ItemTitle>
              <ListGroup.ItemDescription className="font-body">
                {t("support.help.contact")} · {t("support.help.manageAccess")}
              </ListGroup.ItemDescription>
            </ListGroup.ItemContent>
            <ListGroup.ItemSuffix />
          </ListGroup.Item>
        </ListGroup>
      </View>

      <View className="gap-3">
        <Eyebrow className="px-1">{t("mobile.settings.about")}</Eyebrow>
        <ListGroup className="rounded-md">
          <ListGroup.Item
            accessible
            accessibilityLabel={t("mobile.settings.versionLabel", { version })}
          >
            <ListGroup.ItemContent>
              <ListGroup.ItemTitle className="font-body-semibold">
                {t("mobile.settings.version")}
              </ListGroup.ItemTitle>
            </ListGroup.ItemContent>
            <ListGroup.ItemSuffix>
              <Text className="font-body text-sm text-muted">
                {version}
                {build ? ` (${build})` : ""}
              </Text>
            </ListGroup.ItemSuffix>
          </ListGroup.Item>
          <ListGroup.Item accessible accessibilityLabel={t("mobile.settings.aboutLabel")}>
            <ListGroup.ItemContent>
              <ListGroup.ItemTitle className="font-body-semibold">Academorix</ListGroup.ItemTitle>
              <ListGroup.ItemDescription className="font-body">
                {t("mobile.settings.tagline")}
              </ListGroup.ItemDescription>
            </ListGroup.ItemContent>
          </ListGroup.Item>
        </ListGroup>
      </View>

      {/* Account deletion (App Store guideline 5.1.1(v)) */}
      <View className="gap-3">
        <ListGroup className="rounded-md">
          <ListGroup.Item
            testID="settings.deleteAccount"
            accessibilityRole="button"
            accessibilityLabel={t("accountDeletion.deleteButton")}
            onPress={() => router.push("/account-deletion")}
          >
            <ListGroup.ItemContent>
              <ListGroup.ItemTitle className="font-body-semibold text-destructive">
                {t("accountDeletion.deleteButton")}
              </ListGroup.ItemTitle>
            </ListGroup.ItemContent>
            <ListGroup.ItemSuffix />
          </ListGroup.Item>
        </ListGroup>
      </View>

      <PoweredBy />
    </Screen>
  );
}
