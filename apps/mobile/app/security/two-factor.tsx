import { useMySecurity } from "@academorix/api/react";
import { isIdentityError } from "@academorix/identity";
import * as Haptics from "@/lib/haptics";
import { Button, FieldError, Input, Label, TextField } from "heroui-native";
import { useState } from "react";
import { AccessibilityInfo, Linking, Share, Text, View } from "react-native";
import QRCode from "react-native-qrcode-svg";

import { useToast } from "@/lib/toast";
import { toastSuccess } from "@/components/commerce/feedback";
import { RequirementNotice } from "@/components/security/requirement-notice";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { PasswordField } from "@/components/ui/password-field";
import { Pill } from "@/components/ui/pill";
import { Screen } from "@/components/ui/screen";
import { Eyebrow, Title } from "@/components/ui/typography";
import { LTR_INPUT, useI18n } from "@/lib/i18n";
import { identity } from "@/lib/identity";
import { useFactorsChanged } from "@/lib/security";

/*
 * Settings → Two-step verification (spec 044, 6.2 / 6.3; L.37). Turning it on: password → the
 * authenticator set-up (open the otpauth link in an authenticator on this phone, or scan the QR
 * from another device, or type the setup key) → the first 6-digit code → the backup codes, shown
 * once behind "I saved these codes". When it's on: new backup codes, or turn it off — both ask for
 * the password again. The status (on / off, codes left) is `GET /identity/me/security`.
 */

/** Codes and keys read left to right in every language, digits tabular. */
const CODE = { ...LTR_INPUT, fontVariant: ["tabular-nums" as const] };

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
    if (code.length !== 6) return fail(t("auth.twoFactor.empty"));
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
      fail(t("auth.twoFactor.invalid"));
    } finally {
      setBusy(false);
    }
  }

  const left = status.data?.backupCodesRemaining;

  return (
    <Screen contentClassName="gap-6" onRefresh={flow.kind === "idle" ? () => changed() : undefined}>
      <Text className="px-1 font-body text-base leading-6 text-muted">
        {t("auth.security.twoFactorBody")}
      </Text>
      <RequirementNotice />

      {flow.kind === "idle" ? (
        <View className="gap-4">
          <View className="flex-row flex-wrap items-center gap-2 px-1">
            <Pill
              label={t(on ? "auth.security.on" : "auth.security.off")}
              tone={on ? "success" : "neutral"}
            />
            {on && left != null ? (
              <Text className="font-body text-sm text-muted">
                {t("auth.security.backupLeft", { count: left })}
              </Text>
            ) : null}
          </View>
          {on ? (
            <>
              <Button
                size="lg"
                variant="secondary"
                onPress={() => setFlow({ kind: "password", action: "regenerate" })}
              >
                <Button.Label className="font-body-semibold">
                  {t("auth.security.regenerate")}
                </Button.Label>
              </Button>
              <Button
                size="lg"
                variant="ghost"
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
          <Button size="lg" isDisabled={busy || !password} onPress={() => void withPassword()}>
            {busy ? <ButtonSpinner /> : null}
            <Button.Label className="font-body-semibold">
              {t("auth.security.continue")}
            </Button.Label>
          </Button>
          <Button size="lg" variant="ghost" onPress={reset}>
            <Button.Label className="font-body-semibold">{t("auth.security.cancel")}</Button.Label>
          </Button>
        </View>
      ) : flow.kind === "scan" ? (
        <View className="gap-5">
          <Text className="px-1 font-body text-sm leading-5 text-foreground">
            {t("mobile.security.setUpApp")}
          </Text>
          <Button size="lg" variant="secondary" onPress={() => void Linking.openURL(flow.uri)}>
            <Button.Label className="font-body-semibold">
              {t("auth.security.openAuthenticator")}
            </Button.Label>
          </Button>
          <View className="items-center gap-3">
            <View
              accessible
              accessibilityRole="image"
              accessibilityLabel={t("auth.security.qrAlt")}
              className="rounded-md bg-white p-3"
            >
              <QRCode value={flow.uri} size={176} color="#000000" backgroundColor="#FFFFFF" />
            </View>
            <View className="items-center gap-1">
              <Eyebrow>{t("auth.security.setupKey")}</Eyebrow>
              <Text
                selectable
                style={CODE}
                className="text-center font-body-semibold text-base tracking-widest text-foreground"
              >
                {flow.secret.replace(/(.{4})/g, "$1 ").trim()}
              </Text>
            </View>
          </View>
          <TextField isInvalid={!!error}>
            <Label className="font-body-semibold">{t("auth.security.enterCode")}</Label>
            <Input
              value={code}
              autoComplete="one-time-code"
              textContentType="oneTimeCode"
              keyboardType="number-pad"
              maxLength={6}
              style={LTR_INPUT}
              className="font-body text-lg tracking-widest"
              returnKeyType="go"
              onSubmitEditing={() => void activate()}
              onChangeText={(v) => {
                setCode(v.replace(/\D/g, "").slice(0, 6));
                setError(null);
              }}
            />
            {error ? <FieldError>{error}</FieldError> : null}
          </TextField>
          <Button size="lg" isDisabled={busy} onPress={() => void activate()}>
            {busy ? <ButtonSpinner /> : null}
            <Button.Label className="font-body-semibold">
              {t("auth.security.activate")}
            </Button.Label>
          </Button>
          <Button size="lg" variant="ghost" onPress={reset}>
            <Button.Label className="font-body-semibold">{t("auth.security.cancel")}</Button.Label>
          </Button>
        </View>
      ) : (
        <View className="gap-4">
          <Title>{t("auth.security.backupTitle")}</Title>
          <Text className="font-body text-sm leading-5 text-muted">
            {t("auth.security.backupBody")}
          </Text>
          <View
            accessible
            accessibilityLabel={flow.codes.join(", ")}
            className="flex-row flex-wrap gap-2 rounded-md bg-surface-secondary p-4"
          >
            {flow.codes.map((c) => (
              <Text
                key={c}
                selectable
                style={CODE}
                className="w-[46%] font-body-semibold text-base tracking-widest text-foreground"
              >
                {c}
              </Text>
            ))}
          </View>
          <Button
            size="lg"
            variant="secondary"
            onPress={() => void Share.share({ message: flow.codes.join("\n") })}
          >
            <Button.Label className="font-body-semibold">
              {t("mobile.security.shareCodes")}
            </Button.Label>
          </Button>
          <Button size="lg" onPress={reset}>
            <Button.Label className="font-body-semibold">{t("auth.security.saved")}</Button.Label>
          </Button>
        </View>
      )}
    </Screen>
  );
}
