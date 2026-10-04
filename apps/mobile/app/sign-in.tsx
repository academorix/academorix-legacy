import { useDemoAccounts } from "@academorix/api/react";
import { isIdentityError } from "@academorix/identity";
import { Button, FieldError, Input, Label, ListGroup, Spinner, TextField } from "heroui-native";
import { ChevronRight } from "lucide-react-native";
import { useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, Text, View } from "react-native";

import { Wordmark } from "@/components/brand/wordmark";
import { Illustration } from "@/components/brand/illustration";
import { SpeedBar } from "@/components/brand/speed-bar";
import { Avatar } from "@/components/ui/avatar";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { Icon } from "@/components/ui/icon";
import { SafeAreaView } from "@/components/ui/styled";
import { Eyebrow } from "@/components/ui/typography";
import { PERSONAS } from "@/lib/persona";
import { identityIsLive } from "@/lib/identity";
import { useSession } from "@/lib/session";
import { useI18n } from "@/lib/i18n";

/**
 * Sign-in, through `@academorix/identity`. The fixture adapter signs in by email only
 * (`signInDemo`); the Better Auth adapter adds magic link / passkey here without changing the
 * rest of the app.
 */
export default function SignIn() {
  const { signIn } = useSession();
  const demo = useDemoAccounts();
  const { t } = useI18n();
  const [email, setEmail] = useState("");
  // Live backend (EXPO_PUBLIC_API_MODE=http): email + password; fixtures sign in by email.
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const go = async (address: string) => {
    setError(null);
    setPending(address);
    try {
      await signIn(address, identityIsLive ? password : undefined);
    } catch (e) {
      setError(
        isIdentityError(e, "invalid_credentials")
          ? identityIsLive
            ? t("mobile.signin.error.invalidCredentialsLive")
            : t("mobile.signin.error.invalidCredentialsFixture")
          : isIdentityError(e, "console_only")
            ? t("mobile.signin.error.consoleOnly")
            : t("mobile.signin.error.unknown"),
      );
    } finally {
      setPending(null);
    }
  };

  return (
    <SafeAreaView className="flex-1 bg-background">
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        className="flex-1"
      >
        <ScrollView
          contentContainerClassName="gap-8 px-5 pb-12 pt-4"
          keyboardShouldPersistTaps="handled"
        >
          <Hero />

          <View className="gap-3">
            <TextField isInvalid={!!error}>
              <Label className="font-body-semibold">{t("mobile.signin.email")}</Label>
              <Input
                value={email}
                onChangeText={setEmail}
                placeholder={t("mobile.signin.placeholder.email")}
                autoCapitalize="none"
                autoComplete="email"
                keyboardType="email-address"
                returnKeyType="go"
                onSubmitEditing={() => email.trim() && void go(email)}
                className="font-body"
              />
              {error ? <FieldError>{error}</FieldError> : null}
            </TextField>
            {identityIsLive ? (
              <TextField>
                <Label className="font-body-semibold">{t("mobile.signin.password")}</Label>
                <Input
                  value={password}
                  onChangeText={setPassword}
                  secureTextEntry
                  autoCapitalize="none"
                  autoComplete="current-password"
                  returnKeyType="go"
                  onSubmitEditing={() => email.trim() && void go(email)}
                  className="font-body"
                />
              </TextField>
            ) : null}
            <Button
              size="lg"
              isDisabled={!email.trim() || !!pending}
              onPress={() => void go(email)}
            >
              {pending === email ? (
                <ButtonSpinner />
              ) : (
                <Button.Label className="font-body-semibold">
                  {t("mobile.signin.continue")}
                </Button.Label>
              )}
            </Button>
          </View>

          <View className="gap-3">
            <Eyebrow>{t("mobile.signin.demoAccounts")}</Eyebrow>
            <ListGroup className="rounded-md">
              {(demo.data ?? [])
                .filter((a) => a.personas.length > 0)
                .map((a) => {
                  const [first = "", last = ""] = a.name.split(" ");
                  return (
                    <ListGroup.Item
                      key={a.email}
                      disabled={!!pending}
                      accessibilityRole="button"
                      accessibilityLabel={`Sign in as ${a.name}, ${a.personas.map((p) => PERSONAS[p].label).join(" and ")}`}
                      onPress={() => void go(a.email)}
                    >
                      <ListGroup.ItemPrefix>
                        <Avatar firstName={first} lastName={last} seed={a.email} />
                      </ListGroup.ItemPrefix>
                      <ListGroup.ItemContent>
                        <ListGroup.ItemTitle className="font-body-semibold">
                          {a.name} · {a.personas.map((p) => PERSONAS[p].label).join(" + ")}
                        </ListGroup.ItemTitle>
                        <ListGroup.ItemDescription className="font-body">
                          {a.description}
                        </ListGroup.ItemDescription>
                      </ListGroup.ItemContent>
                      <ListGroup.ItemSuffix>
                        {pending === a.email ? (
                          <Spinner size="sm" />
                        ) : (
                          <Icon as={ChevronRight} size={18} color="muted" />
                        )}
                      </ListGroup.ItemSuffix>
                    </ListGroup.Item>
                  );
                })}
            </ListGroup>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

/**
 * Brand hero: the wordmark, the headline with the speed bar leading it on the reading-start
 * side, and the team-pennant spot illustration — neutral ground, volt only in the marks.
 */
function Hero() {
  const { t } = useI18n();
  return (
    <View className="gap-6 rounded-md border border-border bg-surface p-6">
      <Wordmark height={28} />
      <View className="flex-row gap-3">
        <SpeedBar width={10} height={72} className="mt-1" />
        <View className="flex-1 gap-2">
          <Text
            accessibilityRole="header"
            className="font-display text-4xl uppercase leading-9 text-foreground"
          >
            {t("mobile.signin.hero.title")}
          </Text>
          <Text className="font-body text-base leading-6 text-muted">
            {t("mobile.signin.hero.description")}
          </Text>
        </View>
      </View>
      <View className="items-center">
        <Illustration name="team-pennant" width={240} />
      </View>
    </View>
  );
}
