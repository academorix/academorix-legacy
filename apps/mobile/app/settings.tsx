import {
  useAssistantAvailability,
  useMyQuoteAsks,
  useMyReferral,
  useMySecurity,
  useMyVerificationChecks,
} from "@academorix/api/react";
import { DATA_REGION_HELP_URL, dataRegion, dataRegionName } from "@academorix/domain";
import { ACADEMORIX_LOCALES } from "@academorix/i18n/definitions";
import { useTenant } from "@academorix/tenancy";
import * as WebBrowser from "expo-web-browser";
import { useQueryClient } from "@tanstack/react-query";
import Constants from "expo-constants";
import { router, type Href } from "expo-router";
import * as Haptics from "@/lib/haptics";
import { ListGroup, Switch } from "heroui-native";
import { Segment } from "heroui-native-pro";
import type { ReactNode } from "react";
import { Platform, Text, View } from "react-native";

import { CommunitySoundsRow } from "@/components/settings/community-sounds-row";
import { DataExportRow } from "@/components/settings/data-export-row";
import { SharedDeskSettings } from "@/components/settings/shared-desk-settings";
import { ToursSettings } from "@/components/settings/tours-settings";
import { USER_SETTING_GROUPS, UserSettings } from "@/components/settings/user-settings";
import { Pill } from "@/components/ui/pill";
import { PersonalSetupRow } from "@/components/onboarding/onboarding-cards";
import { Screen } from "@/components/ui/screen";
import { Eyebrow, Heading } from "@/components/ui/typography";
import { AppearanceEditor } from "@/components/appearance/appearance-editor";
import { AppIconPicker } from "@/components/appearance/app-icon-picker";
import { BrandingReadOnly, PoweredBy } from "@/components/appearance/branding";
import { useSession } from "@/lib/session";
import { biometricGate } from "@/lib/identity";
import { biometricName, setBiometricPref, useBiometrics } from "@/lib/biometrics";
import { useDigitsPreference, useI18n } from "@/lib/i18n";
import { useRouteOn } from "@/lib/modules";
import { PERSONA_SECTION_TITLE, groupsInSection, type SettingsSection } from "@/lib/settings-ia";
import { staffLockRequired } from "@/lib/staff";

/*
 * Settings (spec 057 §5.2, V.22): the same eight sections for every persona — Account,
 * Appearance, Language and region, Notifications, the persona's own section, Privacy and data,
 * Connected, Help and about. A section shows only when the persona has a row in it. Spec 049
 * user keys are placed into sections by `lib/settings-ia`.
 */
