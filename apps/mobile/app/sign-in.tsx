import { useDemoAccounts } from "@academorix/api/react";
import { isIdentityError } from "@academorix/identity";
import { Button, FieldError, Input, Label, ListGroup, Spinner, TextField } from "heroui-native";
import { ChevronRight } from "lucide-react-native";
import { router } from "expo-router";
import { useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from "react-native";

import { PoweredBy } from "@/components/appearance/branding";
import { Wordmark } from "@/components/brand/wordmark";
import { Illustration } from "@/components/brand/illustration";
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
 * Sign-in, through `@academorix/identity` (Better Auth, email + password). In local development
 * the dev seed's accounts are listed below the form (`useDemoAccounts` — the backend's
 * local-only endpoint; empty everywhere else): tapping one fills in its email.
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

  const go = async (address: string) => {
    setError(null);
    setPending(address);
    try {
      await signIn(address, password);
    } catch (e) {
      setError(
        isIdentityError(e, "invalid_credentials")
          ? "That email and password don't match."
          : isIdentityError(e, "console_only")
            ? "This account uses the Academorix web dashboard."
            : "Something went wrong. Try again.",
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
          {...verticalScrollProps()}
          contentContainerClassName="gap-8 px-5 pb-12 pt-4"
          keyboardShouldPersistTaps="handled"
        >
          <Hero />

          <View className="gap-3">
            <TextField isInvalid={!!error}>
              <Label className="font-body-semibold">Email</Label>
              <Input
                value={email}
                onChangeText={setEmail}
                placeholder="you@example.com"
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
              label="Password"
              value={password}
              onChangeText={setPassword}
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
                <Button.Label className="font-body-semibold">Continue</Button.Label>
              )}
            </Button>
          </View>

          {demoAccounts.length === 0 ? null : (
            <View className="gap-3">
              <Eyebrow>Dev seed accounts · local development</Eyebrow>
              <ListGroup className="rounded-md">
                {demoAccounts.map((a) => {
                  const [first = "", last = ""] = a.name.split(" ");
                  return (
                    <ListGroup.Item
                      key={a.email}
                      disabled={!!pending}
                      accessibilityRole="button"
                      accessibilityLabel={`Use ${a.name}'s email, ${a.personas.map((p) => PERSONAS[p].label).join(" and ")}`}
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
 * Brand hero: the wordmark, the headline with the speed bar leading it on the reading-start
 * side, and the team-pennant spot illustration — neutral ground, volt only in the marks.
 */
function Hero() {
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
            Your academy,{"\n"}in your pocket
          </Text>
          <Text className="font-body text-base leading-6 text-muted">
            Sessions, squads, progress and payments — one app for coaches, families and athletes.
          </Text>
        </View>
      </View>
      <View className="items-center">
        <Illustration name="team-pennant" width={240} />
      </View>
    </View>
  );
}
