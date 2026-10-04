import { useDemoAccounts } from "@academorix/api/react";
import { isIdentityError } from "@academorix/identity";
import { Button, FieldError, Input, Label, ListGroup, Spinner, TextField } from "heroui-native";
import { ChevronRight } from "lucide-react-native";
import { router } from "expo-router";
import { useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from "react-native";

import { TipLine } from "@/components/auth/tip-line";
import { TwoFactorStep } from "@/components/auth/two-factor-step";
import { PoweredBy } from "@/components/appearance/branding";
import { Wordmark } from "@/components/brand/wordmark";
import { SpeedBar } from "@/components/brand/speed-bar";
import { Avatar } from "@/components/ui/avatar";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { Icon } from "@/components/ui/icon";
import { PasswordField } from "@/components/ui/password-field";
import { SafeAreaView } from "@/components/ui/styled";
import { Eyebrow } from "@/components/ui/typography";
import { PERSONAS } from "@/lib/persona";
import { useSession } from "@/lib/session";
import { LTR_INPUT, useT } from "@/lib/i18n";
import { verticalScrollProps } from "@/lib/scroll";

/**
 * Sign-in, through `@academorix/identity` (Better Auth, email + password), in the app's one-column
 * Auth Frame (spec 044, Requirement 2.3): the brand header, the Tip Line (it stops once the form
 * is touched), the form with the eye toggle, then — when the account has two-step verification
 * on — the code step. In local development the dev seed's accounts are listed below the form
 * (`useDemoAccounts` — the backend's local-only endpoint; empty everywhere else).
 */
export default function SignIn() {
  const { signIn } = useSession();
  const t = useT();
  const demo = useDemoAccounts();
  const demoAccounts = (demo.data ?? []).filter((a) => a.personas.length > 0);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);
  const [twoFactor, setTwoFactor] = useState(false);

  const go = async (address: string) => {
    setError(null);
    setPending(address);
    try {
      if ((await signIn(address, password)) === "two_factor") {
        setPassword("");
        setTwoFactor(true);
      }
    } catch (e) {
      setError(
        isIdentityError(e, "invalid_credentials")
          ? t("mobile.auth.error.credentials")
          : isIdentityError(e, "console_only")
            ? t("mobile.auth.error.consoleOnly")
            : t("mobile.auth.error.generic"),
      );
    } finally {
      setPending(null);
    }
  };

  if (twoFactor) return <TwoFactorStep onBack={() => setTwoFactor(false)} />;

  return (
    <SafeAreaView className="flex-1 bg-background">
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        className="flex-1"
      >
        <ScrollView
          {...verticalScrollProps()}
          contentContainerClassName="gap-8 px-5 pb-12 pt-4"
          keyboardShouldPersistTaps="handled"
        >
          <Hero />
          <TipLine stopped={touched} />

          <View className="gap-3">
            <TextField isInvalid={!!error}>
              <Label className="font-body-semibold">{t("mobile.auth.email")}</Label>
              <Input
                value={email}
                onFocus={() => setTouched(true)}
                onChangeText={setEmail}
                placeholder="you@example.com" // i18n-ignore: example address, not copy
                autoCapitalize="none"
                autoComplete="email"
                keyboardType="email-address"
                style={LTR_INPUT}
                returnKeyType="go"
                onSubmitEditing={() => email.trim() && void go(email)}
                className="font-body"
              />
              {error ? <FieldError>{error}</FieldError> : null}
            </TextField>
            <PasswordField
              label={t("mobile.auth.password")}
              value={password}
              onChangeText={(v) => {
                setTouched(true);
                setPassword(v);
              }}
              autoComplete="current-password"
              returnKeyType="go"
              onSubmitEditing={() => email.trim() && password && void go(email)}
            />
            {/* The reset link is emailed; it opens the console's reset page in the browser. */}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("mobile.forgotPassword.link")}
              accessibilityHint={t("mobile.forgotPassword.linkHint")}
              className="min-h-11 justify-center self-end"
              hitSlop={8}
              onPress={() =>
                router.push({
                  pathname: "/forgot-password",
                  params: email.trim() ? { email: email.trim() } : {},
                })
              }
            >
              <Text className="font-body-semibold text-sm text-link">
                {t("mobile.forgotPassword.link")}
              </Text>
            </Pressable>
            <Button
              size="lg"
              isDisabled={!email.trim() || !password || !!pending}
              onPress={() => void go(email)}
            >
              {pending === email ? (
                <ButtonSpinner />
              ) : (
                <Button.Label className="font-body-semibold">
                  {t("mobile.auth.continue")}
                </Button.Label>
              )}
            </Button>
          </View>

          {demoAccounts.length === 0 ? null : (
            <View className="gap-3">
              <Eyebrow>{t("mobile.auth.devSeed.title")}</Eyebrow>
              <ListGroup className="rounded-md">
                {demoAccounts.map((a) => {
                  const [first = "", last = ""] = a.name.split(" ");
                  return (
                    <ListGroup.Item
                      key={a.email}
                      disabled={!!pending}
                      accessibilityRole="button"
                      accessibilityLabel={t("mobile.auth.devSeed.useEmail", {
                        name: a.name,
                        personas: a.personas
                          .map((p) => t(PERSONAS[p].labelKey))
                          .reduce((acc, label) =>
                            t("mobile.auth.devSeed.and", { a: acc, b: label }),
                          ),
                      })}
                      onPress={() => {
                        setEmail(a.email);
                        setError(null);
                      }}
                    >
                      <ListGroup.ItemPrefix>
                        <Avatar firstName={first} lastName={last} seed={a.email} />
                      </ListGroup.ItemPrefix>
                      <ListGroup.ItemContent>
                        <ListGroup.ItemTitle className="font-body-semibold">
                          {a.name} · {a.personas.map((p) => t(PERSONAS[p].labelKey)).join(" + ")}
                        </ListGroup.ItemTitle>
                        <ListGroup.ItemDescription className="font-body">
                          {a.description}
                        </ListGroup.ItemDescription>
                      </ListGroup.ItemContent>
                      <ListGroup.ItemSuffix>
                        {pending === a.email ? (
                          <Spinner size="sm" />
                        ) : (
                          <Icon as={ChevronRight} mirror size={18} color="muted" />
                        )}
                      </ListGroup.ItemSuffix>
                    </ListGroup.Item>
                  );
                })}
              </ListGroup>
            </View>
          )}
          {/* Spec 043, 4.2 — the last academy's brand is active: the platform stays visible.
              INTEGRATION(044): the redesigned auth screens keep this mark. */}
          <PoweredBy />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

/**
 * Brand header: the wordmark, then the headline with the speed bar leading it on the
 * reading-start side — neutral ground, volt only in the marks. The illustration gave way to the
 * Tip Line (spec 044), which says what the app does instead.
 */
function Hero() {
  const t = useT();
  return (
    <View className="gap-5 pt-2">
      <Wordmark height={28} />
      <View className="flex-row gap-3">
        <SpeedBar width={10} height={60} className="mt-1" />
        <View className="flex-1 gap-2">
          <Text
            accessibilityRole="header"
            className="font-display text-4xl uppercase leading-9 text-foreground"
          >
            {t("mobile.auth.tagline")}
          </Text>
          <Text className="font-body text-base leading-6 text-muted">
            {t("mobile.auth.subtitle")}
          </Text>
        </View>
      </View>
    </View>
  );
}
