import type { MySecurity } from "@academorix/api";
import { useMySecurity } from "@academorix/api/react";
import { isIdentityError } from "@academorix/identity";
import * as Haptics from "@/src/functions/haptics.function";
import { Button, FieldError } from "heroui-native";
import { router } from "expo-router";
import { Smartphone } from "lucide-react-native";
import { useState } from "react";
import { AccessibilityInfo, Linking, Text, View } from "react-native";
import QRCode from "react-native-qrcode-svg";

import { useToast } from "@/src/functions/toast.function";
import { toastSuccess } from "@/src/components/commerce/feedback";
import { BackupCodes } from "@/src/components/security/backup-codes";
import { RequirementNotice } from "@/src/components/security/requirement-notice";
import { SecurityRow } from "@/src/components/security/security-row";
import { CodeField } from "@/src/components/ui/code-field";
import { ExternalMark } from "@/src/components/ui/external-mark";
import { Notice } from "@/src/components/ui/notice";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { PasswordField } from "@/src/components/ui/password-field";
import { Pill } from "@/src/components/ui/pill";
import { Screen } from "@/src/components/ui/screen";
import { Eyebrow } from "@/src/components/ui/typography";
import { LTR_INPUT, useI18n } from "@/src/components/i18n/i18n";
import { identity } from "@/src/functions/identity.function";
import { useFactorsChanged } from "@/src/functions/security.function";

/*
 * Settings → Two-step verification (spec 044, 6.2 / 6.3; L.37). Turning it on: password → the
 * authenticator set-up (open the otpauth link in an authenticator on this phone, or scan the QR
 * from another device, or type the setup key) → the first 6-digit code → the backup codes, shown
 * once behind "I saved these codes". When it's on: new backup codes, or turn it off — both ask for
 * the password again. The status (on / off, codes left) is `GET /identity/me/security`.
 */

/** Codes and keys read left to right in every language, digits tabular. */
const CODE = { ...LTR_INPUT, fontVariant: ["tabular-nums" as const] };

/**
 * `GET /identity/me/security` will also say whether the account has a password (`hasPassword`: the
 * identity change is on console-revamp's branch and not in this branch yet). Until it lands the field
 * is absent, the check below is false and the screen shows its old buttons; it is typed here until the
 * shared `MySecurity` type carries it.
 */
type SecurityStatus = MySecurity & { hasPassword?: boolean };

type Flow =
  | { kind: "idle" }
  | { kind: "password"; action: "enable" | "disable" | "regenerate" }
  | { kind: "scan"; uri: string; secret: string; codes: readonly string[] }
  | { kind: "codes"; codes: readonly string[] };