export default function Settings() {
  const { me, persona } = useSession();
  const queryClient = useQueryClient();
  // 7.7: staff see the academy's branding read-only (it is edited in the console).
  const staff = !!me?.consoleRole || persona === "coach";
  const payer = persona === "family" || persona === "athlete";
  const { t, locale, setLocale } = useI18n();
  // ADR 0046: the academy's home data region, read-only, in the reader's locale.
  const regionId = useTenant().tenant?.dataRegion;
  const regionEntry = regionId ? dataRegion(regionId) : undefined;
  const region = regionEntry ? dataRegionName(regionEntry, locale) : null;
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
  const identityChecks = useMyVerificationChecks().data?.items.length ?? 0;
  const { prefs, kind } = useBiometrics();
  const faceId = biometricName(kind, t);
  const canUseBiometrics = kind !== null && kind !== "none";
  const idsOn = useRouteOn("/academorix-id") && persona === "family";
  const calendarOn = useRouteOn("/calendar-subscribe");
  const privateOn = useRouteOn("/private-sessions");
  const paymentMethodsOn = useRouteOn("/payment-methods") && payer;
  const groups = (s: SettingsSection) => groupsInSection(USER_SETTING_GROUPS, s, persona);
  // An adult athlete decides their own Academorix AI consent (C9); never offered under 18 (C10).
  const selfAthleteId = persona === "athlete" ? (me?.athleteId ?? null) : null;
  const aiAvailability = useAssistantAvailability(!!selfAthleteId).data;
  const aiConsentRow =
    !!selfAthleteId && !!aiAvailability && aiAvailability.reason !== "minor_athlete";
  const personaGroups = groups("persona");
  // Board QuotePermission: a guardian the academy asked to quote sees their answers here.
  const quoteAsks = useMyQuoteAsks(persona === "family").data?.asks.length ?? 0;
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
    <Screen
      contentClassName="gap-10"
      onRefresh={() => queryClient.refetchQueries({ type: "active" })}
    >
      {/* 1. Account: personal setup, Academorix ID, sign-in and security, linked academies. */}
      <SettingsBlock title={t("mobile.settings.section.account")}>
        {/* Spec 045: finish the personal setup; the security reminder. */}
        <PersonalSetupRow />
        <View className="gap-3">
          <Eyebrow className="px-1">{t("mobile.settings.signIn")}</Eyebrow>
          <ListGroup className="rounded-md">
            {/* Spec 044: the account's sign-in factors. */}
            <NavRow
              label={t("auth.security.passkeys")}
              description={
                factors ? t("mobile.settings.passkeyCount", { count: factors.passkeys }) : undefined
              }
              href="/security/passkeys"
            />
            <NavRow
              label={t("auth.security.twoFactor")}
              description={
                factors ? t(factors.totp ? "auth.security.on" : "auth.security.off") : undefined
              }
              href="/security/two-factor"
            />
            {/* ACA-262: only when the academy asked this person for an identity check. */}
            {identityChecks ? (
              <NavRow
                label={t("console.verification.mine.title")}
                description={t("mobile.verification.count", { count: identityChecks })}
                href="/security/identity-checks"
              />
            ) : null}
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
          </ListGroup>
        </View>
        <ListGroup className="rounded-md">
          {idsOn ? (
            <NavRow
              label={t("mobile.header.academorixId")}
              description={t("mobile.family.services.idDescription")}
              href="/academorix-id"
            />
          ) : null}
          <NavRow
            testID="settings.linkedAcademies"
            label={t("mobile.settings.linkedAcademies")}
            description={t("mobile.settings.linkedAcademiesDescription")}
            href="/switch-academy"
          />
          {region ? (
            <ListGroup.Item
              testID="settings.dataRegion"
              accessibilityRole="link"
              accessibilityLabel={`${t("dataRegion.storedIn")}: ${region}. ${t("dataRegion.helpLink")}`}
              onPress={() =>
                void WebBrowser.openBrowserAsync(DATA_REGION_HELP_URL).catch(() => undefined)
              }
            >
              <ListGroup.ItemContent>
                <ListGroup.ItemTitle className="font-body-semibold">
                  {t("dataRegion.storedIn")}
                </ListGroup.ItemTitle>
                <ListGroup.ItemDescription className="font-body">
                  {region}
                </ListGroup.ItemDescription>
              </ListGroup.ItemContent>
              <ListGroup.ItemSuffix />
            </ListGroup.Item>
          ) : null}
        </ListGroup>
      </SettingsBlock>

      {/* 2. Appearance — spec 043: mode, colour preset and text size; the app icon. */}
      <SettingsBlock title={t("mobile.settings.appearance")}>
        <AppearanceEditor />
        <AppIconPicker />
        {staff ? <BrandingReadOnly /> : null}
        <ToursSettings />
        <UserSettings groups={groups("appearance")} />
        <CommunitySoundsRow />
      </SettingsBlock>

      {/*
       * 3. Language and region: the person's own settings (spec 049, user scope), rendered from
       * the generated Form Metadata and saved on the server, then mirrored onto the device for
       * the next launch (PreferencesSync). The device-only rows are the fallback while offline.
       */}
      <SettingsBlock title={t("mobile.settings.section.language")}>
        <UserSettings
          groups={groups("language")}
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
        />
      </SettingsBlock>

      {/* 4. Notifications: the spec 057 V.23 keys live on the notifications page. */}
      <SettingsBlock title={t("mobile.settings.notifications")}>
        <ListGroup className="rounded-md">
          <NavRow
            label={t("mobile.settings.notificationSettings")}
            description={t("mobile.settings.notificationSettingsDescription")}
            hint={t("mobile.settings.notificationSettingsHint")}
            href="/notifications/preferences"
          />
          <NavRow label={t("mobile.settings.inbox")} href="/notifications" />
        </ListGroup>
      </SettingsBlock>

      {/* 5. The persona's section: Family / My training / Coaching / Front desk / Academy. */}
      {persona && (personaGroups.length || staff) ? (
        <SettingsBlock
          title={t(
            me?.consoleRole ? "mobile.settings.section.academy" : PERSONA_SECTION_TITLE[persona],
          )}
        >
          <UserSettings groups={personaGroups} />
          {/* Row 4.40: register this device as the academy's shared desk (server decides). */}
          {staff ? <SharedDeskSettings /> : null}
          {persona === "family" ? <InviteFriendRow /> : null}
          {/* Spec 057 V.27: weekly windows and days away, while private sessions are on. */}
          {persona === "coach" && privateOn ? (
            <ListGroup className="rounded-md">
              <NavRow
                testID="settings.availability"
                label={t("mobile.header.myAvailability")}
                description={t("mobile.availability.rowHint")}
                href="/private-sessions/availability"
              />
            </ListGroup>
          ) : null}
          {me?.consoleRole ? (
            <ListGroup className="rounded-md">
              <NavRow
                testID="settings.invite"
                label={t("mobile.shareAcademy.row")}
                description={t("mobile.shareAcademy.rowHint")}
                hint={t("mobile.shareAcademy.rowHint")}
                href="/share-academy"
              />
            </ListGroup>
          ) : null}
        </SettingsBlock>
      ) : null}

      {/* 6. Privacy and data: consents and the 049 privacy keys. */}
      <SettingsBlock title={t("mobile.settings.section.privacy")}>
        <ListGroup className="rounded-md">
          <NavRow
            label={t("mobile.settings.privacyChoices")}
            description={t("mobile.settings.privacyChoicesDescription")}
            href="/consent"
          />
          {quoteAsks ? (
            <NavRow
              testID="settings.websiteQuotes"
              label={t("mobile.websiteQuote.listTitle")}
              description={t("mobile.websiteQuote.settingsDescription")}
              href="/website-quotes"
            />
          ) : null}
          {aiConsentRow && selfAthleteId ? (
            <NavRow
              testID="settings.aiConsent"
              label={t("mobile.settings.aiConsent")}
              description={t("mobile.settings.aiConsentDescription")}
              href={{
                pathname: "/safety/consents/[athleteId]",
                params: { athleteId: selfAthleteId, self: "1" },
              }}
            />
          ) : null}
        </ListGroup>
        <UserSettings groups={groups("privacy")} />
        <DataExportRow />
      </SettingsBlock>

      {/* 7. Connected: calendar subscription, payment methods. */}
      {calendarOn || paymentMethodsOn ? (
        <SettingsBlock title={t("mobile.settings.section.connected")}>
          <ListGroup className="rounded-md">
            {calendarOn ? (
              <NavRow
                label={t("mobile.schedule.subscribe.title")}
                description={t("mobile.schedule.subscribe.body")}
                href="/calendar-subscribe"
              />
            ) : null}
            {paymentMethodsOn ? (
              <NavRow label={t("mobile.header.paymentMethods")} href="/payment-methods" />
            ) : null}
          </ListGroup>
        </SettingsBlock>
      ) : null}

      {/* 8. Help (spec 046, 6.1), About, Delete account. */}
      <SettingsBlock title={t("mobile.settings.section.help")}>
        <ListGroup className="rounded-md">
          <NavRow
            label={t("support.help.title")}
            description={`${t("support.help.contact")} · ${t("support.help.manageAccess")}`}
            href={{ pathname: "/help", params: { from: "/settings", entry: "settings" } }}
          />
        </ListGroup>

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
      </SettingsBlock>

      <PoweredBy />
    </Screen>
  );
}

