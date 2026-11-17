import { avatarRoleForAny } from "@academorix/domain";
import { useDemoAccounts } from "@academorix/api/react";
import type { LookupResult } from "@academorix/identity";
import { LOGO_TILE, logoForMode, ownLogos } from "@academorix/theming";
import * as Haptics from "@/lib/haptics";
import { Image } from "expo-image";
import { router, useLocalSearchParams } from "expo-router";
import { Button, FieldError, Input, Label, ListGroup, Spinner, TextField } from "heroui-native";
import { ChevronLeft, ChevronRight, KeyRound, Mail } from "lucide-react-native";
import { useEffect, useState } from "react";
import { AccessibilityInfo, Text, View } from "react-native";

import { Illustration } from "@/components/brand/illustration";
import { AuthFrame, useAuthLayout } from "@/components/auth/auth-frame";
import { AuthOfflineNotice } from "@/components/auth/offline-notice";
import { SocialButtons } from "@/components/auth/social-buttons";
import { TipLine } from "@/components/auth/tip-line";
import { TwoFactorStep } from "@/components/auth/two-factor-step";
import { PoweredBy } from "@/components/appearance/branding";
import { Wordmark } from "@/components/brand/wordmark";
import { SpeedBar } from "@/components/brand/speed-bar";
import { Avatar } from "@/components/ui/avatar";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { Icon } from "@/components/ui/icon";
import { PasswordField } from "@/components/ui/password-field";
import { PressableScale } from "@/components/ui/press";
import { Rise } from "@/components/ui/rise";
import { Eyebrow } from "@/components/ui/typography";
import { academyLogoFor, academyLogoTile } from "@/lib/academy-address";
import { useAcademyHint } from "@/components/auth/academy-hint";
import { authErrorKey, looksLikeEmail, type AuthMethodTried } from "@/lib/auth-errors";
import { identity } from "@/lib/identity";
import { LTR_INPUT, useT } from "@/lib/i18n";
import { APP_CALLBACK, MAGIC_LINK_CALLBACK } from "@/lib/magic-link";
import { passkeysSupported } from "@/lib/passkey";
import { PERSONAS } from "@/lib/persona";
import { useSession } from "@/lib/session";
import type { SocialToken } from "@/lib/social-sign-in";
import { useAppTheme } from "@/lib/theme-runtime";

/**
 * Sign-in, email first (spec 044 + the 1.0 auth rebuild), in the app's Auth Frame:
 *
 *   email    the address (iOS Password AutoFill reads `username`), "Sign in with a passkey"
 *            (discoverable — no address needed) and Continue with Apple / Google;
 *   methods  what the server offers for the address — password, an emailed link, a passkey.
 *            Identity's lookup answers the same for every address, so nothing here says whether
 *            an account exists; a wrong password and an unknown address read the same too;
 *   sent     "check your inbox": the link opens this app (universal link) and signs it in;
 *   code     the two-step code, when the account has it on.
 *
 * Errors come from the server's codes, worded from the catalog, under the field; haptics mark
 * success and failure. In local development the dev seed's accounts are listed under the form.
 *
 * The look (mobile revamp B2, `MobileArrivalSignIn` frames 7, 8 and 16): the accent tone pool behind
 * the top (in `AuthFrame`), the header, the tip and the form arriving in order once (`Rise`), the
 * offline notice while there is no connection, the errors under the field as before. Only the
 * presentation changed: what each step sends, and when, is exactly as it was.
 */
type Step = "email" | "methods" | "sent";