export default function TwoFactorScreen() {
  const { t } = useI18n();
  const { toast } = useToast();
  const status = useMySecurity();
  const changed = useFactorsChanged();
  const on = status.data?.totp === true;
  // A status that failed or is still loading is not 'Off': it is unknown (item 106).
  const statusWord = status.data
    ? t(on ? "auth.security.on" : "auth.security.off")
    : t("mobile.security.status.unknown");
  // Two-step set-up and every change asks for the password: an account without one is sent to a
  // passkey or to setting a password first.
  const noPassword = (status.data as SecurityStatus | undefined)?.hasPassword === false;
  const [flow, setFlow] = useState<Flow>({ kind: "idle" });
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const reset = () => {
    setFlow({ kind: "idle" });
    setPassword("");
    setCode("");
    setError(null);
  };
  const fail = (message: string) => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    setError(message);
  };

  async function withPassword() {
    if (flow.kind !== "password" || !password) return;
    setBusy(true);
    setError(null);
    try {
      if (flow.action === "enable") {
        const r = await identity.enrollTwoFactor({ password });
        const secret = new URL(r.totpURI).searchParams.get("secret") ?? "";
        setFlow({ kind: "scan", uri: r.totpURI, secret, codes: r.backupCodes });
      } else if (flow.action === "disable") {
        await identity.disableTwoFactor({ password });
        toastSuccess(toast, t("auth.security.twoFactorOff"));
        reset();
        await changed();
      } else {
        setFlow({ kind: "codes", codes: await identity.regenerateBackupCodes({ password }) });
        await changed();
      }
      setPassword("");
    } catch (e) {
      fail(
        isIdentityError(e, "invalid_credentials")
          ? t("auth.security.wrongPassword")
          : t("auth.security.error"),
      );
    } finally {
      setBusy(false);
    }
  }

  async function activate() {
    if (flow.kind !== "scan") return;
    // The code field shows the error (icon, words, one haptic): no second haptic here.
    if (code.length !== 6) return setError(t("auth.twoFactor.empty"));
    setBusy(true);
    setError(null);
    try {
      await identity.confirmTwoFactor({ code });
      toastSuccess(toast, t("auth.security.twoFactorOn"));
      AccessibilityInfo.announceForAccessibility(t("auth.security.twoFactorOn"));
      setFlow({ kind: "codes", codes: flow.codes });
      setCode("");
      await changed();
    } catch {
      setError(t("auth.twoFactor.invalid"));
    } finally {
      setBusy(false);
    }
  }

  const left = status.data?.backupCodesRemaining;

  return (
    <Screen contentClassName="gap-6" onRefresh={flow.kind === "idle" ? () => changed() : undefined}>
      {flow.kind !== "codes" ? (
        <Text className="px-1 font-body text-base leading-6 text-muted">
          {t("auth.security.twoFactorBody")}
        </Text>
      ) : null}
      {flow.kind === "idle" ? <RequirementNotice /> : null}

      {flow.kind === "idle" ? (
        <View className="gap-4">
          <SecurityRow
            testID="twoFactor.status"
            icon={Smartphone}
            title={t("auth.security.twoFactor")}
            subtitle={
              on && left != null ? t("auth.security.backupLeft", { count: left }) : undefined
            }
            accessibilityLabel={`${t("auth.security.twoFactor")}, ${statusWord}`}
            trailing={<Pill label={statusWord} tone={on ? "success" : "neutral"} />}
          />
          {noPassword ? (
            <View className="gap-4" testID="twoFactor.noPassword">
              <Notice tone="warning" role="alert" liveRegion="polite">
                {t("mobile.security.noPassword.body")}
              </Notice>
              <Button
                size="lg"
                testID="twoFactor.addPasskey"
                accessibilityLabel={t("auth.security.addPasskey")}
                onPress={() => router.push("/security/add-passkey")}
              >
                <Button.Label className="font-body-semibold">
                  {t("auth.security.addPasskey")}
                </Button.Label>
              </Button>
              <Button
                size="lg"
                variant="secondary"
                testID="twoFactor.setPassword"
                accessibilityLabel={t("mobile.security.noPassword.setPassword")}
                onPress={() => router.push("/forgot-password")}
              >
                <Button.Label className="font-body-semibold">
                  {t("mobile.security.noPassword.setPassword")}
                </Button.Label>
              </Button>
            </View>
          ) : on ? (
            <>
              <Button
                size="lg"
                variant="secondary"
                testID="twoFactor.regenerate"
                accessibilityLabel={t("auth.security.regenerate")}
                onPress={() => setFlow({ kind: "password", action: "regenerate" })}
              >
                <Button.Label className="font-body-semibold">
                  {t("auth.security.regenerate")}
                </Button.Label>
              </Button>
              <Button
                size="lg"
                variant="ghost"
                testID="twoFactor.turnOff"
                accessibilityLabel={t("auth.security.turnOff")}
                onPress={() => setFlow({ kind: "password", action: "disable" })}
              >
                <Button.Label className="font-body-semibold">
                  {t("auth.security.turnOff")}
                </Button.Label>
              </Button>
            </>
          ) : (
            <Button
              size="lg"
              testID="twoFactor.turnOn"
              accessibilityLabel={t("auth.security.turnOn")}
              isDisabled={!status.data}
              onPress={() => setFlow({ kind: "password", action: "enable" })}
            >
              <Button.Label className="font-body-semibold">
                {t("auth.security.turnOn")}
              </Button.Label>
            </Button>
          )}
        </View>
      ) : flow.kind === "password" ? (
        <View className="gap-4">
          <Text className="px-1 font-body text-sm text-muted">
            {t("auth.security.confirmPasswordBody")}
          </Text>
          <PasswordField
            testID="twoFactor.password"
            label={t("auth.security.confirmPassword")}
            value={password}
            autoComplete="current-password"
            isInvalid={!!error}
            returnKeyType="go"
            onSubmitEditing={() => void withPassword()}
            onChangeText={(v) => {
              setPassword(v);
              setError(null);
            }}
          >
            {error ? <FieldError>{error}</FieldError> : null}
          </PasswordField>
          <Button
            size="lg"
            testID="twoFactor.continue"
            accessibilityLabel={t("auth.security.continue")}
            isDisabled={busy || !password}
            onPress={() => void withPassword()}
          >
            {busy ? <ButtonSpinner /> : null}
            <Button.Label className="font-body-semibold">
              {t("auth.security.continue")}
            </Button.Label>
          </Button>
          <Button
            size="lg"
            variant="ghost"
            testID="twoFactor.cancel"
            accessibilityLabel={t("auth.security.cancel")}
            onPress={reset}
          >
            <Button.Label className="font-body-semibold">{t("auth.security.cancel")}</Button.Label>
          </Button>
        </View>
      ) : flow.kind === "scan" ? (
        <View className="gap-5">
          <Text className="px-1 font-body text-sm leading-5 text-foreground">
            {t("mobile.security.setUpApp")}
          </Text>
          <Button
            size="lg"
            variant="secondary"
            testID="twoFactor.openAuthenticator"
            accessibilityLabel={t("auth.security.openAuthenticator")}
            onPress={() => void Linking.openURL(flow.uri)}
          >
            <Button.Label className="font-body-semibold">
              {t("auth.security.openAuthenticator")}
            </Button.Label>
            <ExternalMark />
          </Button>
          <View className="items-center gap-3">
            <View
              accessible
              accessibilityRole="image"
              accessibilityLabel={t("auth.security.qrAlt")}
              className="rounded-lg bg-white p-3"
            >
              <QRCode value={flow.uri} size={176} color="#000000" backgroundColor="#FFFFFF" />
            </View>
            <View className="items-center gap-1">
              <Eyebrow>{t("auth.security.setupKey")}</Eyebrow>
              <Text
                selectable
                testID="twoFactor.setupKey"
                style={CODE}
                className="text-center font-mono text-base tracking-widest text-foreground"
              >
                {flow.secret.replace(/(.{4})/g, "$1 ").trim()}
              </Text>
            </View>
          </View>
          <View className="gap-2">
            <Text className="font-body-semibold text-sm text-foreground">
              {t("auth.security.enterCode")}
            </Text>
            <CodeField
              calm
              testID="twoFactor.code"
              length={6}
              value={code}
              label={t("auth.security.enterCode")}
              status={error ? "error" : "idle"}
              errorMessage={error ?? undefined}
              disabled={busy}
              onChange={(v) => {
                setCode(v);
                setError(null);
              }}
            />
          </View>
          <Button
            size="lg"
            testID="twoFactor.activate"
            accessibilityLabel={t("auth.security.activate")}
            isDisabled={busy}
            onPress={() => void activate()}
          >
            {busy ? <ButtonSpinner /> : null}
            <Button.Label className="font-body-semibold">
              {t("auth.security.activate")}
            </Button.Label>
          </Button>
          <Button
            size="lg"
            variant="ghost"
            testID="twoFactor.cancel"
            accessibilityLabel={t("auth.security.cancel")}
            onPress={reset}
          >
            <Button.Label className="font-body-semibold">{t("auth.security.cancel")}</Button.Label>
          </Button>
        </View>
      ) : (
        <BackupCodes codes={flow.codes} onSaved={reset} />
      )}
    </Screen>
  );
}