function SettingsBlock({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View className="gap-4">
      <Heading className="px-1 text-xl">{title}</Heading>
      {children}
    </View>
  );
}

/** Row 15.25: only while the academy runs its referral programme (the server says). */
function InviteFriendRow() {
  const { t } = useI18n();
  if (!useMyReferral().data?.enabled) return null;
  return (
    <ListGroup className="rounded-md">
      <NavRow
        testID="settings.inviteFriend"
        label={t("mobile.referral.row")}
        description={t("mobile.referral.rowHint")}
        hint={t("mobile.referral.rowHint")}
        href="/invite-friend"
      />
    </ListGroup>
  );
}

function NavRow({
  label,
  description,
  hint,
  href,
  testID,
}: {
  label: string;
  description?: string;
  hint?: string;
  href: Href;
  testID?: string;
}) {
  return (
    <ListGroup.Item
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      onPress={() => router.push(href)}
    >
      <ListGroup.ItemContent>
        <ListGroup.ItemTitle className="font-body-semibold">{label}</ListGroup.ItemTitle>
        {description ? (
          <ListGroup.ItemDescription className="font-body">{description}</ListGroup.ItemDescription>
        ) : null}
      </ListGroup.ItemContent>
      <ListGroup.ItemSuffix />
    </ListGroup.Item>
  );
}