export default function SignIn() {
  const { signIn, signInWith } = useSession();
  const t = useT();
  const params = useLocalSearchParams<{ academy?: string; email?: string; error?: string }>();
  // "Find my academy" hands over the slug it resolved; the server re-resolves it (a hint only).
  const found = useAcademyHint(params.academy).academy;
  const { output } = useAppTheme();
  const demo = useDemoAccounts();
  const demoAccounts = (demo.data ?? []).filter((a) => a.personas.length > 0);
  const [step, setStep] = useState<Step>("email");
  const [email, setEmail] = useState(params.email ?? "");
  const [password, setPassword] = useState("");
  const [lookup, setLookup] = useState<LookupResult | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(
    params.error === "link_expired" ? t("mobile.auth.error.linkExpired") : null,
  );
  const [touched, setTouched] = useState(false);
  const [twoFactor, setTwoFactor] = useState(false);
  const { split } = useAuthLayout();
  const passkeys = passkeysSupported();

  // Errors are announced as they appear (the field also turns invalid).
  useEffect(() => {
    if (error) AccessibilityInfo.announceForAccessibility(error);
  }, [error]);

  const fail = (e: unknown, method: AuthMethodTried) => {
    const key = authErrorKey(e, method);
    if (!key) return;
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    setError(t(key));
  };

  /** Runs one sign-in step; the session swaps the stack to the signed-in app on success. */
  const attempt = async (
    id: string,
    method: AuthMethodTried,
    run: () => Promise<"signed_in" | "two_factor">,
  ) => {
    setError(null);
    setPending(id);
    try {
      const r = await run();
      if (r === "two_factor") {
        setPassword("");
        setTwoFactor(true);
      } else void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (e) {
      fail(e, method);
    } finally {
      setPending(null);
    }
  };

  const toMethods = async (address = email) => {
    const value = address.trim();
    if (!looksLikeEmail(value)) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      return setError(t("mobile.auth.error.email"));
    }
    setError(null);
    setPending("lookup");
    try {
      setLookup(await identity.lookup(value));
      setEmail(value);
      setStep("methods");
      void Haptics.selectionAsync();
    } catch (e) {
      fail(e, "lookup");
    } finally {
      setPending(null);
    }
  };

  const sendLink = async () => {
    setError(null);
    setPending("magic");
    try {
      await identity.requestMagicLink({ email: email.trim(), callbackURL: MAGIC_LINK_CALLBACK });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setStep("sent");
    } catch (e) {
      fail(e, "magic_link");
    } finally {
      setPending(null);
    }
  };

  const passkey = () =>
    attempt("passkey", "passkey", () => signInWith("passkey", () => identity.signInPasskey()));

  const social = (token: SocialToken) =>
    attempt(token.provider, "social", () =>
      signInWith("social", () =>
        identity.signInSocial({
          provider: token.provider,
          callbackURL: APP_CALLBACK,
          idToken: token.idToken,
        }),
      ),
    );

  if (twoFactor) return <TwoFactorStep onBack={() => setTwoFactor(false)} />;

  const methods = lookup?.methods ?? [];
  const workspace = lookup?.workspaces.length === 1 ? lookup.workspaces[0] : null;

  return (
    <AuthFrame held={touched}>
      <Rise index={0}>
        <Hero
          academyLogo={workspace ? workspace.logoUrl : academyLogoFor(found, output.mode)}
          academyLogoTile={workspace ? null : academyLogoTile(found, output.mode)}
          academyName={workspace?.name ?? found?.name ?? null}
        />
      </Rise>
      <AuthOfflineNotice />
      {split || step !== "email" ? null : (
        <Rise index={1}>
          <TipLine stopped={touched} />
        </Rise>
      )}

      {step === "email" ? (
        <Rise key="email" index={2} className="gap-3" testID="signIn.screen">
          <TextField isInvalid={!!error}>
            <Label className="font-body-semibold">{t("mobile.auth.email")}</Label>
            <Input
              testID="signIn.email"
              value={email}
              onFocus={() => setTouched(true)}
              onChangeText={(v) => {
                setError(null);
                setEmail(v);
              }}
              placeholder="you@example.com" // i18n-ignore: example address, not copy
              autoCapitalize="none"
              autoCorrect={false}
              // `username` lets iOS offer the saved Academorix login (webcredentials domain).
              autoComplete="username"
              textContentType="username"
              keyboardType="email-address"
              style={LTR_INPUT}
              returnKeyType="next"
              onSubmitEditing={() => void toMethods()}
              className="font-body"
            />
            {error ? <FieldError>{error}</FieldError> : null}
          </TextField>
          <Button
            testID="signIn.continue"
            size="lg"
            isDisabled={!email.trim() || !!pending}
            onPress={() => void toMethods()}
          >
            {pending === "lookup" ? (
              <ButtonSpinner />
            ) : (
              <Button.Label className="font-body-semibold">
                {t("mobile.auth.continue")}
              </Button.Label>
            )}
          </Button>
          {passkeys ? (
            <Button
              testID="signIn.passkey"
              size="lg"
              variant="secondary"
              isDisabled={!!pending}
              onPress={() => void passkey()}
            >
              {pending === "passkey" ? <ButtonSpinner /> : <Icon as={KeyRound} size={18} />}
              <Button.Label className="font-body-semibold">{t("mobile.auth.passkey")}</Button.Label>
            </Button>
          ) : null}
          <Button
            testID="signIn.phone"
            size="lg"
            variant="secondary"
            isDisabled={!!pending}
            onPress={() => router.push("/phone-sign-in")}
          >
            <Button.Label className="font-body-semibold">
              {t("mobile.auth.phone.button")}
            </Button.Label>
          </Button>
          <OrRule />
          <SocialButtons disabled={!!pending} onToken={social} onError={(e) => fail(e, "social")} />
        </Rise>
      ) : step === "methods" ? (
        <Rise key="methods" index={0} className="gap-3" testID="signIn.methods">
          <EmailChip email={email} onChange={() => setStep("email")} />
          {methods.includes("password") ? (
            <>
              <PasswordField
                testID="signIn.password"
                label={t("mobile.auth.password")}
                value={password}
                isInvalid={!!error}
                onChangeText={(v) => {
                  setTouched(true);
                  setError(null);
                  setPassword(v);
                }}
                autoComplete="current-password"
                returnKeyType="go"
                onSubmitEditing={() =>
                  password && void attempt("password", "password", () => signIn(email, password))
                }
              >
                {error ? <FieldError>{error}</FieldError> : null}
              </PasswordField>
              {/* The reset link is emailed; it opens the console's reset page in the browser. */}
              <PressableScale
                testID="signIn.forgotPassword"
                accessibilityRole="button"
                accessibilityLabel={t("mobile.forgotPassword.link")}
                accessibilityHint={t("mobile.forgotPassword.linkHint")}
                className="min-h-11 justify-center self-end"
                hitSlop={8}
                onPress={() =>
                  router.push({ pathname: "/forgot-password", params: { email: email.trim() } })
                }
              >
                <Text className="font-body-semibold text-sm text-link">
                  {t("mobile.forgotPassword.link")}
                </Text>
              </PressableScale>
              <Button
                testID="signIn.submit"
                size="lg"
                isDisabled={!password || !!pending}
                onPress={() => void attempt("password", "password", () => signIn(email, password))}
              >
                {pending === "password" ? (
                  <ButtonSpinner />
                ) : (
                  <Button.Label className="font-body-semibold">
                    {t("mobile.auth.signIn")}
                  </Button.Label>
                )}
              </Button>
            </>
          ) : error ? (
            <Text className="font-body text-sm text-danger" accessibilityLiveRegion="polite">
              {error}
            </Text>
          ) : null}
          {methods.includes("magic_link") ? (
            <Button
              testID="signIn.magicLink"
              size="lg"
              variant="secondary"
              isDisabled={!!pending}
              onPress={() => void sendLink()}
            >
              {pending === "magic" ? <ButtonSpinner /> : <Icon as={Mail} size={18} />}
              <Button.Label className="font-body-semibold">
                {t("mobile.auth.magicLink")}
              </Button.Label>
            </Button>
          ) : null}
          {methods.includes("passkey") && passkeys ? (
            <Button
              testID="signIn.methods.passkey"
              size="lg"
              variant="tertiary"
              isDisabled={!!pending}
              onPress={() => void passkey()}
            >
              {pending === "passkey" ? <ButtonSpinner /> : <Icon as={KeyRound} size={18} />}
              <Button.Label className="font-body-semibold">{t("mobile.auth.passkey")}</Button.Label>
            </Button>
          ) : null}
        </Rise>
      ) : (
        <MagicLinkSent
          email={email}
          resending={pending === "magic"}
          error={error}
          onResend={() => void sendLink()}
          onBack={() => setStep("methods")}
        />
      )}

      {step === "email" && demoAccounts.length > 0 ? (
        <View className="gap-3">
          <Eyebrow>{t("mobile.auth.devSeed.title")}</Eyebrow>
          <ListGroup className="rounded-md">
            {demoAccounts.map((a) => {
              const [first = "", last = ""] = a.name.split(" ");
              return (
                <ListGroup.Item
                  key={a.email}
                  testID={`signIn.account.${a.email.split("@")[0]}`}
                  disabled={!!pending}
                  accessibilityRole="button"
                  accessibilityLabel={t("mobile.auth.devSeed.useEmail", {
                    name: a.name,
                    personas: a.personas
                      .map((p) => t(PERSONAS[p].labelKey))
                      .reduce((acc, label) => t("mobile.auth.devSeed.and", { a: acc, b: label })),
                  })}
                  onPress={() => {
                    setEmail(a.email);
                    void toMethods(a.email);
                  }}
                >
                  <ListGroup.ItemPrefix>
                    <Avatar role={avatarRoleForAny(a.personas)} firstName={first} lastName={last} />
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
                    {pending === "lookup" && email === a.email ? (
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
      ) : null}
      {/* Spec 043, 4.2 — the last academy's brand is active: the platform stays visible. */}
      <PoweredBy />
    </AuthFrame>
  );
}

/**
 * Brand header. Before an academy is known: the wordmark, then the headline with the speed bar
 * leading it. Once it is (the last academy's theme on this device, the academy "Find my academy"
 * resolved, or the one workspace the lookup named), its logo leads instead and the platform mark
 * moves to "Powered by" below.
 */
function Hero({
  academyLogo,
  academyName,
  academyLogoTile,
}: {
  academyLogo: string | null;
  academyName: string | null;
  /** #16: the tile a borrowed logo needs, or null. */
  academyLogoTile?: string | null;
}) {
  const t = useT();
  const { output } = useAppTheme();
  const own = ownLogos(output.logo);
  const themedPick = logoForMode(own, output.mode === "light" ? "light" : "dark");
  const themed = themedPick.logo?.startsWith("https://") ? themedPick.logo : null;
  const logo = academyLogo?.startsWith("https://") ? academyLogo : themed;
  const tile =
    logo === academyLogo ? academyLogoTile : themedPick.tile && LOGO_TILE[themedPick.tile];
  return (
    <View className="gap-5 pt-2">
      {logo ? (
        <Image
          source={{ uri: logo }}
          contentFit="contain"
          contentPosition="left"
          style={{ height: 48, width: 160, borderRadius: 8, backgroundColor: tile ?? undefined }}
          accessibilityLabel={academyName ?? t("mobile.auth.academyLogo")}
          accessible
        />
      ) : (
        <Wordmark height={28} />
      )}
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

function OrRule() {
  const t = useT();
  return (
    <View className="flex-row items-center gap-3 py-1" accessible={false}>
      <View className="h-px flex-1 bg-separator" />
      <Text className="font-body text-xs uppercase text-muted">{t("mobile.auth.or")}</Text>
      <View className="h-px flex-1 bg-separator" />
    </View>
  );
}

/** The address being signed in, with a way back to change it. */
function EmailChip({ email, onChange }: { email: string; onChange: () => void }) {
  const t = useT();
  return (
    <PressableScale
      testID="signIn.changeEmail"
      accessibilityRole="button"
      accessibilityLabel={t("mobile.auth.changeEmail", { email })}
      className="min-h-11 flex-row items-center gap-2 self-start rounded-full bg-surface-secondary px-3"
      hitSlop={6}
      onPress={onChange}
    >
      <Icon as={ChevronLeft} mirror size={16} color="muted" />
      <Text className="font-body-semibold text-sm text-foreground" style={LTR_INPUT}>
        {email}
      </Text>
    </PressableScale>
  );
}

/** After "Email me a link": the same words whether or not the address has an account. */
function MagicLinkSent({
  email,
  resending,
  error,
  onResend,
  onBack,
}: {
  email: string;
  resending: boolean;
  error: string | null;
  onResend: () => void;
  onBack: () => void;
}) {
  const t = useT();
  const [wait, setWait] = useState(30);
  useEffect(() => {
    if (wait <= 0) return;
    const id = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(id);
  }, [wait]);
  return (
    <Rise index={0} className="gap-4" testID="signIn.magicSent">
      <Illustration name="empty-inbox" width={120} />
      <Text accessibilityRole="header" className="font-display text-3xl uppercase text-foreground">
        {t("mobile.auth.magicSent.title")}
      </Text>
      <Text className="font-body text-base leading-6 text-muted">
        {t("mobile.auth.magicSent.body", { email })}
      </Text>
      {error ? (
        <Text className="font-body text-sm text-danger" accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
      <Button
        testID="signIn.magicResend"
        size="lg"
        variant="secondary"
        isDisabled={resending || wait > 0}
        onPress={() => {
          setWait(30);
          onResend();
        }}
      >
        {resending ? <ButtonSpinner /> : null}
        <Button.Label className="font-body-semibold">
          {wait > 0
            ? t("mobile.auth.magicSent.resendIn", { seconds: wait })
            : t("mobile.auth.magicSent.resend")}
        </Button.Label>
      </Button>
      <Button testID="signIn.magicBack" size="lg" variant="ghost" onPress={onBack}>
        <Button.Label className="font-body-semibold">{t("mobile.auth.otherWay")}</Button.Label>
      </Button>
    </Rise>
  );
}
