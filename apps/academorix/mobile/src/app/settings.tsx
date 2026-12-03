import {
  useAssistantAvailability,
  useConsentCenter,
  useMyQuoteAsks,
  useMyReferral,
  useMySecurity,
  useFamilyConsentStatus,
} from "@academorix/api/react";
import {
  DATA_REGION_HELP_URL,
  dataRegion,
  dataRegionHosting,
  dataRegionName,
} from "@academorix/domain";
import { useTenant } from "@academorix/tenancy";
import * as WebBrowser from "expo-web-browser";
import { useQueryClient } from "@tanstack/react-query";
import Constants from "expo-constants";
import type { Href } from "expo-router";
import * as Haptics from "@/src/functions/haptics.function";
import { ListGroup } from "heroui-native";
import { MapPin } from "lucide-react-native";
import type { ReactNode } from "react";
import { Platform, Text, View } from "react-native";

import {
  selfConsentReadable,
  showAiConsentRow,
} from "@/src/components/settings/ai-consent-row-model";
import { CommunitySoundsRow } from "@/src/components/settings/community-sounds-row";
import { DataExportRow } from "@/src/components/settings/data-export-row";
import { SharedDeskSettings } from "@/src/components/settings/shared-desk-settings";
import { ToursSettings } from "@/src/components/settings/tours-settings";
import { USER_SETTING_GROUPS, UserSettings } from "@/src/components/settings/user-settings";
import { LanguageSwitcher } from "@/src/components/ui/language-switcher";
import { PersonalSetupRow } from "@/src/components/onboarding/onboarding-cards";
import { ExternalMark } from "@/src/components/ui/external-mark";
import { Icon } from "@/src/components/ui/icon";
import { NavRow as ListNavRow } from "@/src/components/ui/nav-row";
import { Rise } from "@/src/components/ui/rise";
import { Screen } from "@/src/components/ui/screen";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { SegmentedControl } from "@/src/components/ui/segmented-control";
import { Eyebrow, Heading } from "@/src/components/ui/typography";
import { SwitchRow } from "@/src/components/ui/switch-row";
import { AppearanceEditor } from "@/src/components/appearance/appearance-editor";
import { AppIconPicker } from "@/src/components/appearance/app-icon-picker";
import { BrandingReadOnly, PoweredBy } from "@/src/components/appearance/branding";
import { useSession } from "@/src/components/session/session";
import { biometricGate } from "@/src/functions/identity.function";
import {
  biometricName,
  setBiometricPref,
  useBiometrics,
} from "@/src/components/biometrics/biometrics";
import { useDigitsPreference, useI18n } from "@/src/components/i18n/i18n";
import { useRouteOn } from "@/src/functions/modules.function";
import {
  PERSONA_SECTION_TITLE,
  groupsInSection,
  type SettingsSection,
} from "@/src/functions/settings-ia.function";
import { staffLockRequired } from "@/src/functions/staff.function";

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
  const { t, locale } = useI18n();
  // ADR 0046: the academy's home data region, read-only, in the reader's locale.
  const regionId = useTenant().tenant?.dataRegion;
  const regionEntry = regionId ? dataRegion(regionId) : undefined;
  // ACA-2125: where the data is hosted today (DPA §8), not the region's name.
  const hosting = regionEntry ? dataRegionHosting(regionEntry, locale) : null;
  const region = hosting ? hosting.name : regionEntry ? dataRegionName(regionEntry, locale) : null;
  const { digits, setDigits } = useDigitsPreference();
  const lockRequired = staffLockRequired(persona);
  const version = Constants.expoConfig?.version ?? "—";
  const build =
    Platform.OS === "ios"
      ? Constants.expoConfig?.ios?.buildNumber
      : Constants.expoConfig?.android?.versionCode?.toString();
  const factors = useMySecurity().data;
  const { prefs, kind } = useBiometrics();
  const faceId = biometricName(kind, t);
  const canUseBiometrics = kind !== null && kind !== "none";
  const idsOn = useRouteOn("/academorix-id") && persona === "family";
  const calendarOn = useRouteOn("/calendar-subscribe");
  const privateOn = useRouteOn("/private-sessions");
  const paymentMethodsOn = useRouteOn("/payment-methods") && payer;
  const groups = (s: SettingsSection) => groupsInSection(USER_SETTING_GROUPS, s, persona);
  // An adult athlete decides their own Academorix AI consent (C9); never offered under 18 (C10),
  // and only while the server asks about AI for this academy (its own AI switch, ACA-2588).
  const selfAthleteId = persona === "athlete" ? (me?.athleteId ?? null) : null;
  const aiAvailability = useAssistantAvailability(!!selfAthleteId).data;
  const ownConsents = useConsentCenter(
    selfConsentReadable(selfAthleteId, aiAvailability) ? selfAthleteId : null,
  ).data;
  const aiConsentRow = showAiConsentRow({
    selfAthleteId,
    availability: aiAvailability,
    visibleKinds: ownConsents?.visibleKinds,
  });
  // R6 (CTO ruling, 28 Nov): from 18 the athlete decides every consent; the row says when the
  // server marks one they have not answered themself yet (their guardian's answer stands until
  // then).
  const consentsToAnswer =
    ownConsents?.viewer === "self" &&
    ownConsents.visibleKinds.some((k) => ownConsents.current[k].adultToAnswer === true);
  const personaGroups = groups("persona");
  // Board QuotePermission: a guardian the academy asked to quote sees their answers here.
  const quoteAsks = useMyQuoteAsks(persona === "family").data?.asks.length ?? 0;
  // First-use family consent (owner decision 27 Nov 2026): shown to a parent or guardian here
  // (the server's `not_needed` hides it), with the version given and a way to withdraw.
  const familyConsent = useFamilyConsentStatus().data;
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
      <ToneGlow testID="settings.glow" height={260} />
      {/* 1. Account: personal setup, Academorix ID, sign-in and security, linked academies. */}
      <SettingsBlock index={0} title={t("mobile.settings.section.account")}>
        {/* Spec 045: finish the personal setup; the security reminder. */}
        <PersonalSetupRow />
        <View className="gap-3">
          <Eyebrow className="px-1">{t("mobile.settings.signIn")}</Eyebrow>
          <ListGroup className="rounded-md">
            {/* Spec 044: the account's sign-in factors and devices, one door (`/security`). */}
            <NavRow
              testID="settings.security"
              label={t("auth.security.link")}
              description={
                factors
                  ? `${t("mobile.settings.passkeyCount", { count: factors.passkeys })} · ${t(
                      factors.totp ? "auth.security.twoFactorOn" : "auth.security.twoFactorOff",
                    )}`
                  : undefined
              }
              href="/security"
            />
            <SwitchRow
              title={t("mobile.settings.unlockWith", { method: faceId })}
              description={
                lockRequired
                  ? t("mobile.settings.unlockRequiredStaff")
                  : canUseBiometrics
                    ? t("mobile.settings.unlockDescription")
                    : t("mobile.settings.unlockUnavailable")
              }
              switchTestID="settings.biometricUnlock"
              disabled={lockRequired || !canUseBiometrics || !prefs}
              selected={lockRequired || !!prefs?.unlock}
              onSelectedChange={(on) => void toggleBiometric("unlock", on)}
              accessibilityLabel={t("mobile.settings.unlockWith", { method: faceId })}
            />
            <SwitchRow
              title={t("mobile.settings.confirmPaymentsWith", { method: faceId })}
              description={t("mobile.settings.confirmPaymentsDescription")}
              disabled={!canUseBiometrics || !prefs}
              selected={canUseBiometrics && !!prefs?.payments}
              onSelectedChange={(on) => void toggleBiometric("payments", on)}
              accessibilityLabel={t("mobile.settings.confirmPaymentsWith", { method: faceId })}
            />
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
                {/* Where the data is hosted: the map pin, then the place in words (ui.md "Flags",
                    ACA-2872 r2). The pin is decorative (the row is read out by its label) and
                    not mirrored; never a flag, the globe or the database icon. */}
                <View className="flex-row items-start gap-1.5">
                  <View className="pt-0.5">
                    <Icon as={MapPin} size={14} color="muted" />
                  </View>
                  <ListGroup.ItemDescription className="flex-1 font-body">
                    {region}
                  </ListGroup.ItemDescription>
                </View>
              </ListGroup.ItemContent>
              {/* The help page opens outside the app: it carries the external mark. */}
              <ListGroup.ItemSuffix>
                <ExternalMark />
              </ListGroup.ItemSuffix>
            </ListGroup.Item>
          ) : null}
        </ListGroup>
      </SettingsBlock>

      {/* 2. Appearance — spec 043: mode, colour preset and text size; the app icon. */}
      <SettingsBlock index={1} title={t("mobile.settings.appearance")}>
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
      <SettingsBlock index={2} title={t("mobile.settings.section.language")}>
        <UserSettings
          groups={groups("language")}
          fallback={
            <>
              <View className="gap-3">
                <LanguageSwitcher testID="settings.language" />
              </View>

              <View className="gap-3">
                <Eyebrow className="px-1">{t("mobile.settings.digits")}</Eyebrow>
                {/* Western by default; Arabic-Indic pending the owner's confirmation. */}
                <SegmentedControl
                  label={t("mobile.settings.digits")}
                  selectedKey={digits}
                  onSelectionChange={(v) => setDigits(v === "arab" ? "arab" : "latn")}
                  items={(["latn", "arab"] as const).map((v) => ({
                    id: v,
                    label: t(`common.digits.${v}`),
                  }))}
                />
                <Text className="px-1 font-body text-sm text-muted">{t("common.digits.hint")}</Text>
              </View>
            </>
          }
        />
      </SettingsBlock>

      {/* 4. Notifications: the spec 057 V.23 keys live on the notifications page. */}
      <SettingsBlock index={3} title={t("mobile.settings.notifications")}>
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
          index={4}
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
      <SettingsBlock index={5} title={t("mobile.settings.section.privacy")}>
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
          {familyConsent && familyConsent.state !== "not_needed" ? (
            <NavRow
              testID="settings.familyConsent"
              label={t("familyConsent.settings.row")}
              labelKey="familyConsent.settings.row"
              description={
                familyConsent.given && familyConsent.state === "given"
                  ? t("familyConsent.settings.rowGiven", { version: familyConsent.given.version })
                  : t("familyConsent.settings.rowNeeded")
              }
              descriptionKey={
                familyConsent.given && familyConsent.state === "given"
                  ? "familyConsent.settings.rowGiven"
                  : "familyConsent.settings.rowNeeded"
              }
              href="/family-consent"
            />
          ) : null}
          {aiConsentRow && selfAthleteId ? (
            <NavRow
              testID="settings.ownConsents"
              label={t("mobile.settings.ownConsents")}
              description={
                consentsToAnswer
                  ? t("mobile.settings.ownConsentsToAnswer")
                  : t("mobile.settings.ownConsentsDescription")
              }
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
        <SettingsBlock index={6} title={t("mobile.settings.section.connected")}>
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
      <SettingsBlock index={7} title={t("mobile.settings.section.help")}>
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
          <ListNavRow
            testID="settings.deleteAccount"
            title={t("accountDeletion.deleteButton")}
            titleClassName="text-destructive"
            chevron="heroui"
            href="/account-deletion"
          />
        </ListGroup>
      </SettingsBlock>

      <PoweredBy />
    </Screen>
  );
}

function SettingsBlock({
  title,
  index,
  children,
}: {
  title: string;
  /** Position in the screen's arrival order (`Rise`). */
  index: number;
  children: ReactNode;
}) {
  return (
    <Rise index={index} className="gap-4">
      <Heading className="px-1 text-xl">{title}</Heading>
      {children}
    </Rise>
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

/** A settings row that opens a screen: the kit's `NavRow` with the list's own chevron. */
function NavRow({
  label,
  labelKey,
  description,
  descriptionKey,
  hint,
  href,
  testID,
}: {
  label: string;
  /** ACA-3020: the keys the words came from, so a legal row is drawn marked in the approved English. */
  labelKey?: string;
  description?: string;
  descriptionKey?: string;
  hint?: string;
  href: Href;
  testID?: string;
}) {
  return (
    <ListNavRow
      testID={testID}
      title={label}
      {...(labelKey ? { titleKey: labelKey } : {})}
      description={description}
      {...(descriptionKey ? { descriptionKey } : {})}
      accessibilityLabel={label}
      accessibilityHint={hint}
      chevron="heroui"
      href={href}
    />
  );
}
